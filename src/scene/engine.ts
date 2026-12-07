// Runs the scene on a canvas: the renderer, the background thread that builds the city, the frame
// cap, and the scroll, mouse and window size. Ported from the design's engine. No page uses it yet;
// the loader on About comes in PR 3d and decides whether the scene runs at all.
import { PerspectiveCamera, PMREMGenerator, Scene, WebGLRenderer } from 'three';
import { createArt, type Art, type Pointer } from './art';
import { pixelRatioFor, type Detail } from './detail';
import { createFrameTimer } from './frame-timer';
import type { FromWorker, ToWorker } from './protocol';
import { seasonFor } from './season';

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  /** The map file, on the site itself. */
  mapUrl: string;
  detail: Detail;
  /** Day for the light theme, night for the dark theme. */
  light: boolean;
  /** The visitor's date, which picks the season. Defaults to now. */
  date?: Date;
  /** Called once, when the first frame with the whole city has been drawn. */
  onFirstFrame?: () => void;
  /** Called once if the scene can't go on; it has stopped by then. */
  onError?: (error: unknown) => void;
}

export interface SceneHandle {
  /** Turns to day (light theme) or night (dark theme), easing over about 2 seconds. */
  setLight(light: boolean): void;
  /** Stops drawing and frees the renderer and the background thread. */
  stop(): void;
}

/** Most vertices handed to the graphics card in one frame while the city arrives, so no single
 *  frame has to upload all of it (SPEC: "Performance plan", step 1). */
export const VERTICES_PER_FRAME = 150_000;
/** The first frame with the whole city is marked under this name for Lighthouse and the tests. */
export const FIRST_FRAME_MARK = 'scene-first-frame';

/** What a piece of the city costs to add, in vertices. Trees and traffic are drawn as copies of a
 *  few small shapes, but each copy has its own place to upload, so each counts as half a frame. */
export const weight = (part: FromWorker): number => {
  if (part.type === 'mesh') return part.data.position.length / 3;
  if (part.type === 'trees' || part.type === 'traffic') return VERTICES_PER_FRAME / 2;
  return 0;
};

/** Takes the pieces to add in one frame from the front of the queue: as many as fit in
 *  VERTICES_PER_FRAME, and always at least one, so the city keeps arriving. */
export function takeBatch(queue: FromWorker[]): FromWorker[] {
  const batch: FromWorker[] = [];
  let budget = VERTICES_PER_FRAME;
  while (queue.length) {
    const cost = weight(queue[0]!);
    if (batch.length && cost > budget) break;
    budget -= cost;
    batch.push(queue.shift()!);
  }
  return batch;
}

/** Starts the scene on the canvas. Throws at once if the browser can't draw WebGL; any later
 *  failure goes to `onError`. */
export function startScene(o: SceneOptions): SceneHandle {
  const { canvas } = o;
  const { season, advent } = seasonFor(o.date ?? new Date());
  let light = o.light;

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.1, 6000);
  let pmrem: PMREMGenerator, worker: Worker;
  try {
    pmrem = new PMREMGenerator(renderer);
    // The map file downloads while the page sets up its own part of the scene.
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  const setup = createArt({ renderer, scene, camera, detail: o.detail, environment: pmrem, season, advent, light });
  let art: Art | null = null;

  const send = (message: ToWorker) => worker.postMessage(message);
  send({ type: 'fetch', url: o.mapUrl });
  const queue: FromWorker[] = [];
  let built = false, firstFrame = false, stopped = false;

  const ptr: Pointer = { has: false, nx: 0, ny: 0 };
  const timer = createFrameTimer();
  let t0 = 0, lt = 0, prog = 0, eased = 0, raf = 0, last = 0, quality = 1, sum = 0, count = 0;

  const size = () => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    if (!art) return;
    renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio || 1, quality, art.dpr, w, h, art.budget));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    art.fit(w, h);
  };

  const fail = (error: unknown) => {
    if (stopped) return;
    stop();
    o.onError?.(error);
  };

  /** One step of work per frame: first the page's own part of the scene, then the city's pieces. */
  const work = (a: Art | null): Art | null => {
    if (!a) {
      const step = setup.next();
      if (!step.done) return null;
      art = step.value;
      // The theme may have changed while the scene was setting up.
      if (light !== o.light) art.recolor({ season, advent, light });
      size();
      // The background thread draws the city's random numbers from where the page's part stopped,
      // so the city is the same as in the design.
      send({ type: 'build', detail: o.detail, seed: art.rng.state });
      return art;
    }
    for (const part of takeBatch(queue)) {
      a.add(part);
      if (part.type === 'done') built = true;
    }
    return a;
  };

  const draw = (a: Art, now: number) => {
    // The clock starts at the first frame with the whole city, so that frame is always the same
    // view: the one the still image shows.
    if (!firstFrame) t0 = now;
    const t = (now - t0) / 1000;
    const dt = firstFrame ? Math.min(0.1, Math.max(0, t - lt)) : 0;
    lt = t;
    eased += (prog - eased) * (firstFrame ? 0.08 : 1);
    a.update(t, eased, dt, ptr);
    renderer.render(scene, camera);
    if (built && !firstFrame) {
      firstFrame = true;
      performance.mark(FIRST_FRAME_MARK);
      o.onFirstFrame?.();
    }
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (!timer.due(now)) return;
    try {
      const a = work(art);
      if (!a) return;
      draw(a, now);
    } catch (error) {
      fail(error);
      return;
    }
    // Lower the pixel ratio when frames come too slowly, as the design does: when 45 frames came
    // over 50 ms apart on average, by 0.15 of the screen's ratio, while that factor is above 0.5.
    const iv = now - last;
    last = now;
    if (!firstFrame) return;
    if (iv < 500) { sum += iv; count++; }
    if (count >= 45) {
      if (sum / count > 50 && quality > 0.5) { quality -= 0.15; size(); }
      sum = count = 0;
    }
  };

  const onScroll = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    prog = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
  };
  const onMove = (e: PointerEvent) => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    ptr.nx = (e.clientX / w) * 2 - 1;
    ptr.ny = 1 - (e.clientY / h) * 2;
    ptr.has = true;
  };
  const onOut = (e: PointerEvent) => {
    if (!e.relatedTarget) ptr.has = false;
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    fail(new Error('WebGL context lost'));
  };
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    if (e.data.type === 'error') fail(new Error(e.data.message));
    else queue.push(e.data);
  };
  worker.onerror = (e) => fail(new Error(e.message || 'background thread failed'));
  worker.onmessageerror = () => fail(new Error('background thread: unreadable message'));

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', size);
  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerout', onOut);
  canvas.addEventListener('webglcontextlost', onLost);
  onScroll();
  raf = requestAnimationFrame(loop);

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', size);
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerout', onOut);
    canvas.removeEventListener('webglcontextlost', onLost);
    worker.terminate();
    if (art) art.dispose();
    else pmrem.dispose();
    renderer.dispose();
  }

  return {
    setLight(next) {
      light = next;
      art?.recolor({ season, advent, light });
    },
    stop,
  };
}
