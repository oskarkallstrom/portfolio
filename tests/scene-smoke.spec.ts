// AC-35, AC-40, AC-42 and AC-49, the parts that run without a browser: the scene's smoke test,
// ported from the design's smoke.js. It builds the scene in Node with stand-ins for the graphics
// card (a renderer and an environment baker that only check numbers) and for 2D canvases (which
// record every text drawn), and builds the city here instead of in a background thread, passing
// each piece through the same copy-and-hand-over step a thread's messages go through.
// The browser parts of these criteria come with the scene on About in PR 3d.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  Texture,
  Vector3,
  type Object3D,
} from 'three';
import { createArt, type Art, type ArtRenderer, type EnvironmentBaker, type Pointer } from '../src/scene/art';
import { DETAIL, detailFor, pixelRatioFor, type Detail } from '../src/scene/detail';
import { takeBatch, VERTICES_PER_FRAME, weight } from '../src/scene/engine';
import { FIGURE_COLOURS } from '../src/scene/face';
import { createFrameTimer, MIN_FRAME_MS } from '../src/scene/frame-timer';
import { boundingSphereOf, facadeData, facadeGeometry } from '../src/scene/geometry';
import { HEAD_PLACE, MODEL_LIMITS, readHead } from '../src/scene/head';
import type { FromWorker, MapData, VertexData } from '../src/scene/protocol';
import { SEASONS, seasonFor, type Season } from '../src/scene/season';
import { approvedText } from '../src/scene/text';
import type { Canvas2D, MakeCanvas } from '../src/scene/textures';
import { buildWorld, PIECE } from '../src/scene/world';
import { FIRST_FRAME_TIMEOUT, SCENE_PAGE, logFrames, sceneCanvas } from './scene-helpers';

const MAP_TEXT = readFileSync(new URL('../public/map/vasastan.json', import.meta.url), 'utf8');
const map = (): MapData => JSON.parse(MAP_TEXT) as MapData;

// The design's numbers, from its smoke test on three.js 0.158.0 (SPEC: "Performance plan").
const DESIGN = { trees: 2636, vehicles: 128, pedestrians: 280, vertices: 722537 };
// The same city on three.js 0.187 has 570 fewer vertices, all from three.js itself: 0.187 leaves
// out the zero-size triangles at the tip of every cone (30 vertices on each of the 9 café
// umbrellas, 36 on the small cone on top of each of the 9 domes), and it fills one roof around a
// courtyard that 0.158 left partly open (24 more).
// The slimmer figure (2026-12-10, SPEC.md's decision log) drops the hood on its back, a sphere of 14 by 10 segments,
// (14 + 1) × (10 + 1) vertices, and adds the sweater's collar, a ring of 8 by 20 segments, (8 + 1) × (20 + 1) vertices.
const VERTICES_ON_0_187 = DESIGN.vertices - 9 * 30 - 9 * 36 + 24 - 15 * 11 + 9 * 21;

// ---------- stand-ins ----------

/** A 2D canvas that draws nothing and records every text it is asked to draw. */
const recordingCanvas = (texts: string[]): MakeCanvas => {
  const record = (text: unknown) => texts.push(String(text));
  return (width, height) => {
    const context = new Proxy({} as Record<PropertyKey, unknown>, {
      get(target, key) {
        if (key === 'fillText' || key === 'strokeText') return record;
        if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createConicGradient')
          return () => ({ addColorStop() {} });
        if (key === 'createPattern') return () => ({});
        if (key === 'measureText') return () => ({ width: 10 });
        if (key in target) return target[key];
        return () => {};
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    });
    return {
      canvas: { width, height } as HTMLCanvasElement,
      g: context as unknown as CanvasRenderingContext2D,
    } satisfies Canvas2D;
  };
};

interface FakeRenderer extends ArtRenderer {
  renders: number;
}
const fakeRenderer = (): FakeRenderer =>
  ({
    capabilities: { getMaxAnisotropy: () => 8 },
    shadowMap: {},
    toneMapping: 0,
    toneMappingExposure: 1,
    renders: 0,
  }) as unknown as FakeRenderer;

const fakeEnvironment = (): EnvironmentBaker & { bakes: number } => ({
  bakes: 0,
  fromScene() {
    this.bakes++;
    return { texture: new Texture(), dispose() {} };
  },
  dispose() {},
});

/** Copies a message the way the browser does between threads: buffers listed in `transfer` move
 *  over and are unusable where they came from. */
const overTheWire = (part: FromWorker, transfer: Transferable[]): FromWorker => structuredClone(part, { transfer });

interface Built {
  art: Art;
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: FakeRenderer;
  texts: string[];
}

function build(
  look: { season: Season; advent: boolean; light: boolean },
  detail: Detail,
  data: MapData = map(),
): Built {
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1440 / 900, 0.1, 6000);
  const renderer = fakeRenderer();
  const texts: string[] = [];
  const setup = createArt({
    ...look,
    renderer,
    scene,
    camera,
    detail,
    environment: fakeEnvironment(),
    makeCanvas: recordingCanvas(texts),
  });
  let step = setup.next();
  while (!step.done) step = setup.next();
  const art = step.value;
  art.fit(1440, 900);
  const parts: FromWorker[] = [];
  buildWorld(data, { detail, seed: art.rng.state }, (part, transfer) => parts.push(overTheWire(part, transfer)));
  for (const part of parts) art.add(part);
  return { art, scene, camera, renderer, texts };
}

const finite = (values: ArrayLike<number>) => {
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
  return true;
};

/** Checks what a real renderer would need to be finite, as the design's stand-in renderer did. */
const render = (scene: Scene, camera: PerspectiveCamera) => {
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  expect(finite(camera.matrixWorld.elements), 'camera matrix').toBe(true);
  expect(finite(camera.projectionMatrix.elements), 'projection matrix').toBe(true);
};

