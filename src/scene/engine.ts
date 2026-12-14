// Runs the scene on a canvas: the renderer, the background thread that builds the city, the frame
// cap, and the scroll, mouse and canvas size. Ported from the design's engine. About starts it from
// main.ts once the inline loader has decided that the scene runs at all.
import {
  Group,
  Mesh,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Texture,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import { createArt, type Art, type Pointer } from './art';
import { pixelRatioFor, type Detail } from './detail';
import { ROOM_AT } from './face';
import { createPaceWatch } from './frame-pace';
import { createFrameTimer } from './frame-timer';
import { readHead, type HeadModel } from './head';
import type { FromWorker, ToWorker, VertexData } from './protocol';
import { seasonFor, type Season } from './season';

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  /** A WebGL 2 context already made on the canvas, with the settings below; else the scene makes its own. */
  context?: WebGL2RenderingContext;
  /** The map file, on the site itself. */
  mapUrl: string;
  /** The head model, on the site itself (head-url.ts); without it the figure keeps the stand-in head. */
  headUrl?: string | null;
  detail: Detail;
  /** Day for the light theme, night for the dark theme. */
  light: boolean;
  /** The visitor's date, which picks the season. Defaults to now. */
  date?: Date;
  /** How much of the way to the scroll position the camera moves each frame, from 0 to 1. The page eases (the
   *  default); the colour measurement (AC-38) passes 1, so each frame is at the scroll position. */
  scrollEase?: number;
  /** Called once, when the first frame with the whole city has been drawn. */
  onFirstFrame?: () => void;
  /** Called after every frame drawn from the first frame with the whole city on. */
  onFrame?: (frame: FrameInfo) => void;
  /** Called once if the scene can't go on; it has stopped by then. */
  onError?: (error: unknown) => void;
}

/** What a frame showed. */
export interface FrameInfo {
  /** 0 is day, 1 is night; in between while it changes. */
  night: number;
  /** Where the camera is on its path: 0 is the opening view (top of the page), 1 the window (bottom). */
  progress: number;
  /** The season the scene was built for, and whether it has its Christmas decorations. */
  season: Season;
  advent: boolean;
  /** The head model is on the figure (false: the stand-in head). */
  head: boolean;
}

export interface SceneHandle {
  /** Turns to day (light theme) or night (dark theme), over about a second. */
  setLight(light: boolean): void;
  /** Stops drawing (false) or starts again (true). While stopped no frame is drawn and the scene's clock stands
   *  still, so nothing jumps when it starts again. */
  setRunning(running: boolean): void;
  /** Stops drawing for good and frees the renderer and the background thread. */
  stop(): void;
}

/** Most vertices handed to the graphics card in one frame while the city arrives, so no single
 *  frame has to upload all of it (SPEC: "Performance plan", step 1). */
export const VERTICES_PER_FRAME = 150_000;

/** Most new materials whose shaders are compiled in one step (AC-39). */
const MATERIALS_PER_COMPILE = 3;
/** Setup steps carry on within a frame until this much time has gone: a fast device does several in one frame, a slow
 *  one does a single step a frame, so no frame gets long (AC-39) and fast devices don't wait for no reason. 4 ms rather
 *  than 8: Lighthouse's mobile run on a laptop (AC-13, AC-39) times each task at the laptop's own speed and counts it
 *  4 times as long, so a task adds to Total Blocking Time from 12.5 ms on, and 8 ms of steps plus the step that ends
 *  past the budget often came to 10–20 ms. Until the first frame, setup runs in every frame the browser offers, so it
 *  goes as fast as before. */
const STEP_BUDGET_MS = 4;
/** A shader's settings wait for the graphics driver to finish it for at least this many setup frames and this much time
 *  before they are read anyway. Setup ran only in frames the scene could draw in, at most 30 a second, so 60 frames were
 *  at least 2 seconds; both limits keep the wait at least as long as before, on fast and slow devices, and frames don't
 *  count while the scene is paused or the tab is hidden. */
const MAX_SHADER_WAIT_FRAMES = 60;
const MAX_SHADER_WAIT_MS = 2000;
/** Most vertices whose bounding sphere is worked out in one setup step. */
const SPHERE_VERTICES_PER_STEP = 50_000;

