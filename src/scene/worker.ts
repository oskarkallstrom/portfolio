// The background thread (a Web Worker): it downloads the map file and builds the city, so the page
// never freezes while that happens (SPEC: "Performance plan", step 1). The page sends `fetch` as
// soon as the scene starts and `build` once it has drawn its own part; the city comes back piece
// by piece (see protocol.ts).
import { boundingSphereOf, facadeGeometry } from './geometry';
import type { F32, FromWorker, MapData, ToWorker } from './protocol';
import { buildWorld } from './world';

interface WorkerScope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  postMessage(message: FromWorker, transfer: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

/** Reads the map file. It comes from the site itself, but it is still only read as numbers. */
async function load(url: string): Promise<MapData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`map file: HTTP ${response.status}`);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !Array.isArray((data as MapData).b)) throw new Error('map file: no buildings');
  return data as MapData;
}

let map: Promise<MapData> | null = null;

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === 'fetch') {
    map = load(message.url);
    // Reported when the page asks for the build; this only keeps the browser from logging it twice.
    map.catch(() => {});
    // The house's facade while the map file downloads, so the page doesn't cut its openings itself (AC-39).
    try {
      const facade = facadeGeometry();
      const array = (name: string) => facade.getAttribute(name).array as F32;
      const data = { position: array('position'), normal: array('normal'), uv: array('uv') };
      scope.postMessage({ type: 'facade', data: { ...data, sphere: boundingSphereOf(data.position) } }, [data.position.buffer, data.normal.buffer, data.uv.buffer]);
    } catch (error) {
      scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }, []);
    }
  } else if (message.type === 'build') {
    (map ?? Promise.reject(new Error('map file: not requested')))
      .then((data) =>
        buildWorld(data, { detail: message.detail, seed: message.seed }, (part, transfer) => {
          if (part.type === 'mesh') part.data.sphere = boundingSphereOf(part.data.position);
          scope.postMessage(part, transfer);
        }),
      )
      .catch((error: unknown) => scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }, []));
  }
};