/** Counts the shapes and their vertices, and the objects with a NaN anywhere: in a shape's points
 *  (meshes, lights and particles) or their colours, in the place or the colour of any copy (trees,
 *  cars, buses, pedestrians), or in the object's own place in the world. */
const counts = (scene: Scene) => {
  let meshes = 0,
    vertices = 0,
    bad = 0;
  scene.updateMatrixWorld(true);
  scene.traverse((ob: Object3D) => {
    const geometry = (ob as { geometry?: BufferGeometry }).geometry;
    const position = geometry?.attributes.position;
    if (ob instanceof Mesh && position) {
      meshes++;
      vertices += position.count;
    }
    const colour = geometry?.attributes.color;
    const copies = ob instanceof InstancedMesh ? ob : null;
    const ok =
      (!position || finite(position.array)) &&
      (!colour || finite(colour.array)) &&
      (!copies ||
        (finite(copies.instanceMatrix.array) && (!copies.instanceColor || finite(copies.instanceColor.array)))) &&
      finite(ob.matrixWorld.elements);
    if (!ok) bad++;
  });
  return { meshes, vertices, bad };
};

// ---------- the independent "inside a building" check, from the design's smoke test ----------

interface Footprint {
  pts: [number, number][];
  top: number;
  bb: [number, number, number, number];
}
const footprints = (data: MapData): Footprint[] => {
  const box = (pts: [number, number][]): Footprint['bb'] => {
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const [x, z] of pts) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    return [x0, z0, x1, z1];
  };
  const area = (pts: [number, number][]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!,
        q = pts[(i + 1) % pts.length]!;
      a += p[0] * q[1] - q[0] * p[1];
    }
    return Math.abs(a / 2);
  };
  const list = data.b.map((r) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < r[4].length; i += 2) pts.push([r[4][i]!, r[4][i + 1]!]);
    // A roof reaches up to 6 m above the walls, as in the design's test. A dome (16) or a spire
    // (32) is higher: 1.6 times the radius of a circle with the building's area, plus the ball on top.
    const tower = r[2] & 48 ? 1.6 * Math.sqrt(area(pts) / Math.PI) + 0.5 : 0;
    return { pts, top: r[0] + Math.max(6, tower), bb: box(pts) };
  });
  // The house on the made-up street, from its frame: 24 m along the street, 14 m deep, 22 m high.
  const { c, n } = data.house!;
  const th = Math.atan2(n[0], n[1]);
  const at = (lx: number, lz: number): [number, number] => [
    c[0] + Math.cos(th) * lx + Math.sin(th) * lz,
    c[1] - Math.sin(th) * lx + Math.cos(th) * lz,
  ];
  const house = [at(-12, 0), at(12, 0), at(12, -14), at(-12, -14)];
  list.push({ pts: house, top: 22 + 6, bb: box(house) });
  return list;
};
const insidePolygon = (x: number, z: number, r: [number, number][]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!,
      b = r[j]!;
    if (a[1] > z !== b[1] > z && x < a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) c = !c;
  }
  return c;
};
const buildingCheck = (data: MapData) => {
  const cell = 50,
    grid = new Map<number, Footprint[]>(),
    key = (i: number, j: number) => i * 100003 + j;
  for (const b of footprints(data))
    for (let i = Math.floor(b.bb[0] / cell); i <= Math.floor(b.bb[2] / cell); i++)
      for (let j = Math.floor(b.bb[1] / cell); j <= Math.floor(b.bb[3] / cell); j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k)!.push(b);
      }
  /** True when the point is inside an outline and below the top of its roof. */
  return (p: { x: number; y: number; z: number }) => {
    for (const b of grid.get(key(Math.floor(p.x / cell), Math.floor(p.z / cell))) ?? []) {
      if (p.x < b.bb[0] || p.x > b.bb[2] || p.z < b.bb[1] || p.z > b.bb[3]) continue;
      if (insidePolygon(p.x, p.z, b.pts) && p.y < b.top) return true;
    }
    return false;
  };
};

const NO_MOUSE: Pointer = { has: false, nx: 0, ny: 0 };
/** No mouse, and the mouse in each corner of the window: the lean at its extremes. */
const POINTERS: Pointer[] = [
  NO_MOUSE,
  ...[
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ].map(([nx, ny]) => ({ has: true, nx: nx!, ny: ny! })),
];

// ---------- the tests ----------