/** Whether the graphics driver has finished a shader. three.js asks without waiting when the browser can compile
 *  shaders in the background (`KHR_parallel_shader_compile`), and says yes otherwise; its type list leaves this out. */
const finished = (program: object): boolean => (program as { isReady?: () => boolean }).isReady?.() ?? true;
/** The first frame with the whole city is marked under this name for Lighthouse and the tests. */
export const FIRST_FRAME_MARK = 'scene-first-frame';
/** How much of the way to the scroll position the camera moves each frame on the page, as in the design. */
export const SCROLL_EASE = 0.08;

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

/** An object's materials, as a list (none for objects that draw nothing). */
function materialsOf(ob: Object3D): Material[] {
  const material = (ob as Object3D & { material?: Material | Material[] }).material;
  return Array.isArray(material) ? material : material ? [material] : [];
}

/** Every texture these materials use, so they can be handed to the graphics card one per step. */
function texturesOf(materials: Iterable<Material>): Texture[] {
  const found = new Set<Texture>();
  for (const m of materials) for (const value of Object.values(m)) if (value instanceof Texture) found.add(value);
  return [...found];
}

/** Starts the scene on the canvas. Throws at once if the browser can't draw WebGL; any later
 *  failure goes to `onError`. */
export function startScene(o: SceneOptions): SceneHandle {
  const { canvas } = o;
  const { season, advent } = seasonFor(o.date ?? new Date());
  const ease = Math.min(1, Math.max(0, o.scrollEase ?? SCROLL_EASE));
  let light = o.light;

  const renderer = new WebGLRenderer({
    canvas,
    context: o.context,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setClearColor(0x000000, 0);
  // Checking each shader for errors makes the page wait for the graphics card to finish compiling it, which can block
  // the page for a long time (AC-39). three.js advises turning the check off in production; it stays on while developing.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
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
  /** The house's facade, once the background thread has sent it. */
  let facade: VertexData | undefined;
  const setup = createArt({
    renderer,
    scene,
    camera,
    detail: o.detail,
    environment: pmrem,
    season,
    advent,
    light,
    facade: () => facade,
  });
  let art: Art | null = null;

  const send = (message: ToWorker) => worker.postMessage(message);
  send({ type: 'fetch', url: o.mapUrl });
  const queue: FromWorker[] = [];
  let built = false,
    added = false,
    firstFrame = false,
    stopped = false,
    running = true;

  const ptr: Pointer = { has: false, nx: 0, ny: 0 };
  const timer = createFrameTimer();
  const pace = createPaceWatch();
  let t0 = 0,
    lt = 0,
    prog = 0,
    eased = 0,
    raf = 0,
    quality = 1,
    pausedAt = -1;
  /** The pixel ratio is to drop before the next frame drawn. */
  let shrink = false;
  let width = 0,
    height = 0,
    ratio = 0;
  /** The head model: asked for (at most once), and read and waiting to go on the figure, or on it. */
  let headAsked = false,
    headShown = false;
  let headModel: HeadModel | null = null;

  /** Asks for the head model once, when the scroll first reaches the room and the first frame is drawn: right after the
   *  first frame if the page opened past that point. A model that fails to download or can't be read isn't asked for
   *  again, and the stand-in head stays without an error. */
  const askHead = () => {
    if (headAsked || stopped || !firstFrame || !o.headUrl || prog < ROOM_AT) return;
    headAsked = true;
    fetch(o.headUrl)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((file) => {
        if (stopped) return;
        headModel = readHead(file);
        // Reading the model held up the page: the frame after it isn't the pace of drawing.
        pace.skip();
      })
      .catch(() => {
        // The stand-in head stays.
      });
  };
  /** Puts the model on the figure, before a frame. If that fails the stand-in head stays; the scene goes on. */
  const showHead = (a: Art) => {
    if (!headModel) return;
    const model = headModel;
    headModel = null;
    try {
      a.setHead(model);
      headShown = true;
    } catch {
      // The stand-in head stays.
    }
  };

  /** Fits the drawing to the canvas's size on the page. The canvas is as tall as the window with its toolbars
   *  hidden (global.css), so a phone's toolbars coming and going don't make it start over at a new size. */
  const size = () => {
    if (!art) return;
    const w = Math.max(1, canvas.clientWidth || window.innerWidth),
      h = Math.max(1, canvas.clientHeight || window.innerHeight);
    const r = pixelRatioFor(window.devicePixelRatio || 1, quality, art.dpr, w, h, art.budget);
    if (w === width && h === height && r === ratio) return;
    width = w;
    height = h;
    ratio = r;
    // A new drawing size makes extra work for the page and the graphics card in the next frame drawn and the one after:
    // neither is the pace of drawing.
    pace.skip(2);
    renderer.setPixelRatio(r);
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

  // Before anything new is first drawn, the page's own part of the scene and then each batch of the city's pieces that
  // brings new materials: their shaders are compiled a few materials per step, three.js reads each new shader's
  // settings in a step of its own, their textures go to the graphics card one per step, and new solid shapes get
  // their bounding spheres, so the frame that draws them doesn't do all of that at once (AC-39).
  /** A step returns false when it has put itself back in the queue to wait. */
  const warm: (() => boolean | void)[] = [];
  const compiled = new WeakSet<Material>();
  const uploaded = new WeakSet<Texture>();
  const read = new WeakSet<object>();
  const sphered = new WeakSet<object>();
  /** Counts the frames that do setup work, so a shader's wait is counted in frames. */
  let frame = 0;
  /** Shaders three.js has made and not used yet: reading their settings now spares the frame that first uses them.
   *  One shader per step, once the graphics driver has finished it (asking before then would make the page wait for
   *  it); until then the other steps go first. */
  const readSettings = () => {
    for (const program of renderer.info.programs ?? []) {
      if (read.has(program)) continue;
      read.add(program);
      let since = -1,
        sinceMs = 0;
      const step = () => {
        // A shader three.js has let go of in the meantime is skipped.
        if (!renderer.info.programs?.includes(program)) return;
        if (since < 0) {
          since = frame;
          sinceMs = performance.now();
        }
        const waited = frame - since >= MAX_SHADER_WAIT_FRAMES && performance.now() - sinceMs >= MAX_SHADER_WAIT_MS;
        if (finished(program) || waited) return void program.getUniforms();
        warm.push(step);
        return false;
      };
      warm.push(step);
    }
  };
  /** Queues the steps for every object in the scene whose material hasn't been compiled yet, and for every solid
   *  shape without a bounding sphere. */
  const prepare = () => {
    const fresh: Object3D[] = [];
    const materials = new Set<Material>();
    const shapes: BufferGeometry[] = [];
    scene.traverse((ob) => {
      // three.js works out each shape's bounding sphere on the first frame that draws it. Solid shapes (unlike the
      // points of rain, snow and lights) never change their vertices, so the sphere is the same if worked out now.
      if (ob instanceof Mesh && ob.geometry.boundingSphere === null && !sphered.has(ob.geometry)) {
        sphered.add(ob.geometry);
        shapes.push(ob.geometry);
      }
      const own = materialsOf(ob).filter((m) => !compiled.has(m));
      if (!own.length) return;
      fresh.push(ob);
      for (const m of own) {
        compiled.add(m);
        materials.add(m);
      }
    });
    for (let i = 0; i < shapes.length;) {
      const step: BufferGeometry[] = [];
      for (
        let n = 0;
        i < shapes.length && (!step.length || n + shapes[i]!.attributes.position!.count <= SPHERE_VERTICES_PER_STEP);
        i++
      ) {
        n += shapes[i]!.attributes.position!.count;
        step.push(shapes[i]!);
      }
      warm.push(() => {
        for (const geometry of step) if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
      });
    }
    if (!fresh.length) return;
    // compile() goes through the children of what it is given: a stand-in group lists the new objects without taking
    // them out of the scene, and the scene still supplies the lights. A group per few new materials.
    const seen = new Set<Material>();
    let group = new Group();
    for (const ob of fresh) {
      group.children.push(ob);
      for (const m of materialsOf(ob)) if (materials.has(m)) seen.add(m);
      if (seen.size >= MATERIALS_PER_COMPILE || ob === fresh.at(-1)) {
        const objects = group;
        warm.push(() => {
          renderer.compile(objects, camera, scene);
          readSettings();
        });
        seen.clear();
        group = new Group();
      }
    }
    for (const texture of texturesOf(materials)) {
      if (uploaded.has(texture)) continue;
      uploaded.add(texture);
      warm.push(() => renderer.initTexture(texture));
    }
  };

  /** A frame's setup work, step after step until the time budget is spent: first the page's own part of the scene,
   *  then the city's pieces. Returns the scene when the frame should be drawn. */
  const work = (a: Art | null): Art | null => {
    frame++;
    const start = performance.now();
    const quick = () => performance.now() - start < STEP_BUDGET_MS;
    if (!a) {
      // A step that yields false is waiting for the background thread: it is tried again in the next frame.
      let step = setup.next();
      while (!step.done && step.value !== false && quick()) step = setup.next();
      if (!step.done) return null;
      art = step.value;
      // The theme may have changed while the scene was setting up.
      if (light !== o.light) art.recolor({ season, advent, light });
      size();
      // The background thread draws the city's random numbers from where the page's part stopped,
      // so the city is the same as in the design.
      send({ type: 'build', detail: o.detail, seed: art.rng.state });
      prepare();
      return null;
    }
    if (warm.length) {
      while (warm.shift()!() !== false && warm.length && quick());
      return null;
    }
    // What the last batch added, when adding it took long, is drawn in a frame of its own (AC-39).
    if (added) {
      added = false;
      return a;
    }
    const batch = takeBatch(queue);
    for (const part of batch) {
      a.add(part);
      if (part.type === 'done') built = true;
    }
    if (batch.length) {
      // New materials first get their shaders and textures on the graphics card.
      prepare();
      if (warm.length || !quick()) {
        added = true;
        return null;
      }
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
    eased += (prog - eased) * (firstFrame ? ease : 1);
    showHead(a);
    a.update(t, eased, dt, ptr);
    renderer.render(scene, camera);
    if (built && !firstFrame) {
      firstFrame = true;
      performance.mark(FIRST_FRAME_MARK);
      o.onFirstFrame?.();
      askHead();
    }
    if (firstFrame) o.onFrame?.({ night: a.night, progress: eased, season, advent, head: headShown });
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    pace.offered(now);
    // Until the first frame with the whole city, setup work runs in every frame the browser offers, so its steps can stay
    // short without making the scene take longer to appear (AC-39); drawing keeps to at most 30 frames a second (AC-42).
    if (firstFrame && !timer.due(now)) return;
    let headPut = false;
    try {
      const a = work(art);
      if (!a) {
        // A frame spent on setup steps isn't the pace of drawing.
        pace.skip();
        return;
      }
      if (!firstFrame && !timer.due(now)) {
        // Not a frame to draw in: what work() would have drawn waits for the next one, before any more setup work.
        added = true;
        return;
      }
      if (shrink) {
        // Set right before drawing: a new size clears the canvas, so set after a frame it would hide that frame.
        shrink = false;
        size();
      }
      const head = headShown;
      draw(a, now);
      headPut = headShown !== head;
    } catch (error) {
      fail(error);
      return;
    }
    // Lower the pixel ratio when frames come too slowly for the screen (frame-pace.ts): by 0.15 of the screen's ratio,
    // while that factor is above 0.5, as the design does.
    if (firstFrame && pace.drawn(now) && quality > 0.5) {
      quality -= 0.15;
      shrink = true;
    }
    // The frame that put the head model on the figure also compiled its shaders: the frame after it doesn't count.
    if (headPut) pace.skip();
  };

  const onScroll = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    prog = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    askHead();
  };
  const onMove = (e: PointerEvent) => {
    const w = Math.max(1, window.innerWidth),
      h = Math.max(1, window.innerHeight);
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
    else if (e.data.type === 'facade') facade = e.data.data;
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

  function setRunning(next: boolean) {
    if (stopped || next === running) return;
    running = next;
    if (!next) {
      cancelAnimationFrame(raf);
      pausedAt = performance.now();
      return;
    }
    // The clock stood still while stopped: move its start on by the time it stood. The pause doesn't count as a slow frame.
    const gap = pausedAt >= 0 ? performance.now() - pausedAt : 0;
    if (firstFrame) t0 += gap;
    pace.skip();
    pausedAt = -1;
    size();
    raf = requestAnimationFrame(loop);
  }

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
    setRunning,
    stop,
  };
}
