// The live scene on About (SPEC.md, "The 3D background"). The inline loader on About (SceneLoader.astro) imports this
// file after the page's `load` event, and only on a capable device, then calls `start`. It puts a canvas over the still
// image and fades it in once the first frame with the whole city is drawn, follows the theme, shows the pause button,
// stops drawing while the tab is hidden or the canvas is off screen, and gives up for good, leaving the still image,
// if anything fails: WebGL, a dropped context, a file that doesn't download, or reduced motion turned on.
//
// The canvas carries what the scene shows as data attributes, for the browser tests: data-detail (full or low),
// data-season (and data-christmas) from the first frame on, data-mode (day, night, or changing between them), data-view
// (opening, path or window) and data-head (stand-in, or model once the owner's head model is on the figure). It is
// decorative, so it is hidden from assistive technology.
import { detailFor } from './detail';
import { startScene, type FrameInfo, type SceneHandle } from './engine';
import { HEAD_URL } from './head-url';

/** The map file, on the site itself (public/map/vasastan.json). */
const MAP_URL = '/map/vasastan.json';

interface NavigatorHints {
  deviceMemory?: number;
}

/** Why the drawing is stopped: the pause button, a hidden tab, or a canvas off screen. It draws when there is none. */
type Hold = 'button' | 'hidden' | 'offscreen';

/** What the loader hands over: the canvas and the WebGL 2 context it made there to check the device. */
export interface Webgl {
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
}

let started = false;

export function start(webgl: Webgl): void {
  if (started) return;
  started = true;
  const root = document.documentElement;
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Reduced motion turned on, or the browser took the graphics back, while the scene was downloading.
  if (reduced.matches || webgl.context.isContextLost()) {
    webgl.context.getExtension('WEBGL_lose_context')?.loseContext();
    return;
  }
  const button = document.querySelector<HTMLButtonElement>('[data-scene-pause]');

  // Light unless the theme is dark, as in ThemeScript.astro: chosen with the switch, or else from the device setting.
  const isLight = () => {
    const chosen = root.getAttribute('data-theme');
    if (chosen === 'light' || chosen === 'dark') return chosen === 'light';
    return !dark.matches;
  };

  const date = new Date();
  const detail = detailFor({
    width: window.innerWidth,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    memory: (navigator as Navigator & NavigatorHints).deviceMemory,
    cores: navigator.hardwareConcurrency || undefined,
  });

  const { canvas, context } = webgl;
  canvas.className = 'scene-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.dataset, { detail, mode: isLight() ? 'day' : 'night', view: 'opening', head: 'stand-in' });
  const still = document.querySelector('.scene-still');
  if (still) still.after(canvas);
  else document.body.prepend(canvas);

  const holds = new Set<Hold>();
  let scene: SceneHandle | null = null;
  let ended = false;

  const hold = (reason: Hold, on: boolean) => {
    if (on) holds.add(reason);
    else holds.delete(reason);
    scene?.setRunning(holds.size === 0);
  };
  const onTheme = () => scene?.setLight(isLight());
  const themeWatch = new MutationObserver(onTheme);
  const onVisibility = () => hold('hidden', document.visibilityState === 'hidden');
  const onPress = () => {
    const paused = !holds.has('button');
    button?.setAttribute('aria-pressed', String(paused));
    hold('button', paused);
  };
  // A fixed canvas is always in the window; this covers any layout where it isn't.
  const onScreen = new IntersectionObserver((entries) => {
    for (const entry of entries) hold('offscreen', !entry.isIntersecting);
  });

  /** Stops for good: the canvas and the pause button go, and the still image under them stays. */
  const end = () => {
    if (ended) return;
    ended = true;
    scene?.stop();
    scene = null;
    themeWatch.disconnect();
    onScreen.disconnect();
    dark.removeEventListener('change', onTheme);
    reduced.removeEventListener('change', onReduced);
    document.removeEventListener('visibilitychange', onVisibility);
    button?.removeEventListener('click', onPress);
    if (button) {
      // Focus on the button would be lost with it; move it to the page itself, as "Back to top" does.
      if (document.activeElement === button) document.body.focus({ preventScroll: true });
      button.hidden = true;
      button.setAttribute('aria-pressed', 'false');
    }
    canvas.remove();
  };
  function onReduced() {
    if (reduced.matches) end();
  }

  let mode = canvas.dataset.mode;
  let view = canvas.dataset.view;
  const onFrame = (frame: FrameInfo) => {
    // The season the scene was built for, from the scene itself.
    if (canvas.dataset.season !== frame.season) canvas.dataset.season = frame.season;
    if (frame.advent !== ('christmas' in canvas.dataset)) canvas.toggleAttribute('data-christmas', frame.advent);
    const nextMode = frame.night <= 0 ? 'day' : frame.night >= 1 ? 'night' : 'changing';
    if (nextMode !== mode) canvas.dataset.mode = mode = nextMode;
    const nextView = frame.progress < 0.0005 ? 'opening' : frame.progress > 0.9995 ? 'window' : 'path';
    if (nextView !== view) canvas.dataset.view = view = nextView;
    if (frame.head && canvas.dataset.head !== 'model') canvas.dataset.head = 'model';
  };

  try {
    scene = startScene({
      canvas,
      context,
      mapUrl: MAP_URL,
      headUrl: HEAD_URL,
      detail,
      light: isLight(),
      date,
      onFrame,
      onFirstFrame() {
        canvas.dataset.shown = '';
        if (button) {
          button.setAttribute('aria-pressed', 'false');
          button.hidden = false;
          button.addEventListener('click', onPress);
        }
      },
      onError: end,
    });
  } catch {
    end();
    return;
  }

  themeWatch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  dark.addEventListener('change', onTheme);
  reduced.addEventListener('change', onReduced);
  document.addEventListener('visibilitychange', onVisibility);
  onScreen.observe(canvas);
  onVisibility();
  // The theme may have changed between the loader's start and now.
  onTheme();
}