test.describe('scene smoke test', () => {
  // Each build makes the whole city, about a second or two.
  test.describe.configure({ timeout: 300_000 });

  test('every season builds in day and night', () => {
    const looks = SEASONS.flatMap((season) => [false, true].map((advent) => ({ season, advent })));
    for (const detail of ['full', 'low'] as const)
      for (const { season, advent } of looks)
        for (const light of [true, false]) {
          const what = `${season}${advent ? ' with Christmas' : ''}, ${light ? 'day' : 'night'}, ${detail}`;
          const { art, scene, camera } = build({ season, advent, light }, detail);
          expect(art.world.ready, what).toBe(true);
          // Lamps sit straight on the scene, as in the design.
          // (Checked as one number: handing the scene itself to expect() would copy all of it.)
          let nested = 0;
          scene.traverse((ob) => {
            if (ob instanceof PointLight && ob.parent !== scene) nested++;
          });
          expect(nested, `${what}: point lights under another object`).toBe(0);
          // The whole scroll, then a run with time passing, a switch between day and night, and the fade.
          for (let s = 0; s <= 1.0001; s += 0.05) {
            art.update(0, Math.min(1, s), 0, NO_MOUSE);
            render(scene, camera);
          }
          let t = 0;
          for (let k = 0; k < 120; k++) {
            t += 0.033;
            art.update(t, k / 120, 0.033, NO_MOUSE);
          }
          art.recolor({ season, advent, light: !light });
          for (let k = 0; k < 90; k++) {
            t += 0.033;
            art.update(t, 1, 0.033, POINTERS[1]!);
          }
          render(scene, camera);
          const n = counts(scene);
          expect(n.bad, `${what}: shapes with a NaN`).toBe(0);
          if (detail === 'full') {
            // The city is the design's.
            expect(n.vertices, what).toBe(VERTICES_ON_0_187);
            expect(art.world.trees.length / 5, what).toBe(DESIGN.trees);
            expect(art.world.movers.length, what).toBe(DESIGN.vehicles);
            expect(art.world.peds.length, what).toBe(DESIGN.pedestrians);
          }
          art.dispose();
        }
  });

  test('the NaN check sees a bad colour', () => {
    // The check in `counts` must catch a NaN in a copy's colour (a tree or a car) and in a shape's vertex colours.
    const { art, scene } = build({ season: 'autumn', advent: false, light: true }, 'low');
    expect(counts(scene).bad, 'a fresh city').toBe(0);
    let copy: InstancedMesh | undefined, shape: Mesh | undefined;
    scene.traverse((ob) => {
      if (ob instanceof InstancedMesh && ob.instanceColor) copy ??= ob;
      else if (ob instanceof Mesh && !(ob instanceof InstancedMesh) && ob.geometry.attributes.color) shape ??= ob;
    });
    expect(copy && shape, 'the city has coloured copies and coloured shapes').toBeTruthy();
    copy!.instanceColor!.array[0] = NaN;
    expect(counts(scene).bad, 'a NaN in a copy colour').toBe(1);
    copy!.instanceColor!.array[0] = 0;
    (shape!.geometry.attributes.color!.array as Float32Array)[0] = NaN;
    expect(counts(scene).bad, 'a NaN in a vertex colour').toBe(1);
    art.dispose();
  });

  test('camera path never enters a building', () => {
    const inside = buildingCheck(map());
    for (const detail of ['full', 'low'] as const) {
      const { art, camera } = build({ season: 'winter', advent: true, light: false }, detail);
      // Every point of the path from the top (0) to the window (1), all the way round the orbit.
      let samples = 0;
      const found: string[] = [],
        notFinite: string[] = [];
      for (const ptr of POINTERS)
        for (let s = 0; s <= 1.00001; s += 0.0025)
          for (let t = 0; t < (2 * Math.PI) / 0.016 + 1; t += 6) {
            art.update(t, Math.min(1, s), 0, ptr);
            const p = camera.position;
            samples++;
            // Collected and checked once at the end: an expect() per sample would take minutes.
            const where = `${detail} s=${s.toFixed(4)} t=${t} mouse=${ptr.has ? `${ptr.nx},${ptr.ny}` : 'none'}`;
            if (!finite([p.x, p.y, p.z, camera.fov, camera.near]) && notFinite.length < 5) notFinite.push(where);
            if (inside(p) && found.length < 5) found.push(where);
          }
      expect(samples).toBeGreaterThan(100_000);
      expect(notFinite, 'camera with a NaN').toEqual([]);
      // A jump from the bottom to the top and back, eased the way the page eases the scroll.
      for (const ptr of POINTERS)
        for (const [from, to] of [
          [1, 0],
          [0, 1],
        ] as const) {
          let eased: number = from,
            t = 0;
          for (let k = 0; k < 200; k++) {
            t += 0.033;
            eased += (to - eased) * 0.08;
            art.update(t, eased, 0.033, ptr);
            if (inside(camera.position) && found.length < 5) found.push(`${detail} jump ${from}→${to} frame ${k}`);
          }
        }
      expect(found, 'camera inside a building').toEqual([]);
      art.dispose();
    }
    // On the real map the path never comes near a roof, so the camera's lift over roofs never acts
    // (the design's test found the same). A made-up flat-roofed tower, 30 m higher than the camera
    // at the start of the path, checks that the lift does: the camera must stay above its roof.
    const look = { season: 'winter', advent: true, light: false } as const;
    const probe = build(look, 'low');
    probe.art.update(0, 0.05, 0, NO_MOUSE);
    const { x, y, z } = probe.camera.position,
      r = 30,
      roof = y + 30;
    probe.art.dispose();
    const data = map();
    data.b.push([roof, 0, 8, 0, [x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r]]);
    const { art, camera } = build(look, 'low', data);
    const inTower = () => Math.abs(camera.position.x - x) < r && Math.abs(camera.position.z - z) < r;
    let over = 0;
    const below: string[] = [];
    for (const ptr of POINTERS)
      for (let s = 0; s <= 0.3; s += 0.005)
        for (let t = 0; t < (2 * Math.PI) / 0.016 + 1; t += 6) {
          art.update(t, s, 0, ptr);
          if (!inTower()) continue;
          over++;
          if (camera.position.y < roof && below.length < 5)
            below.push(`s=${s.toFixed(3)} t=${t} y=${camera.position.y.toFixed(1)}`);
        }
    // The same after a jump, with the lift easing over time.
    for (const [from, to] of [
      [0.3, 0],
      [0, 0.3],
    ] as const) {
      let eased: number = from,
        t = 0;
      for (let k = 0; k < 200; k++) {
        t += 0.033;
        eased += (to - eased) * 0.08;
        art.update(t, eased, 0.033, NO_MOUSE);
        if (inTower()) {
          over++;
          if (camera.position.y < roof && below.length < 5) below.push(`jump ${from}→${to} frame ${k}`);
        }
      }
    }
    expect(over, 'samples over the made-up tower').toBeGreaterThan(100);
    expect(below, 'camera inside the made-up tower').toEqual([]);
    art.dispose();
  });

  test('traffic and pedestrians move', () => {
    for (const detail of ['full', 'low'] as const) {
      const { art, scene } = build({ season: 'summer', advent: false, light: true }, detail);
      const instanced: InstancedMesh[] = [];
      scene.traverse((ob) => {
        if (ob instanceof InstancedMesh) instanced.push(ob);
      });
      art.update(1, 0, 0.033, NO_MOUSE);
      const movers = art.world.movers.map((m) => m.p),
        peds = art.world.peds.map((q) => q.p);
      const before = instanced.map((ob) => Float32Array.from(ob.instanceMatrix.array));
      art.update(1.033, 0, 0.033, NO_MOUSE);
      expect(art.world.movers.length).toBeGreaterThan(0);
      expect(art.world.peds.length).toBeGreaterThan(0);
      expect(
        art.world.movers.every((m, i) => Number.isFinite(m.p) && m.p !== movers[i]),
        `${detail}: every vehicle moved`,
      ).toBe(true);
      expect(
        art.world.peds.every((q, i) => Number.isFinite(q.p) && q.p !== peds[i]),
        `${detail}: every pedestrian moved`,
      ).toBe(true);
      expect(
        instanced.every((ob) => finite(ob.instanceMatrix.array)),
        `${detail}: every copy has a place`,
      ).toBe(true);
      const changed = instanced.filter((ob, i) => ob.instanceMatrix.array.some((v, j) => v !== before[i]![j]));
      // Car bodies, car cabins, buses, bus windows and pedestrians.
      expect(changed.length, `${detail}: moving instanced shapes`).toBe(5);
      art.dispose();
    }
  });

  test('each detail setting stays within its limits', () => {
    // The full setting is the design; the low setting is the owner's limits (SPEC: "Detail settings").
    expect(DETAIL.full).toMatchObject({
      trees: DESIGN.trees,
      pedestrians: DESIGN.pedestrians,
      shadows: true,
      maxPixelRatio: 1.75,
    });
    expect(DETAIL.full.cars + DETAIL.full.buses).toBe(DESIGN.vehicles);
    const limits = {
      full: { trees: 2636, vehicles: 128, pedestrians: 280, pixelRatio: 1.75 },
      low: { trees: 900, vehicles: 40, pedestrians: 90, pixelRatio: 1.25 },
    };
    for (const detail of ['full', 'low'] as const) {
      const limit = limits[detail];
      const { art, scene, renderer } = build({ season: 'autumn', advent: false, light: true }, detail);
      expect(art.world.trees.length / 5, `${detail} trees`).toBeLessThanOrEqual(limit.trees);
      expect(art.world.movers.length, `${detail} vehicles`).toBeLessThanOrEqual(limit.vehicles);
      expect(art.world.peds.length, `${detail} pedestrians`).toBeLessThanOrEqual(limit.pedestrians);
      // The low setting still has a city to look at.
      expect(art.world.trees.length / 5, `${detail} trees`).toBeGreaterThan(limit.trees * 0.9);
      expect(art.world.movers.length, `${detail} vehicles`).toBeGreaterThan(limit.vehicles * 0.9);
      expect(art.world.peds.length, `${detail} pedestrians`).toBeGreaterThan(limit.pedestrians * 0.9);
      const shadows = detail === 'full';
      expect(renderer.shadowMap.enabled, `${detail} shadows`).toBe(shadows);
      let casting = 0;
      scene.traverse((ob) => {
        if ('shadow' in ob && ob.castShadow) casting++;
      });
      expect(casting > 0, `${detail}: a light casts shadows`).toBe(shadows);
      expect(art.dpr).toBe(limit.pixelRatio);
      for (const screen of [1, 1.5, 2, 3, 4])
        for (const [w, h] of [
          [360, 780],
          [768, 1024],
          [1280, 800],
          [1440, 900],
          [2560, 1440],
          [3840, 2160],
        ] as const)
          for (const quality of [1, 0.85, 0.7, 0.55])
            expect(
              pixelRatioFor(screen, quality, art.dpr, w, h, art.budget),
              `${detail} at ${w}×${h}, screen ${screen}`,
            ).toBeLessThanOrEqual(limit.pixelRatio);
      art.dispose();
    }
    // Which devices get which setting.
    const desktop = { width: 1440, coarsePointer: false };
    expect(detailFor(desktop)).toBe('full');
    expect(detailFor({ ...desktop, memory: 8, cores: 8 })).toBe('full');
    expect(detailFor({ ...desktop, memory: 4, cores: 4 })).toBe('full');
    expect(detailFor({ ...desktop, width: 768 })).toBe('full');
    expect(detailFor({ ...desktop, width: 767 })).toBe('low');
    expect(detailFor({ ...desktop, coarsePointer: true })).toBe('low');
    expect(detailFor({ ...desktop, memory: 2 })).toBe('low');
    expect(detailFor({ ...desktop, cores: 2 })).toBe('low');
  });

  test('the city reaches the page in small steps', () => {
    // SPEC "Performance plan", step 1: no frame adds a big share of the city.
    for (const detail of ['full', 'low'] as const) {
      const parts: FromWorker[] = [];
      buildWorld(map(), { detail, seed: 1 }, (part) => parts.push(part));
      expect(parts.at(-1)?.type).toBe('done');
      for (const part of parts)
        if (part.type === 'mesh')
          expect(part.data.position.length / 3, `${detail} ${part.kind} piece`).toBeLessThanOrEqual(PIECE);
      const queue = [...parts],
        taken: FromWorker[] = [];
      let frames = 0;
      while (queue.length) {
        const batch = takeBatch(queue);
        frames++;
        expect(batch.length, 'at least one piece a frame').toBeGreaterThan(0);
        const cost = batch.reduce((sum, part) => sum + weight(part), 0);
        if (batch.length > 1) expect(cost, `${detail}, frame ${frames}`).toBeLessThanOrEqual(VERTICES_PER_FRAME);
        taken.push(...batch);
      }
      // Every piece arrives once, in the order it was sent. (Compared here: expect() would copy them.)
      expect(
        taken.length === parts.length && taken.every((part, i) => part === parts[i]),
        `${detail}: every piece once, in order`,
      ).toBe(true);
      expect(frames, detail).toBeGreaterThan(3);
    }
  });

  test('the background thread works out bounding spheres exactly as three.js does', () => {
    // The page uses them to sort what it draws; the same numbers keep the same order, so the same image.
    let compared = 0;
    for (const detail of ['full', 'low'] as const) {
      buildWorld(map(), { detail, seed: 1 }, (part) => {
        if (part.type !== 'mesh') return;
        const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(part.data.position, 3));
        geometry.computeBoundingSphere();
        const { center, radius } = geometry.boundingSphere!;
        expect(boundingSphereOf(part.data.position), `${detail} ${part.kind}`).toEqual([
          center.x,
          center.y,
          center.z,
          radius,
        ]);
        compared++;
      });
    }
    expect(boundingSphereOf(new Float32Array(0)), 'no vertices').toEqual([0, 0, 0, 0]);
    expect(compared, 'pieces compared').toBeGreaterThan(0);
  });

  test('the house waits for the facade from the background thread and draws it as sent', () => {
    // The background thread cuts the facade's openings (AC-39); until its facade arrives, the setup step yields false
    // (try again next frame) instead of making it on the page.
    const scene = new Scene();
    const camera = new PerspectiveCamera(40, 1440 / 900, 0.1, 6000);
    let sent: VertexData | undefined;
    const setup = createArt({
      season: 'summer',
      advent: false,
      light: true,
      renderer: fakeRenderer(),
      scene,
      camera,
      detail: 'low',
      environment: fakeEnvironment(),
      makeCanvas: recordingCanvas([]),
      facade: () => sent,
    });
    let step = setup.next(),
      waits = 0;
    while (!step.done && waits < 3) {
      if (step.value === false) waits++;
      step = setup.next();
    }
    expect(waits, 'steps that waited for the facade').toBe(3);
    // As the background thread sends it (worker.ts posts facadeData()), moved over to the page.
    const { data, transfer } = facadeData();
    sent = structuredClone(data, { transfer });
    while (!step.done) step = setup.next();
    const facades: Mesh[] = [];
    scene.traverse((ob) => {
      if (ob instanceof Mesh && ob.geometry.getAttribute('position')?.array === sent!.position) facades.push(ob);
    });
    expect(facades.length, 'one mesh draws the facade as sent').toBe(1);
    const geometry = facades[0]!.geometry as BufferGeometry;
    const fresh = facadeGeometry();
    for (const name of ['position', 'normal', 'uv'])
      expect(Array.from(geometry.getAttribute(name).array), `${name} as the page would make it`).toEqual(
        Array.from(fresh.getAttribute(name).array),
      );
    fresh.computeBoundingSphere();
    expect(geometry.boundingSphere!.center.toArray(), 'bounding sphere centre').toEqual(
      fresh.boundingSphere!.center.toArray(),
    );
    expect(geometry.boundingSphere!.radius, 'bounding sphere radius').toBe(fresh.boundingSphere!.radius);
  });

  test('frame timer caps at 30 at 60 and 120 Hz', () => {
    expect(MIN_FRAME_MS).toBe(32);
    for (const hz of [60, 120, 144, 240]) {
      // It draws on the first refresh at least 32 ms after the last frame drawn: every 2nd at 60 Hz
      // and every 4th at 120 Hz (30 a second), every 5th at 144 Hz (28.8), every 8th at 240 Hz (30).
      const every = Math.ceil(MIN_FRAME_MS / (1000 / hz));
      for (const wobble of [0, 1]) {
        const timer = createFrameTimer();
        let drawn = 0,
          worst = 0,
          last = Number.NEGATIVE_INFINITY;
        // Ten seconds of screen refreshes, each up to `wobble` ms early or late.
        for (let i = 0; i < hz * 10; i++) {
          const now = (i * 1000) / hz + (wobble ? Math.sin(i * 12.9898) * wobble : 0);
          if (timer.due(now)) {
            drawn++;
            worst = Math.max(worst, 1000 / (now - last));
            last = now;
          }
        }
        expect(drawn, `${hz} Hz`).toBeLessThanOrEqual(300);
        expect(worst, `${hz} Hz, fastest pair of frames`).toBeLessThanOrEqual(1000 / MIN_FRAME_MS);
        if (!wobble) expect(drawn, `${hz} Hz`).toBe(Math.ceil((hz * 10) / every));
        // A refresh that comes a little early can cost a frame, never add one.
        else expect(drawn, `${hz} Hz with wobble`).toBeGreaterThanOrEqual(200);
      }
    }
  });

  test('frame timer stays at 30 when refreshes come a little fast', () => {
    // A screen with a variable refresh rate, or the tests' 120 Hz stand-in that offers frames with a timer, can offer
    // refreshes slightly more often than their rate says. Four refreshes 8.1 ms apart are 32.4 ms: past the 32 ms gap,
    // so a timer that only counts from the last frame drew 30.9 a second. In CI the 120 Hz browser test measured 30.64 (PR 3d).
    for (const every of [8, 8.1, 16, 16.2]) {
      const timer = createFrameTimer();
      const drawn: number[] = [];
      for (let now = 0; now <= 10_000; now += every) if (timer.due(now)) drawn.push(now);
      // The fastest stretch of 3 seconds, as the browser test measures it.
      let fastest = 0;
      for (let a = 0, b = 0; a < drawn.length; a++) {
        while (b < drawn.length && drawn[b]! - drawn[a]! <= 3000) b++;
        if (drawn[b - 1]! - drawn[a]! >= 2900)
          fastest = Math.max(fastest, (b - 1 - a) / ((drawn[b - 1]! - drawn[a]!) / 1000));
      }
      expect(drawn.length, `${every} ms apart, frames in 10 s`).toBeLessThanOrEqual(301);
      expect(fastest, `${every} ms apart, fastest 3 s`).toBeLessThanOrEqual(30.05);
      expect(drawn.length, `${every} ms apart, still about 30 a second`).toBeGreaterThan(250);
      for (let i = 1; i < drawn.length; i++)
        expect(drawn[i]! - drawn[i - 1]!, `${every} ms apart`).toBeGreaterThanOrEqual(MIN_FRAME_MS);
    }
  });

  test('scene draws only approved text', () => {
    const approved = approvedText();
    // Nothing is approved yet (AC-49), so the scene draws no text at all.
    expect(approved).toEqual([]);
    for (const detail of ['full', 'low'] as const)
      for (const season of SEASONS) {
        const { art, texts } = build({ season, advent: season === 'winter', light: true }, detail);
        expect(
          texts.filter((text) => !approved.includes(text)),
          `${season}, ${detail}`,
        ).toEqual([]);
        art.dispose();
      }
    // The list is the only way in: words the owner approves are what gets drawn.
    expect(approvedText({ screenTitle: 'A', board: ['B', undefined] })).toEqual(['A', 'B']);
  });

  /** A made-up model in the head model's own layout (a small pyramid, not anyone's head), with changes the reader must
   *  refuse. Each change is applied to the JSON or to the finished file. */
  interface MadeUp {
    json?: (gltf: Record<string, unknown>) => void;
    file?: (glb: Buffer) => Buffer;
    triangles?: number;
  }
  const madeUpModel = ({ json, file, triangles = 4 }: MadeUp = {}): ArrayBuffer => {
    const positions = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]).buffer);
    const colours = Buffer.from([220, 172, 151, 255, 78, 56, 41, 255, 220, 172, 151, 255, 116, 64, 42, 255]);
    const pyramid = [0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3];
    const indices = Buffer.from(
      new Uint16Array(Array.from({ length: triangles * 3 }, (_, k) => pyramid[k % 12]!)).buffer,
    );
    const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
    const bin = pad(Buffer.concat([positions, colours, indices]), 0);
    const gltf: Record<string, unknown> = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: positions.length + colours.length + indices.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: positions.length, byteStride: 12, target: 34962 },
        { buffer: 0, byteOffset: positions.length, byteLength: colours.length, byteStride: 4, target: 34962 },
        { buffer: 0, byteOffset: positions.length + colours.length, byteLength: indices.length, target: 34963 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] },
        { bufferView: 1, componentType: 5121, normalized: true, count: 4, type: 'VEC4' },
        { bufferView: 2, componentType: 5123, count: triangles * 3, type: 'SCALAR' },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices: 2, mode: 4 }] }],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    };
    json?.(gltf);
    const text = pad(Buffer.from(JSON.stringify(gltf)), 0x20);
    const chunk = (type: string, data: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32LE(data.length, 0);
      head.write(type, 4, 'latin1');
      return Buffer.concat([head, data]);
    };
    const body = Buffer.concat([chunk('JSON', text), chunk('BIN\0', bin)]);
    const header = Buffer.alloc(12);
    header.write('glTF', 0, 'latin1');
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + body.length, 8);
    const glb = file ? file(Buffer.concat([header, body])) : Buffer.concat([header, body]);
    return glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) as ArrayBuffer;
  };
  /** The glTF JSON's accessors, buffer views and the mesh's one primitive, to change in a made-up model. */
  type Gltf = {
    accessors: Record<string, unknown>[];
    bufferViews: Record<string, unknown>[];
    meshes: { primitives: Record<string, unknown>[] }[];
  };
  const gltfOf = (gltf: Record<string, unknown>) => gltf as unknown as Gltf;
  /** The file with its stated length set to its real length, after a change that adds bytes. */
  const restate = (glb: Buffer) => {
    glb.writeUInt32LE(glb.length, 8);
    return glb;
  };
  /** The head model in the repo (AC-46). */
  const HEAD_FILE = new URL('../src/assets/personal/head.glb', import.meta.url);
  const headFile = () => {
    const file = readFileSync(HEAD_FILE);
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer;
  };

  test('head reader reads the model and refuses other layouts', () => {
    const real = readHead(headFile());
    expect(real.indices.length / 3, 'the head model within the triangle limit').toBeLessThanOrEqual(
      MODEL_LIMITS.triangles,
    );
    expect(real.colours.length / 4, 'a colour for each corner').toBe(real.positions.length / 3);

    const model = readHead(madeUpModel());
    expect(Array.from(model.positions)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(Array.from(model.colours.subarray(0, 4))).toEqual([220, 172, 151, 255]);
    expect(Array.from(model.indices)).toEqual([0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3]);
    expect(readHead(madeUpModel({ triangles: MODEL_LIMITS.triangles })).indices.length, 'at the triangle limit').toBe(
      MODEL_LIMITS.triangles * 3,
    );

    const refused: Record<string, MadeUp> = {
      'an extension (glTF XMP data)': {
        json: (g) =>
          Object.assign(g, { extensionsUsed: ['KHR_xmp_json_ld'], extensions: { KHR_xmp_json_ld: { packets: [{}] } } }),
      },
      'a material': {
        json: (g) => {
          g.materials = [{ pbrMetallicRoughness: {} }];
        },
      },
      'a texture': {
        json: (g) =>
          Object.assign(g, { images: [{ bufferView: 0, mimeType: 'image/png' }], textures: [{ source: 0 }] }),
      },
      'shading directions (another attribute)': {
        json: (g) => {
          gltfOf(g).meshes[0]!.primitives[0]!.attributes = { POSITION: 0, COLOR_0: 1, NORMAL: 0 };
        },
      },
      'no colours': {
        json: (g) => {
          gltfOf(g).meshes[0]!.primitives[0]!.attributes = { POSITION: 0 };
        },
      },
      'colours as numbers with a decimal point': {
        json: (g) => {
          gltfOf(g).accessors[1]!.componentType = 5126;
        },
      },
      'two meshes': {
        json: (g) => {
          g.meshes = [...gltfOf(g).meshes, ...gltfOf(g).meshes];
        },
      },
      'an extension inside the mesh': {
        json: (g) => {
          gltfOf(g).meshes[0]!.primitives[0]!.extensions = { KHR_materials_variants: {} };
        },
      },
      'a node that moves the model': {
        json: (g) => {
          g.nodes = [{ mesh: 0, translation: [0, 1, 0] }];
        },
      },
      'lines, not triangles': {
        json: (g) => {
          gltfOf(g).meshes[0]!.primitives[0]!.mode = 1;
        },
      },
      'interleaved corners': {
        json: (g) => {
          gltfOf(g).bufferViews[0]!.byteStride = 16;
        },
      },
      'an accessor outside the file': {
        json: (g) => {
          gltfOf(g).accessors[0]!.count = 400;
        },
      },
      // The last 2 bytes are the last triangle's last corner.
      'a triangle naming a missing corner': {
        file: (glb) => {
          glb.writeUInt16LE(9, glb.length - 2);
          return glb;
        },
      },
      'over the triangle limit': { triangles: MODEL_LIMITS.triangles + 1 },
      'over the size limit': { file: (glb) => restate(Buffer.concat([glb, Buffer.alloc(MODEL_LIMITS.bytes)])) },
      'an extra chunk': {
        file: (glb) =>
          restate(Buffer.concat([glb, Buffer.from([4, 0, 0, 0]), Buffer.from('XTRA', 'latin1'), Buffer.from('more')])),
      },
      'data after its stated length': { file: (glb) => Buffer.concat([glb, Buffer.from('after the end')]) },
      'another file': { file: () => Buffer.from('not a model at all, just some text') },
    };
    for (const [what, change] of Object.entries(refused)) {
      expect(() => readHead(madeUpModel(change)), `refuses a model with ${what}`).toThrow(/head model refused/);
    }
  });

  /** The figure's head, hands and cursor in a built scene. */
  const figureOf = (scene: Scene) => {
    const named = (name: string) => {
      const found: Object3D[] = [];
      scene.traverse((ob) => {
        if (ob.name === name) found.push(ob);
      });
      return found;
    };
    const [head] = named('figure-head');
    const hands = named('figure-hand') as Mesh[];
    const [cursor] = named('figure-cursor');
    expect(head && cursor && hands.length === 2, 'the head, both hands and the cursor').toBe(true);
    return { head: head!, hands, cursor: cursor!, model: () => named('figure-head-model')[0] as Mesh | undefined };
  };

  test('figure keeps typing with the head model', () => {
    const { art, scene } = build({ season: 'autumn', advent: false, light: true }, 'low');
    const { head, hands, cursor, model } = figureOf(scene);
    const standIn = head.children.filter((part) => part.visible);
    expect(standIn.length, 'the stand-in head: the round head, the hair cap and two ears').toBe(4);
    expect(model(), 'no model yet').toBeUndefined();

    art.setHead(readHead(headFile()));
    const shown = model();
    expect(shown, 'the model is on the figure').toBeDefined();
    expect(shown!.parent, 'the model is in the head, so it bobs with it').toBe(head);
    expect(shown!.scale.x, 'the model at its size').toBe(HEAD_PLACE.scale);
    expect(
      standIn.every((part) => !part.visible),
      'the stand-in head is hidden',
    ).toBe(true);
    expect((shown!.material as MeshStandardMaterial).vertexColors, 'the model shows its own colours').toBe(true);
    expect(shown!.geometry.getAttribute('normal'), 'shading directions worked out from the shape').toBeDefined();
    const box = new Box3().setFromObject(shown!);
    const size = box.getSize(new Vector3());
    expect(size.y, 'about as tall as the stand-in head (0.25)').toBeGreaterThan(0.2);
    expect(size.y, 'about as tall as the stand-in head (0.25)').toBeLessThan(0.3);

    // At the window, over two seconds: the hands keep typing, the head keeps bobbing and the cursor keeps blinking.
    const seen = { head: new Set<string>(), hands: new Set<string>(), cursor: new Set<boolean>() };
    for (let t = 0; t < 2; t += 0.05) {
      art.update(t, 1, 0.05, NO_MOUSE);
      seen.head.add(head.rotation.toArray().join());
      seen.hands.add(hands.map((hand) => hand.position.toArray().join()).join());
      seen.cursor.add(cursor.visible);
    }
    expect(seen.head.size, 'the head bobs').toBeGreaterThan(30);
    expect(seen.hands.size, 'the hands type').toBeGreaterThan(30);
    expect([...seen.cursor].sort(), 'the cursor blinks').toEqual([false, true]);
    expect(counts(scene).bad, 'no NaN with the head model').toBe(0);
    art.dispose();
  });

  test("the figure's skin is the model's skin colour", () => {
    // The model's colours, from linear light back to the page's colours (sRGB), by how many corners have each.
    const { colours } = readHead(headFile());
    const toSrgb = (v: number) => {
      const c = v / 255;
      return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
    };
    const tally = new Map<string, number>();
    for (let i = 0; i < colours.length; i += 4) {
      const key = [colours[i]!, colours[i + 1]!, colours[i + 2]!].map(toSrgb).join();
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    // Its two main colours are the skin and the hair; the skin is the lighter one. Turned into 8-bit linear light and
    // back, a colour can move by one level.
    const lightness = ([r, g, b]: number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    const [skin, hair] = [...tally.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([key]) => key.split(',').map(Number))
      .sort((a, b) => lightness(b) - lightness(a));
    const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const near = (colour: number[], hex: string) => colour.every((v, k) => Math.abs(v - rgb(hex)[k]!) <= 1);
    expect(near(skin!, FIGURE_COLOURS.skin), `the model's skin ${skin} is FIGURE_COLOURS.skin`).toBe(true);
    expect(near(hair!, FIGURE_COLOURS.hair), `the model's hair ${hair} is FIGURE_COLOURS.hair`).toBe(true);

    // The neck and the hands are that skin colour, and the stand-in's hair cap that hair colour.
    const { scene, art } = build({ season: 'summer', advent: false, light: true }, 'low');
    const { head, hands } = figureOf(scene);
    const hex = (ob: Object3D) =>
      `#${((ob as Mesh).material as MeshStandardMaterial).color.getHexString().toUpperCase()}`;
    expect(hands.map(hex), 'the hands').toEqual([FIGURE_COLOURS.skin, FIGURE_COLOURS.skin]);
    const neck = head.parent!.children.filter(
      (ob) => ob instanceof Mesh && ob.position.distanceTo(head.position) < 0.2 && ob !== head,
    );
    expect(neck.map(hex), 'the neck, just under the head').toContain(FIGURE_COLOURS.skin);
    expect(head.children.map(hex), 'the stand-in hair cap').toContain(FIGURE_COLOURS.hair);
    art.dispose();
  });

  test("the figure's head is in view at the bottom of About", async ({ page }) => {
    // Where the head model is on the canvas at the end of the camera's path, as shares of the canvas's width and height:
    // over the head's whole bob (its turn and tilt repeat every 21 s), with no mouse and with the mouse lean at its
    // extremes. A box around the model in the world, so a little larger than the head itself.
    const { art, scene, camera } = build({ season: 'winter', advent: false, light: true }, 'low');
    art.setHead(readHead(headFile()));
    const shown = figureOf(scene).model()!;
    const corner = new Vector3();
    const headOnCanvas = (width: number, height: number) => {
      art.fit(width, height);
      camera.aspect = width / height;
      const on = { left: 1, right: 0, top: 1, bottom: 0 };
      for (const ptr of POINTERS)
        for (let t = 0; t < 21; t += 0.15) {
          art.update(t, 1, 0, ptr);
          scene.updateMatrixWorld(true);
          camera.updateMatrixWorld(true);
          const box = new Box3().setFromObject(shown);
          for (const x of [box.min.x, box.max.x])
            for (const y of [box.min.y, box.max.y])
              for (const z of [box.min.z, box.max.z]) {
                corner.set(x, y, z).project(camera);
                const across = (corner.x + 1) / 2,
                  down = (1 - corner.y) / 2;
                on.left = Math.min(on.left, across);
                on.right = Math.max(on.right, across);
                on.top = Math.min(on.top, down);
                on.bottom = Math.max(on.bottom, down);
              }
        }
      return on;
    };

    // At the bottom of About, with the scene forced on (its drawing skipped: only the canvas's place counts), the head is
    // on screen between the Contact card and the footer, in the empty band About leaves there, at least CLEAR_PX from
    // each: on phones, a tablet, laptops and a large screen. Not phones turned sideways: their window is so short that
    // the head ends just above the footer (SPEC.md, decision log, PR 5).
    const CLEAR_PX = 24;
    await logFrames(page, { draw: false });
    for (const size of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 720 },
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 },
    ]) {
      const what = `${size.width}×${size.height}`;
      await page.setViewportSize(size);
      await page.goto(SCENE_PAGE);
      await expect(sceneCanvas(page), `${what}: the scene's canvas`).toHaveCount(1, { timeout: FIRST_FRAME_TIMEOUT });
      const at = await page.evaluate(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        const canvas = document.querySelector('canvas.scene-canvas')!.getBoundingClientRect();
        return {
          bottom: Math.round(window.scrollY) === document.documentElement.scrollHeight - window.innerHeight,
          width: document.documentElement.clientWidth,
          height: window.innerHeight,
          canvas: { left: canvas.left, top: canvas.top, width: canvas.width, height: canvas.height },
          contact: document.querySelector('section.contact')!.getBoundingClientRect().bottom,
          footer: document.querySelector('.site-footer__inner')!.getBoundingClientRect().top,
        };
      });
      expect(at.bottom, `${what}: scrolled to the bottom`).toBe(true);
      const on = headOnCanvas(at.canvas.width, at.canvas.height);
      const head = {
        left: at.canvas.left + on.left * at.canvas.width,
        right: at.canvas.left + on.right * at.canvas.width,
        top: at.canvas.top + on.top * at.canvas.height,
        bottom: at.canvas.top + on.bottom * at.canvas.height,
      };
      const where = `${what}: head ${head.top.toFixed(0)}–${head.bottom.toFixed(0)} px down, ${head.left.toFixed(0)}–${head.right.toFixed(0)} px across; band ${at.contact.toFixed(0)}–${at.footer.toFixed(0)} px`;
      expect(head.top - at.contact, `${where}: the head clear of the Contact card`).toBeGreaterThanOrEqual(CLEAR_PX);
      expect(at.footer - head.bottom, `${where}: the head clear of the footer`).toBeGreaterThanOrEqual(CLEAR_PX);
      expect(head.left >= 0 && head.right <= at.width, `${where}: the head across the window`).toBe(true);
    }
    art.dispose();
  });

  test('seasons follow the local date', () => {
    const at = (month: number, day: number) => seasonFor(new Date(2026, month - 1, day));
    expect(at(12, 1)).toEqual({ season: 'winter', advent: true });
    expect(at(1, 13)).toEqual({ season: 'winter', advent: true });
    expect(at(1, 14)).toEqual({ season: 'winter', advent: false });
    expect(at(2, 28)).toEqual({ season: 'winter', advent: false });
    expect(at(3, 1)).toEqual({ season: 'spring', advent: false });
    expect(at(5, 31).season).toBe('spring');
    expect(at(6, 1).season).toBe('summer');
    expect(at(8, 31).season).toBe('summer');
    expect(at(9, 1).season).toBe('autumn');
    expect(at(11, 30)).toEqual({ season: 'autumn', advent: false });
  });
});
