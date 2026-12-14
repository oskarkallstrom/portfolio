// The scene on the page: sky, light, the house on the made-up street with its room and the figure
// at the desk, weather, the seasons, day and night, and the camera path. The city comes from the
// background thread (world.ts) and is added piece by piece with `add`. Ported from the design;
// three.js 0.187 differs from the design's 0.158 only where noted.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Euler,
  ExtrudeGeometry,
  Float32BufferAttribute,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  Scene,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Sphere,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
  type MeshStandardMaterialParameters,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { buildingIndex, type BuildingIndex } from './buildings';
import { DETAIL, type Detail } from './detail';
import { FIGURE_COLOURS, ROOM_AT } from './face';
import {
  BAY,
  C,
  facadeGeometry,
  FL0,
  FLH,
  FLOOR,
  HH,
  HW,
  houseWindows,
  HX0,
  HZ,
  merge,
  sm,
  TB,
  TF,
  tm,
  V3,
  WX,
  type MergeItem,
} from './geometry';
import { HEAD_PLACE, type HeadModel } from './head';
import {
  MOVER_STRIDE,
  PED_STRIDE,
  TREE_STRIDE,
  type FromWorker,
  type Lane,
  type Lights,
  type VertexData,
} from './protocol';
import { Random } from './random';
import { SEASONS, type Season } from './season';
import { domCanvas, paintTextures, type MakeCanvas, type Textures } from './textures';
import { laneAt, type LanePoint } from './world';

/** What the scene needs from the renderer. The tests pass a stand-in. */
export type ArtRenderer = Pick<WebGLRenderer, 'capabilities' | 'shadowMap' | 'toneMapping' | 'toneMappingExposure'>;

/** Bakes the sky into the light that shiny surfaces reflect (three.js's PMREMGenerator on the page). */
export interface EnvironmentBaker {
  fromScene(scene: Scene, sigma: number, near: number, far: number): { texture: Texture; dispose(): void };
  dispose(): void;
}

export interface Look {
  season: Season;
  advent: boolean;
  /** Day in the light theme, night in the dark theme. */
  light: boolean;
}

export interface ArtOptions extends Look {
  renderer: ArtRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  detail: Detail;
  environment: EnvironmentBaker;
  makeCanvas?: MakeCanvas;
  /** The house's facade from the background thread, once it has arrived. Without this option the page makes it. */
  facade?: () => VertexData | undefined;
}

/** The mouse: its position from -1 to 1 across the window, if it is over the page. */
export interface Pointer {
  has: boolean;
  nx: number;
  ny: number;
}

interface Mover {
  lane: Lane;
  p: number;
  dir: number;
  v: number;
  big: boolean;
  k: number;
}
interface Ped {
  lane: Lane;
  p: number;
  dir: number;
  v: number;
  off: number;
}

/** The city as it arrives, and what the tests read. */
export interface World {
  /** Every piece is in the scene. */
  ready: boolean;
  /** Trees: x, z, size, lit, random number (TREE_STRIDE numbers each). */
  trees: Float64Array;
  movers: Mover[];
  peds: Ped[];
  /** Kept above the roofs by this; null until the buildings arrive. */
  buildings: BuildingIndex | null;
  house: Vector3;
  cen: Vector3;
}

export interface Art {
  /** Most screen pixels drawn per CSS pixel, and the most pixels drawn in all. */
  dpr: number;
  budget: number;
  world: World;
  /** How far the scene is between day (0) and night (1) after the last update. */
  night: number;
  /** The random generator, which carries on in the background thread and comes back with `done`. */
  rng: Random;
  /** How far the camera had to rise above a roof in the last update (for the tests). */
  lastNeed: number;
  /** Adds the next piece of the city from the background thread. */
  add(part: FromWorker): void;
  fit(width: number, height: number): void;
  recolor(look: Look): void;
  /** Puts the owner's head model (head.ts) on the figure in place of the stand-in head: the round head, the hair cap
   *  and the ears. */
  setHead(model: HeadModel): void;
  /** The camera's distance, height angle and turn at time t (seconds) and scroll progress s (0 to 1). */
  camPose(t: number, s: number): { d: number; el: number; az: number };
  /** Moves everything to time t at scroll progress s; dt is the time since the last update. */
  update(t: number, s: number, dt: number, ptr: Pointer): void;
  dispose(): void;
}

interface SeasonLook {
  el: number;
  sunI: number;
  dz: number[];
  dh: number[];
  nz: number[];
  nh: number[];
  cloud: number;
  stars: number;
  fog: [number, number];
  fogD: string;
  fogN: string;
  ground: string;
  walk: string;
  road: string;
  roadR: number;
  path: string;
  pave: string;
  water: string;
  waterR: number;
  crown: string[] | null;
  hemiG: string;
  exp: [number, number];
  winLit: number;
  prt: 'snow' | 'petals' | 'none' | 'rain';
}
const SEA: Record<Season, SeasonLook> = {
  winter: {
    el: 0.13,
    sunI: 1.7,
    dz: [0.25, 0.32, 0.42],
    dh: [0.62, 0.66, 0.7],
    nz: [0.003, 0.006, 0.016],
    nh: [0.07, 0.055, 0.05],
    cloud: 0.62,
    stars: 1,
    fog: [0.0021, 0.0017],
    fogD: '#C3CAD2',
    fogN: '#11151D',
    ground: '#E4EAF0',
    walk: '#C9CED4',
    road: '#7E848B',
    roadR: 0.45,
    path: '#DCE2E8',
    pave: '#BFC4CA',
    water: '#C9D3DB',
    waterR: 0.5,
    crown: null,
    hemiG: '#C9D2DC',
    exp: [0.95, 1.05],
    winLit: 1.15,
    prt: 'snow',
  },
  spring: {
    el: 0.5,
    sunI: 3.0,
    dz: [0.12, 0.27, 0.6],
    dh: [0.58, 0.68, 0.8],
    nz: [0.004, 0.008, 0.02],
    nh: [0.05, 0.04, 0.045],
    cloud: 0.38,
    stars: 1,
    fog: [0.0014, 0.0014],
    fogD: '#B7C6D6',
    fogN: '#0C1018',
    ground: '#6F9C4A',
    walk: '#8D8B86',
    road: '#3C3F44',
    roadR: 0.7,
    path: '#B3A994',
    pave: '#9A948A',
    water: '#2C4A55',
    waterR: 0.1,
    crown: ['#8DBF5A', '#9CCB66', '#7FB352', '#F2B7C9'],
    hemiG: '#6E6457',
    exp: [0.88, 1.05],
    winLit: 1.0,
    prt: 'petals',
  },
  summer: {
    el: 0.84,
    sunI: 3.4,
    dz: [0.07, 0.2, 0.55],
    dh: [0.55, 0.67, 0.82],
    nz: [0.03, 0.05, 0.12],
    nh: [0.3, 0.24, 0.3],
    cloud: 0.16,
    stars: 0.15,
    fog: [0.0011, 0.0011],
    fogD: '#B7C6D6',
    fogN: '#2B3044',
    ground: '#5A8A3C',
    walk: '#8D8B86',
    road: '#3C3F44',
    roadR: 0.85,
    path: '#B8AD96',
    pave: '#9C968C',
    water: '#2A4F5C',
    waterR: 0.08,
    crown: ['#4F7F3A', '#5A8A40', '#46733A'],
    hemiG: '#6E6457',
    exp: [0.85, 1.0],
    winLit: 0.55,
    prt: 'none',
  },
  autumn: {
    el: 0.3,
    sunI: 1.3,
    dz: [0.22, 0.27, 0.34],
    dh: [0.5, 0.53, 0.56],
    nz: [0.004, 0.006, 0.012],
    nh: [0.08, 0.055, 0.045],
    cloud: 0.82,
    stars: 0,
    fog: [0.0021, 0.0018],
    fogD: '#9EA6AE',
    fogN: '#0E1117',
    ground: '#6B7A3E',
    walk: '#6F6E6A',
    road: '#2A2D31',
    roadR: 0.22,
    path: '#8E8676',
    pave: '#7A756D',
    water: '#233A42',
    waterR: 0.1,
    crown: ['#D8892B', '#C2512A', '#E3B23C', '#B8762F', '#8E9A3A'],
    hemiG: '#5E5648',
    exp: [0.92, 1.05],
    winLit: 1.1,
    prt: 'rain',
  },
};

const GROUND_LAYERS: readonly string[] = ['water', 'grass', 'sand', 'pave', 'road', 'path'];

/** Seconds the change between day and night takes on the scene's clock (AC-33: the other mode within 2 seconds). It
 *  is timed, not stepped per frame, so slow frames can't stretch it; the design eased by frame, which took about 2.6 s. */
export const FADE_S = 1.2;

/** At the window (the end of the camera's path), where the point the camera looks at sits on the canvas: this share
 *  of its height from the top, below the middle. That point is just under the middle of the figure's head, so the head
 *  lands in the empty band About leaves between the Contact card and the footer (global.css, `.about-page`) and no card
 *  covers it (AC-52). */
export const WINDOW_AIM_Y = 0.6;

const SKY_FRAGMENT = [
  'uniform vec3 uSun, uMoon, uDZen, uDHor, uNZen, uNHor; uniform float uNight, uTime, uCloud, uStars;',
  'varying vec3 vDir;',
  'float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }',
  'float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
  'float vn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), u.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), u.x), u.y); }',
  'float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s; }',
  'void main() {',
  '  vec3 d = normalize(vDir); float y = d.y, yy = max(y, 0.0), hz = pow(1.0 - yy, 5.0);',
  '  vec3 day = mix(uDZen, uDHor, hz);',
  '  float az = max(dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0);',
  '  day += vec3(0.9, 0.5, 0.22) * hz * pow(az, 4.0) * 0.4 * (1.0 - uCloud);',
  '  float sd = max(dot(d, uSun), 0.0);',
  '  day += vec3(1.0, 0.78, 0.5) * (pow(sd, 6.0) * 0.25 + pow(sd, 90.0) * 0.9);',
  '  vec3 night = mix(uNZen, uNHor, pow(1.0 - yy, 6.0));',
  '  vec3 sp = d * 260.0; float hs = hash3(floor(sp));',
  '  float st = step(0.9935, hs) * smoothstep(0.02, 0.25, y) * (1.0 - smoothstep(0.0, 0.42, length(fract(sp) - 0.5)));',
  '  night += vec3(0.85, 0.9, 1.0) * st * (0.55 + 0.45 * sin(uTime * 1.7 + hs * 90.0)) * 2.2 * uStars * (1.0 - uCloud);',
  '  float md = max(dot(d, uMoon), 0.0);',
  '  night += vec3(0.85, 0.88, 1.0) * (smoothstep(0.99975, 0.99985, md) * 5.0 + pow(md, 400.0) * 0.12 + pow(md, 25.0) * 0.025) * (1.0 - 0.8 * uCloud);',
  '  vec3 col = mix(day, night, uNight);',
  '  if (y > 0.0) {',
  '    vec2 cu = d.xz / (y + 0.12) * 1.6 + vec2(uTime * 0.012, uTime * 0.005);',
  '    float c = fbm(cu), cov = smoothstep(1.0 - uCloud - 0.12, 1.0 - uCloud + 0.28, c) * smoothstep(0.0, 0.12, y);',
  '    vec3 cd = mix(vec3(0.95, 0.95, 0.97), vec3(0.55, 0.58, 0.63), uCloud) * (0.75 + 0.35 * pow(sd, 3.0)) + vec3(1.0, 0.8, 0.6) * pow(sd, 12.0) * 0.4;',
  '    vec3 cn = uNHor * 1.6 + vec3(0.02, 0.018, 0.015);',
  '    col = mix(col, mix(cd * mix(1.0, 0.85, c), cn, uNight), cov * 0.92);',
  '  }',
  '  col += (1.0 - uNight) * vec3(1.0, 0.93, 0.82) * smoothstep(0.99955, 0.9998, sd) * 40.0 * (1.0 - uCloud);',
  '  col = mix(col, mix(uDHor * 0.7, uNHor * 0.6, uNight), 1.0 - smoothstep(-0.08, 0.0, y));',
  '  gl_FragColor = vec4(col, 1.0);',
  '  #include <tonemapping_fragment>',
  '  #include <colorspace_fragment>',
  '}',
].join('\n');
const SKY_VERTEX =
  'varying vec3 vDir;\nvoid main() { vec4 wp = modelMatrix * vec4(position, 1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * wp; gl_Position.z = gl_Position.w; }';

/** A shape from the background thread, ready to draw. */
function geometryOf(d: VertexData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(d.position, 3));
  g.setAttribute('normal', new BufferAttribute(d.normal, 3));
  if (d.uv) g.setAttribute('uv', new BufferAttribute(d.uv, 2));
  if (d.color) g.setAttribute('color', new BufferAttribute(d.color, 3));
  if (d.sphere) g.boundingSphere = new Sphere(new Vector3(d.sphere[0], d.sphere[1], d.sphere[2]), d.sphere[3]);
  return g;
}

/** Sets the scene up, one step per `yield`, and returns it ready to draw. Run it to the end before
 *  calling anything on the result. A step that yields `false` is waiting for the background thread: try it again in
 *  the next frame. */
export function* createArt(o: ArtOptions): Generator<void | false, Art> {
  const { renderer, scene, camera } = o;
  const detail = DETAIL[o.detail];
  const rng = new Random();
  const rnd = () => rng.next();
  const pick = <T>(a: readonly T[]): T => rng.pick(a);
  const std = (p: MeshStandardMaterialParameters) => new MeshStandardMaterial(p);
  const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
  const mesh = <G extends BufferGeometry, M extends Material>(
    g: G,
    m: M,
    parent?: Object3D | null,
    x?: number,
    y?: number,
    z?: number,
  ): Mesh<G, M> => {
    const ob = new Mesh(g, m);
    ob.position.set(x || 0, y || 0, z || 0);
    (parent || scene).add(ob);
    return ob;
  };
  const ptsOf = (
    arr: ArrayLike<number>,
    mat: PointsMaterial,
    cols?: Float32Array,
  ): Points<BufferGeometry, PointsMaterial> => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(arr, 3));
    if (cols) g.setAttribute('color', new Float32BufferAttribute(cols, 3));
    const ob = new Points(g, mat);
    ob.frustumCulled = false;
    scene.add(ob);
    return ob;
  };
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = detail.shadows;
  // The design used PCFSoftShadowMap, which three.js 0.187 replaces with PCFShadowMap anyway (with a
  // warning); PCFShadowMap now draws soft edges itself.
  renderer.shadowMap.type = PCFShadowMap;

  const site = new Group();
  scene.add(site);

  // ---------- textures ----------
  const tx: Textures = yield* paintTextures(
    o.makeCanvas ?? domCanvas,
    rng,
    Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    {},
  );
  // The sky, its light and the sun are a step of their own after the last texture (AC-39).
  yield;

  // ---------- sky with clouds, environment, lights ----------
  const U3 = () => ({ value: V3(0, 0, 0) });
  const skyMat = new ShaderMaterial({
    uniforms: {
      uSun: { value: V3(0, 1, 0) },
      uMoon: { value: V3(0.3, 0.35, -0.89).normalize() },
      uDZen: U3(),
      uDHor: U3(),
      uNZen: U3(),
      uNHor: U3(),
      uNight: { value: 1 },
      uTime: { value: 0 },
      uCloud: { value: 0.3 },
      uStars: { value: 1 },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: BackSide,
    depthWrite: false,
  });
  const skyU = skyMat.uniforms as Record<'uSun' | 'uMoon' | 'uDZen' | 'uDHor' | 'uNZen' | 'uNHor', { value: Vector3 }> &
    Record<'uNight' | 'uTime' | 'uCloud' | 'uStars', { value: number }>;
  const sky = mesh(new SphereGeometry(1, 48, 24), skyMat);
  sky.scale.setScalar(2000);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  const envScene = new Scene();
  envScene.add(new Mesh(new SphereGeometry(50, 48, 24), skyMat));
  let envRT: { texture: Texture; dispose(): void } | null = null,
    envN = -1,
    envSeason = '';
  const fog = new FogExp2(C('#10141C'), 0.0015);
  scene.fog = fog;
  const sun = new DirectionalLight(C('#FFE7C8'), 3);
  sun.castShadow = detail.shadows;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun, sun.target);
  const moon = new DirectionalLight(C('#9DB4E8'), 0.4);
  moon.position.copy(skyU.uMoon.value).multiplyScalar(300);
  scene.add(moon);
  const hemi = new HemisphereLight(C('#BFD4EA'), C('#6E6457'), 0.4);
  scene.add(hemi);

  // ---------- ground materials (the layers are filled once the city arrives) ----------
  const layer = (p: MeshStandardMaterialParameters, k: number) =>
    Object.assign(std(p), { polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 2 });
  const walkMat = std({ color: C('#8D8B86'), roughness: 0.9 });
  const ground = mesh(new PlaneGeometry(9000, 9000), walkMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const waterMat = layer({ color: C('#25404A'), roughness: 0.12, metalness: 0.1, envMapIntensity: 1.2 }, 1);
  const grassMat = layer({ color: C('#5C8C3C'), roughness: 1 }, 2),
    sandMat = layer({ color: C('#C8B48C'), roughness: 1 }, 2);
  const paveMat = layer({ color: C('#9A948A'), roughness: 0.9 }, 3),
    roadMat = layer({ color: C('#3C3F44'), roughness: 0.85 }, 4),
    pathMat = layer({ color: C('#B3A994'), roughness: 1 }, 5);
  yield;

  // ---------- the house: one ordinary turn-of-the-century building on the made-up street ----------
  const hero = new Group();
  hero.position.set(HX0, 0, HZ);
  site.add(hero);
  const wins = houseWindows();
  const plaster = std({ color: C('#D6AE76'), map: tx.stucco, roughness: 0.92 });
  // The background thread makes the facade (facadeGeometry); until it has arrived, this step waits a frame at a time.
  let madeFacade = o.facade?.();
  while (o.facade && !madeFacade) {
    yield false;
    madeFacade = o.facade();
  }
  const facade = mesh(madeFacade ? geometryOf(madeFacade) : facadeGeometry(), plaster, hero, 0, 0, -0.6);
  facade.castShadow = facade.receiveShadow = true;
  // The walls, trim and joinery are several steps of their own on a slow phone (AC-39): the walls and the trim on top,
  // the windows floor by floor, then the ground floor.
  yield;
  for (const ob of [
    mesh(box(0.6, HH, 13.4), plaster, hero, 0.3, HH / 2, -7.3),
    mesh(box(0.6, HH, 13.4), plaster, hero, HW - 0.3, HH / 2, -7.3),
    mesh(box(HW, HH, 0.6), plaster, hero, HW / 2, HH / 2, -13.7),
  ])
    ob.castShadow = ob.receiveShadow = true;
  const trimL: MergeItem[] = [],
    joinL: MergeItem[] = [],
    darkL: MergeItem[] = [],
    stoneL: MergeItem[] = [],
    gDark: MergeItem[] = [],
    gLit: MergeItem[] = [],
    gShop: MergeItem[] = [];
  const bx = (L: MergeItem[], w: number, h: number, d: number, x: number, y: number, z: number) =>
    L.push([box(w, h, d), tm(x, y, z)]);
  const prism = new CylinderGeometry(0.5, 0.5, 1, 3);
  prism.rotateX(Math.PI / 2);
  prism.rotateZ(Math.PI);
  prism.translate(0, 0.25, 0);
  bx(trimL, HW + 0.3, 0.38, 0.32, HW / 2, FL0, 0.16);
  for (let f = 2; f <= 5; f++) bx(trimL, HW, 0.14, 0.1, HW / 2, FL0 + (f - 1) * FLH, 0.05);
  bx(trimL, HW + 1.0, 0.3, 1.0, HW / 2, HH - 0.15, 0.5);
  bx(trimL, HW + 0.6, 0.4, 0.6, HW / 2, HH - 0.5, 0.3);
  bx(trimL, HW + 0.3, 0.25, 0.3, HW / 2, HH - 0.82, 0.15);
  for (let x = 0.4; x < HW - 0.3; x += 0.38) bx(trimL, 0.16, 0.18, 0.24, x, HH - 1.05, 0.12);
  const joinery = (L: MergeItem[], xc: number, y0: number, z: number) => {
    bx(L, 0.07, 1.9, 0.08, xc - 0.59, y0 + 0.95, z);
    bx(L, 0.07, 1.9, 0.08, xc + 0.59, y0 + 0.95, z);
    bx(L, 1.25, 0.07, 0.08, xc, y0 + 1.865, z);
    bx(L, 1.25, 0.07, 0.08, xc, y0 + 0.035, z);
    bx(L, 0.06, 1.9, 0.08, xc, y0 + 0.95, z);
    bx(L, 1.25, 0.06, 0.08, xc, y0 + 1.39, z);
  };
  for (const w of wins) {
    const xc = w[0],
      y0 = w[1],
      f = w[2];
    bx(trimL, 0.16, 2.1, 0.08, xc - 0.705, y0 + 0.95, 0.04);
    bx(trimL, 0.16, 2.1, 0.08, xc + 0.705, y0 + 0.95, 0.04);
    bx(trimL, 1.73, 0.16, 0.08, xc, y0 + 1.98, 0.04);
    bx(trimL, 1.75, 0.1, 0.24, xc, y0 - 0.05, 0.12);
    if (f === 1)
      trimL.push([
        prism,
        new Matrix4().compose(V3(xc, y0 + 2.08, 0.06), new Quaternion(), V3(1.9 / 0.866, 0.5 / 0.75, 0.12)),
      ]);
    if (f === 2) bx(trimL, 1.7, 0.14, 0.2, xc, y0 + 2.18, 0.1);
    joinery(joinL, xc, y0, -0.16);
    if (f === TF && w[3] === TB) joinery(joinL, xc, y0, -0.5);
    else (rnd() < 0.45 ? gLit : gDark).push([new PlaneGeometry(1.2, 1.85), tm(xc, y0 + 0.95, -0.19)]);
    if (w[3] === 6) yield;
  }
  const BY = FL0 + FLH - 0.05;
  bx(trimL, 2.6, 0.16, 1.0, 3.5 * BAY, BY, 0.5);
  for (let k = 0; k < 9; k++) bx(darkL, 0.03, 0.9, 0.03, 3.5 * BAY - 1.2 + k * 0.3, BY + 0.53, 0.98);
  bx(darkL, 2.6, 0.04, 0.05, 3.5 * BAY, BY + 0.98, 0.98);
  for (let b = 0; b < 7; b++) {
    const x = (b + 0.5) * BAY;
    if (b === 3) {
      bx(trimL, 0.35, 3.7, 0.16, x - 1.15, 1.85, 0.08);
      bx(trimL, 0.35, 3.7, 0.16, x + 1.15, 1.85, 0.08);
      bx(trimL, 2.8, 0.3, 0.2, x, 3.85, 0.1);
      darkL.push([box(1.84, 2.5, 0.1), tm(x, 1.37, -0.3)]);
      gShop.push([new CircleGeometry(0.9, 20, 0, Math.PI), tm(x, 2.6, -0.32)]);
      continue;
    }
    bx(stoneL, BAY, 0.55, 0.1, x, 0.27, 0.05);
    bx(darkL, 0.08, 2.7, 0.1, x - 1.1, 2.05, -0.18);
    bx(darkL, 0.08, 2.7, 0.1, x + 1.1, 2.05, -0.18);
    bx(darkL, 2.3, 0.08, 0.1, x, 3.36, -0.18);
    bx(darkL, 2.3, 0.1, 0.1, x, 0.74, -0.18);
    bx(darkL, 0.06, 2.7, 0.1, x, 2.05, -0.18);
    gShop.push([new PlaneGeometry(2.2, 2.6), tm(x, 2.05, -0.22)]);
  }
  // Merging the trim, then the joinery, then the rest into one shape each are steps of their own too.
  yield;
  const glassDark = std({ color: C('#28323C'), roughness: 0.06, metalness: 0.1 });
  const glassLit = std({
    color: C('#28323C'),
    roughness: 0.06,
    metalness: 0.1,
    emissive: C('#FFB869'),
    emissiveIntensity: 0,
  });
  const shopGlass = std({
    color: C('#28323C'),
    roughness: 0.06,
    metalness: 0.1,
    emissive: C('#FFE2B8'),
    emissiveIntensity: 0,
  });
  const addM = (L: MergeItem[], m: Material, cast?: boolean) => {
    const ob = mesh(merge(L), m, hero);
    ob.receiveShadow = true;
    ob.castShadow = !!cast;
    return ob;
  };
  addM(trimL, std({ color: C('#EEE3CB'), roughness: 0.85 }), true);
  yield;
  addM(joinL, std({ color: C('#F4F1EA'), roughness: 0.45 }), true);
  yield;
  addM(darkL, std({ color: C('#2E2622'), roughness: 0.6 }), true);
  addM(stoneL, std({ color: C('#8D8780'), roughness: 0.9 }), true);
  addM(gDark, glassDark);
  addM(gLit, glassLit);
  addM(gShop, shopGlass);
  const tGlass = std({
    color: C('#9FB2BD'),
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    opacity: 0.14,
    envMapIntensity: 1.6,
    depthWrite: false,
  });
  const twx = TB * BAY + BAY / 2,
    twy = FL0 + (TF - 1) * FLH + 0.85 + 0.95;
  mesh(new PlaneGeometry(1.2, 1.85), tGlass, hero, twx, twy, -0.19);
  mesh(new PlaneGeometry(1.2, 1.85), tGlass, hero, twx, twy, -0.53);
  yield;

  // ---------- the room behind the window: a turn-of-the-century apartment ----------
  const room = new Group();
  site.add(room);
  const RW = 5.2,
    RD = 5.0,
    RH = 3.4,
    RZ = HZ - 0.62;
  const wallM = std({ color: C('#E9E3D8'), roughness: 0.95 }),
    whiteM = std({ color: C('#F5F2EC'), roughness: 0.6 });
  const plane = (w: number, h: number, m: Material, x: number, y: number, z: number, rx?: number, ry?: number) => {
    const ob = mesh(new PlaneGeometry(w, h), m, room, x, y, z);
    ob.rotation.set(rx || 0, ry || 0, 0);
    ob.receiveShadow = true;
    return ob;
  };
  plane(RW, RH, wallM, WX, FLOOR + RH / 2, RZ - RD);
  plane(RD, RH, wallM, WX - RW / 2, FLOOR + RH / 2, RZ - RD / 2, 0, Math.PI / 2);
  plane(RD, RH, wallM, WX + RW / 2, FLOOR + RH / 2, RZ - RD / 2, 0, -Math.PI / 2);
  plane(RW, RD, std({ map: tx.boards, roughness: 0.5 }), WX, FLOOR, RZ - RD / 2, -Math.PI / 2);
  plane(RW, RD, std({ color: C('#F3F0EA'), roughness: 1 }), WX, FLOOR + RH, RZ - RD / 2, Math.PI / 2);
  {
    const s = new Shape();
    s.moveTo(-RW / 2, 0);
    s.lineTo(RW / 2, 0);
    s.lineTo(RW / 2, RH);
    s.lineTo(-RW / 2, RH);
    s.lineTo(-RW / 2, 0);
    const h = new Path();
    h.moveTo(-0.625, 0.85);
    h.lineTo(0.625, 0.85);
    h.lineTo(0.625, 2.75);
    h.lineTo(-0.625, 2.75);
    h.lineTo(-0.625, 0.85);
    s.holes.push(h);
    const fw = mesh(new ShapeGeometry(s), wallM, room, WX, FLOOR, RZ - 0.002);
    fw.rotation.y = Math.PI;
  }
  const rL: MergeItem[] = [];
  for (const y of [0.07, 0.9, RH - 0.1]) {
    const hh = y > 3 ? 0.2 : y > 0.5 ? 0.05 : 0.14,
      dd = y > 3 ? 0.16 : 0.03;
    rL.push(
      [box(RW, hh, dd), tm(WX, FLOOR + y, RZ - RD + dd / 2)],
      [box(dd, hh, RD), tm(WX - RW / 2 + dd / 2, FLOOR + y, RZ - RD / 2)],
      [box(dd, hh, RD), tm(WX + RW / 2 - dd / 2, FLOOR + y, RZ - RD / 2)],
    );
  }
  rL.push([box(1.1, 0.55, 0.08), tm(WX, FLOOR + 0.42, RZ - 0.12)]);
  for (let k = 0; k < 12; k++) rL.push([box(0.05, 0.6, 0.12), tm(WX - 0.5 + k * 0.09, FLOOR + 0.42, RZ - 0.14)]);
  const ros = new TorusGeometry(0.34, 0.05, 8, 32);
  ros.rotateX(Math.PI / 2);
  rL.push(
    [ros, tm(WX + 0.3, FLOOR + RH - 0.03, RZ - 2.4)],
    [new CircleGeometry(0.24, 24).rotateX(Math.PI / 2), tm(WX + 0.3, FLOOR + RH - 0.01, RZ - 2.4)],
  );
  mesh(merge(rL), whiteM, room).receiveShadow = true;
  // The room is several steps of its own on a slow phone (AC-39): its shell, then the furniture, then the desk.
  yield;
  const curtainG = new PlaneGeometry(0.55, 2.5, 16, 1),
    cp = curtainG.attributes.position!;
  for (let i = 0; i < cp.count; i++) cp.setZ(i, 0.04 * Math.sin(cp.getX(i) * 26));
  curtainG.computeVertexNormals();
  const linen = std({ color: C('#E9E2D4'), roughness: 1, side: DoubleSide });
  mesh(curtainG, linen, room, WX - 0.95, FLOOR + 1.95, RZ - 0.1);
  mesh(curtainG, linen, room, WX + 0.95, FLOOR + 1.95, RZ - 0.1);
  const stove = new Group();
  stove.position.set(WX - RW / 2 + 0.6, FLOOR, RZ - RD + 0.6);
  room.add(stove);
  const tileM = std({ map: tx.tiles, roughness: 0.25 });
  mesh(box(0.95, 0.22, 0.95), tileM, stove, 0, 0.11, 0);
  mesh(new CylinderGeometry(0.42, 0.45, 2.25, 32), tileM, stove, 0, 1.35, 0);
  mesh(new CylinderGeometry(0.52, 0.44, 0.22, 32), tileM, stove, 0, 2.58, 0);
  mesh(new CylinderGeometry(0.3, 0.5, 0.25, 32), tileM, stove, 0, 2.8, 0);
  mesh(
    box(0.34, 0.3, 0.06),
    std({ color: C('#B08A3E'), roughness: 0.3, metalness: 0.9 }),
    stove,
    0.18,
    0.7,
    0.32,
  ).rotation.y = Math.PI / 4;
  const sh: MergeItem[] = [],
    bookC = ['#B5473A', '#2F5D7A', '#E0B84F', '#3F6B4A', '#8C6AA8', '#D9D2C3', '#1F2A36', '#C97B4A'].map(C),
    oak = C('#9A7352');
  const SHX = WX - RW / 2 + 0.2;
  sh.push(
    [box(0.36, 2.3, 0.03), tm(SHX, FLOOR + 1.15, RZ - 1.5)],
    [box(0.36, 2.3, 0.03), tm(SHX, FLOOR + 1.15, RZ - 3.3)],
  );
  for (let k = 0; k < 6; k++) {
    const y = FLOOR + 0.1 + k * 0.44;
    sh.push([box(0.36, 0.03, 1.8), tm(SHX, y, RZ - 2.4), oak]);
    if (k === 5) continue;
    let z = RZ - 1.55;
    while (z > RZ - 3.2) {
      const w = 0.03 + rnd() * 0.04,
        h = 0.24 + rnd() * 0.14;
      sh.push([box(0.26, h, w), tm(SHX + 0.02, y + 0.015 + h / 2, z - w / 2), pick(bookC)]);
      z -= w + 0.004;
      if (rnd() < 0.08) z -= 0.2;
    }
  }
  mesh(merge(sh), std({ vertexColors: true, roughness: 0.8 }), room).receiveShadow = true;
  const notes: MergeItem[] = [],
    NOTE = ['#FFD966', '#FFB27A', '#FF8F87', '#F7A6C8', '#B9A9F7', '#93C8F5', '#8FE0C2'].map(C);
  for (let c = 0; c < 5; c++)
    for (let r = 0; r < 5; r++)
      if (rnd() < 0.82)
        notes.push([
          box(0.075, 0.075, 0.004),
          tm(WX - 0.55 + c * 0.13 + (rnd() - 0.5) * 0.02, FLOOR + 1.25 + r * 0.12, RZ - RD + 0.004),
          pick(NOTE),
        ]);
  mesh(merge(notes), std({ vertexColors: true, roughness: 0.9 }), room);
  plane(1.3, 0.82, std({ map: tx.board, roughness: 0.25 }), WX + 1.05, FLOOR + 1.6, RZ - RD + 0.01);
  plane(0.55, 0.77, std({ map: tx.poster, roughness: 0.6 }), WX + 2.58, FLOOR + 1.7, RZ - 2.6, 0, -Math.PI / 2);
  const rug = plane(
    2.2,
    1.6,
    std({ color: C('#33435A'), roughness: 1 }),
    WX - 0.1,
    FLOOR + 0.004,
    RZ - 1.6,
    -Math.PI / 2,
  );
  rug.rotation.z = 0.2;
  const plant = new Group();
  plant.position.set(WX + 2.05, FLOOR, RZ - RD + 0.55);
  room.add(plant);
  mesh(new CylinderGeometry(0.2, 0.15, 0.4, 16), std({ color: C('#B8653F'), roughness: 0.9 }), plant, 0, 0.2, 0);
  const leafM = std({ color: C('#3C6B3F'), roughness: 0.7 });
  for (let k = 0; k < 14; k++) {
    const a = k * 2.4,
      l = mesh(new SphereGeometry(0.13, 10, 6), leafM, plant, Math.cos(a) * 0.22, 0.6 + k * 0.08, Math.sin(a) * 0.22);
    l.scale.set(1, 0.25, 1.8);
    l.rotation.set(0.4, a, 0.3);
  }
  const advent = new Group();
  room.add(advent);
  const starM = std({
    color: C('#F7EBD3'),
    emissive: C('#FFC77A'),
    emissiveIntensity: 1,
    roughness: 0.8,
    side: DoubleSide,
  });
  {
    const s = new Shape();
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8 + Math.PI / 2,
        r = k % 2 ? 0.08 : 0.2;
      if (k) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    mesh(new ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }), starM, advent, WX, FLOOR + 2.35, HZ - 0.78);
    mesh(
      new CylinderGeometry(0.003, 0.003, 0.35, 4),
      std({ color: C('#222222') }),
      advent,
      WX,
      FLOOR + 2.7,
      HZ - 0.765,
    );
    mesh(
      box(0.5, 0.04, 0.08),
      std({ color: C('#6B4A2E'), roughness: 0.7 }),
      advent,
      WX - 0.35,
      FLOOR + 0.87,
      HZ - 0.62 + 0.07,
    );
    const cand: number[] = [];
    for (let c = 0; c < 7; c++)
      cand.push(WX - 0.35 + (c - 3) * 0.065, FLOOR + 0.95 + (3 - Math.abs(c - 3)) * 0.025, HZ - 0.55);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(cand, 3));
    advent.add(
      new Points(
        g,
        new PointsMaterial({
          size: 0.05,
          map: tx.dot,
          color: C('#FFD08A'),
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
        }),
      ),
    );
  }

  yield;
  // The desk, screens, lamp and the stand-in figure.
  const D = new Group();
  D.position.set(WX - 0.35, FLOOR, HZ - 1.9);
  D.rotation.y = 0.75;
  room.add(D);
  const wood = std({ color: C('#B08A62'), roughness: 0.55 }),
    blackM = std({ color: C('#1C1F24'), roughness: 0.5, metalness: 0.3 });
  mesh(box(1.3, 0.04, 0.7), wood, D, 0, 0.74, 0.62);
  for (const q of [
    [-0.6, 0.32],
    [0.6, 0.32],
    [-0.6, 0.92],
    [0.6, 0.92],
  ] as const)
    mesh(box(0.04, 0.72, 0.04), wood, D, q[0], 0.36, q[1]);
  mesh(box(0.22, 0.015, 0.16), blackM, D, 0, 0.765, 0.86);
  mesh(box(0.05, 0.3, 0.04), blackM, D, 0, 0.9, 0.88);
  mesh(box(0.64, 0.38, 0.03), blackM, D, 0, 1.04, 0.82);
  mesh(
    new PlaneGeometry(0.6, 0.34),
    new MeshBasicMaterial({ map: tx.screen, toneMapped: false }),
    D,
    0,
    1.04,
    0.804,
  ).rotation.y = Math.PI;
  mesh(box(0.44, 0.02, 0.14), std({ color: C('#2A2E35'), roughness: 0.6 }), D, 0, 0.77, 0.47);
  const lap = new Group();
  lap.position.set(-0.45, 0.76, 0.55);
  lap.rotation.y = -0.38;
  D.add(lap);
  const alu = std({ color: C('#B9BDC3'), roughness: 0.35, metalness: 0.8 });
  mesh(box(0.32, 0.014, 0.22), alu, lap, 0, 0.007, 0);
  const lid = new Group();
  lid.position.set(0, 0.014, -0.11);
  lid.rotation.x = -0.28;
  lap.add(lid);
  mesh(box(0.32, 0.21, 0.008), alu, lid, 0, 0.105, -0.004);
  mesh(
    new PlaneGeometry(0.3, 0.19),
    new MeshBasicMaterial({ map: tx.screen, toneMapped: false }),
    lid,
    0,
    0.105,
    0.001,
  );
  const cursor = mesh(
    new PlaneGeometry(0.004, 0.012),
    new MeshBasicMaterial({ color: C('#5FE3B5'), toneMapped: false }),
    lid,
    -0.06,
    0.15,
    0.002,
  );
  cursor.name = 'figure-cursor';
  mesh(new CylinderGeometry(0.04, 0.036, 0.1, 18), std({ color: C('#5FE3B5'), roughness: 0.4 }), D, 0.36, 0.81, 0.42);
  mesh(box(0.2, 0.012, 0.28), std({ color: C('#C44D3A'), roughness: 0.8 }), D, -0.25, 0.766, 0.78).rotation.y = 0.3;
  const lampG = new Group();
  lampG.position.set(0.5, 0.76, 0.85);
  D.add(lampG);
  mesh(new CylinderGeometry(0.07, 0.08, 0.02, 20), blackM, lampG, 0, 0.01, 0);
  mesh(new CylinderGeometry(0.01, 0.01, 0.42, 8), blackM, lampG, 0, 0.22, 0).rotation.z = 0.25;
  const shade = mesh(
    new ConeGeometry(0.08, 0.12, 20, 1, true),
    std({ color: C('#E8E1D3'), emissive: C('#FFD7A0'), emissiveIntensity: 0, roughness: 0.6, side: DoubleSide }),
    lampG,
    -0.1,
    0.42,
    0,
  );
  shade.rotation.z = 0.5;
  const deskLamp = new PointLight(C('#FFC58A'), 0, 0, 2);
  deskLamp.position.set(-0.1, 0.38, 0);
  lampG.add(deskLamp);
  const monLight = new PointLight(C('#A8D0FF'), 0, 0, 2);
  monLight.position.set(0, 1.04, 0.66);
  D.add(monLight);
  const pend = new Group();
  pend.position.set(WX + 0.3, FLOOR + RH, RZ - 2.4);
  room.add(pend);
  mesh(new CylinderGeometry(0.006, 0.006, 0.7, 6), blackM, pend, 0, -0.35, 0);
  const globe = mesh(
    new SphereGeometry(0.16, 24, 16),
    std({ color: C('#F6F1E6'), emissive: C('#FFE2B8'), emissiveIntensity: 0, roughness: 0.3 }),
    pend,
    0,
    -0.85,
    0,
  );
  const pendLight = new PointLight(C('#FFD7A8'), 0, 0, 2);
  pendLight.position.set(0, -0.95, 0);
  pend.add(pendLight);
  const chair = new Group();
  D.add(chair);
  mesh(box(0.5, 0.07, 0.48), blackM, chair, 0, 0.47, -0.02);
  mesh(box(0.46, 0.6, 0.06), blackM, chair, 0, 0.86, -0.27).rotation.x = -0.12;
  mesh(new CylinderGeometry(0.03, 0.03, 0.36, 8), blackM, chair, 0, 0.27, 0);
  for (let k = 0; k < 5; k++) {
    const a = k * 1.2566,
      l = mesh(box(0.34, 0.03, 0.04), blackM, chair, Math.cos(a) * 0.17, 0.06, Math.sin(a) * 0.17);
    l.rotation.y = -a;
  }
  const skin = std({ color: C(FIGURE_COLOURS.skin), roughness: 0.6 }),
    sweater = std({ color: C('#2E4A36'), roughness: 0.85 }),
    pants = std({ color: C('#2B2F3A'), roughness: 0.9 }),
    hairM = std({ color: C(FIGURE_COLOURS.hair), roughness: 0.8 });
  const UP = V3(0, 1, 0);
  // The figure is a step of its own.
  yield;
  const limb = (a: Vector3, b: Vector3, r0: number, r1: number, m: Material) => {
    const v = new Vector3().subVectors(b, a),
      len = v.length(),
      ob = mesh(new CylinderGeometry(r1, r0, len, 14), m, D);
    ob.position.copy(a).addScaledVector(v, 0.5);
    ob.quaternion.setFromUnitVectors(UP, v.normalize());
    mesh(new SphereGeometry(r0, 14, 10), m, D, a.x, a.y, a.z);
    mesh(new SphereGeometry(r1, 14, 10), m, D, b.x, b.y, b.z);
    return ob;
  };
  mesh(new SphereGeometry(0.17, 18, 12), pants, D, 0, 0.55, -0.02).scale.set(1.1, 0.7, 1);
  for (const s of [-1, 1]) {
    limb(V3(s * 0.1, 0.55, 0), V3(s * 0.11, 0.56, 0.42), 0.075, 0.065, pants);
    limb(V3(s * 0.11, 0.56, 0.42), V3(s * 0.11, 0.1, 0.46), 0.06, 0.05, pants);
    mesh(box(0.1, 0.08, 0.24), blackM, D, s * 0.11, 0.04, 0.52);
  }
  // The torso in the sweater, leaning forward a little: flatter front to back than side to side, as a body is, with the
  // shoulders below the chin so the neck shows.
  const torso = new Group();
  torso.position.set(0, 0.58, -0.02);
  torso.rotation.x = 0.19;
  torso.scale.z = 0.76;
  D.add(torso);
  mesh(new CylinderGeometry(0.17, 0.15, 0.38, 14), sweater, torso, 0, 0.19, 0);
  mesh(new SphereGeometry(0.15, 14, 10), sweater, torso);
  mesh(new SphereGeometry(0.17, 14, 10), sweater, torso, 0, 0.38, 0).scale.y = 0.45;
  mesh(new SphereGeometry(0.2, 20, 12), sweater, D, 0, 1.02, 0.04).scale.set(1.15, 0.5, 0.65);
  limb(V3(0, 0.98, 0.05), V3(0, 1.17, 0.08), 0.052, 0.048, skin);
  // The sweater's collar, around the bottom of the neck.
  mesh(new TorusGeometry(0.06, 0.024, 8, 20), sweater, D, 0, 1.105, 0.07).rotation.x = Math.PI / 2 + 0.16;
  const head = new Group();
  head.name = 'figure-head';
  head.position.set(0, 1.27, 0.08);
  head.rotation.x = 0.12;
  D.add(head);
  // The stand-in head, until the owner's head model takes its place (setHead).
  const standIn: Object3D[] = [];
  const headM = mesh(new SphereGeometry(0.112, 40, 28), std({ map: tx.face, roughness: 0.55 }), head);
  headM.scale.set(0.92, 1.1, 1);
  const capM = mesh(new SphereGeometry(0.118, 32, 16, 0, Math.PI * 2, 0, 1.3), hairM, head);
  capM.scale.set(0.95, 1.12, 1.04);
  capM.rotation.x = -0.35;
  standIn.push(headM, capM);
  for (const s of [-1, 1]) {
    const ear = mesh(new SphereGeometry(0.025, 10, 8), skin, head, s * 0.103, 0, -0.005);
    ear.scale.set(0.45, 1, 0.75);
    standIn.push(ear);
  }
  const arms = [-1, 1].map((s) => {
    const el = V3(s * 0.25, 0.8, 0.22);
    limb(V3(s * 0.21, 1.0, 0.04), el, 0.065, 0.055, sweater);
    const fa = mesh(new CylinderGeometry(0.042, 0.05, 1, 12), sweater, D),
      hand = mesh(new SphereGeometry(0.045, 12, 10), skin, D);
    hand.scale.set(1, 0.6, 1.3);
    hand.name = 'figure-hand';
    return { s, el, fa, hand, hp: V3(s * 0.12, 0.8, 0.48) };
  });
  const steamPts = new Points(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(72), 3)),
    new PointsMaterial({
      size: 0.03,
      map: tx.dot,
      color: C('#FFFFFF'),
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    }),
  );
  steamPts.frustumCulled = false;
  D.add(steamPts);
  const stPh = Array.from({ length: 24 }, () => rnd());
  // Point lights live on the scene itself (never hidden through a parent); their place in the house
  // frame is kept to move them with the house.
  site.updateMatrixWorld(true);
  const lamps = [deskLamp, monLight, pendLight].map((l) => {
    scene.attach(l);
    return { l, loc: l.position.clone() };
  });
  const siteFrame = { x: 0, z: 0, c: 1, s: 0, th: 0 };
  const placeSite = (x: number, z: number, th: number) => {
    site.position.set(x, 0, z);
    site.rotation.y = th;
    site.updateMatrixWorld(true);
    siteFrame.x = x;
    siteFrame.z = z;
    siteFrame.th = th;
    siteFrame.c = Math.cos(th);
    siteFrame.s = Math.sin(th);
    for (const q of lamps) q.l.position.copy(q.loc).applyMatrix4(site.matrixWorld);
  };
  const toLocal = (x: number, z: number, out: [number, number]) => {
    const dx = x - siteFrame.x,
      dz = z - siteFrame.z;
    out[0] = dx * siteFrame.c - dz * siteFrame.s;
    out[1] = dx * siteFrame.s + dz * siteFrame.c;
    return out;
  };
  yield;

  // ---------- weather around the camera ----------
  const NPRT = 1600,
    pN = new Float32Array(NPRT * 3),
    pV = new Float32Array(NPRT);
  for (let i = 0; i < NPRT; i++) {
    pN[i * 3] = rnd() * 2 - 1;
    pN[i * 3 + 1] = rnd() * 2 - 1;
    pN[i * 3 + 2] = rnd() * 2 - 1;
    pV[i] = rnd();
  }
  const flakes = ptsOf(
    new Float32Array(NPRT * 3),
    new PointsMaterial({
      size: 0.1,
      map: tx.dot,
      color: C('#F4F8FF'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  const rainG = new BufferGeometry();
  rainG.setAttribute('position', new BufferAttribute(new Float32Array(NPRT * 6), 3));
  const rain = new LineSegments(
    rainG,
    new LineBasicMaterial({ color: C('#B7C7D8'), transparent: true, opacity: 0.32, depthWrite: false }),
  );
  rain.frustumCulled = false;
  scene.add(rain);
  const NLEAF = 220,
    leafCols = new Float32Array(NLEAF * 3);
  const leaves = ptsOf(
    new Float32Array(NLEAF * 3),
    new PointsMaterial({ size: 0.25, map: tx.dot, vertexColors: true, transparent: true, depthWrite: false }),
    leafCols,
  );

  // ---------- the city, as it arrives from the background thread ----------
  const W: World = {
    ready: false,
    trees: new Float64Array(0),
    movers: [],
    peds: [],
    buildings: null,
    house: V3(0, 0, 0),
    cen: V3(0, 4, 0),
  };
  const cityMats: MeshStandardMaterial[] = [];
  const roofs: { geo: BufferGeometry; base: Float32Array; snow: Float32Array }[] = [];
  let crownIM: InstancedMesh | null = null,
    branchIM: InstancedMesh | null = null;
  let xmas: Group | null = null,
    cafe: Group | null = null,
    jib: Group | null = null;
  let bodyIM: InstancedMesh | null = null,
    cabIM: InstancedMesh | null = null,
    busIM: InstancedMesh | null = null,
    busWin: InstancedMesh | null = null,
    pedIM: InstancedMesh | null = null;
  let headPts: Points<BufferGeometry, PointsMaterial> | null = null,
    tailPts: Points<BufferGeometry, PointsMaterial> | null = null;
  const glows: Partial<Record<Lights | 'crane', Points<BufferGeometry, PointsMaterial>>> = {};
  const cityMat = {
    upper: std({
      map: tx.upper,
      emissiveMap: tx.upperLit,
      emissive: C('#ffffff'),
      emissiveIntensity: 0,
      vertexColors: true,
      roughness: 0.86,
    }),
    ground: std({
      map: tx.ground,
      emissiveMap: tx.groundLit,
      emissive: C('#ffffff'),
      emissiveIntensity: 0,
      vertexColors: true,
      roughness: 0.86,
    }),
    modern: std({
      map: tx.modern,
      emissiveMap: tx.modernLit,
      emissive: C('#ffffff'),
      emissiveIntensity: 0,
      vertexColors: true,
      roughness: 0.7,
    }),
    church: std({ map: tx.stuccoWide, vertexColors: true, roughness: 0.9 }),
    roof: std({ vertexColors: true, roughness: 0.55, metalness: 0.25 }),
    extras: std({ vertexColors: true, roughness: 0.8, side: DoubleSide }),
    domes: std({ vertexColors: true, roughness: 0.6, metalness: 0.2 }),
    umbrellas: std({ vertexColors: true, roughness: 0.8 }),
    poles: std({ color: C('#333333') }),
    water: waterMat,
    grass: grassMat,
    sand: sandMat,
    pave: paveMat,
    road: roadMat,
    path: pathMat,
  };
  cityMats.push(cityMat.upper, cityMat.ground, cityMat.modern);
  const lightsMat: Record<Lights, () => PointsMaterial> = {
    treeLights: () =>
      new PointsMaterial({
        size: 0.9,
        map: tx.dot,
        color: C('#FFD28A'),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    streetGlow: () =>
      new PointsMaterial({
        size: 3.4,
        map: tx.dot,
        color: C('#FFC98A'),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    parkGlow: () =>
      new PointsMaterial({
        size: 2.2,
        map: tx.dot,
        color: C('#FFD7A0'),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    advStars: () =>
      new PointsMaterial({
        size: 1.2,
        map: tx.star,
        color: C('#FFFFFF'),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    advCandles: () =>
      new PointsMaterial({
        size: 0.3,
        map: tx.dot,
        color: C('#FFD08A'),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
  };
  const colorsInto = (im: InstancedMesh, cols: Float32Array, from = 0) => {
    const c = new Color();
    for (let i = 0; i * 3 < cols.length; i++)
      im.setColorAt(from + i, c.setRGB(cols[i * 3]!, cols[i * 3 + 1]!, cols[i * 3 + 2]!));
  };

  const add = (part: FromWorker): void => {
    switch (part.type) {
      case 'site':
        placeSite(part.x, part.z, part.th);
        W.house.set(part.x, 0, part.z);
        W.cen.set(...part.cen);
        break;
      case 'mesh': {
        const ob = mesh(geometryOf(part.data), cityMat[part.kind]);
        ob.frustumCulled = false;
        if (part.kind === 'umbrellas' || part.kind === 'poles') {
          // Café tables: shown in summer only.
          if (!cafe) {
            cafe = new Group();
            scene.add(cafe);
          }
          cafe.add(ob);
          ob.castShadow = part.kind === 'umbrellas';
          ob.frustumCulled = true;
        } else if (GROUND_LAYERS.includes(part.kind)) {
          ob.receiveShadow = true;
        } else {
          ob.castShadow = ob.receiveShadow = true;
        }
        if (part.kind === 'roof' && part.data.color && part.data.snow)
          roofs.push({ geo: ob.geometry, base: part.data.color.slice(), snow: part.data.snow });
        break;
      }
      case 'buildings':
        W.buildings = buildingIndex(part.rings, part.starts, part.props);
        break;
      case 'trees': {
        const trees = part.trees,
          n = trees.length / TREE_STRIDE,
          NTR = Math.max(1, n);
        W.trees = trees;
        const trunkIM = new InstancedMesh(
          new CylinderGeometry(0.25, 0.4, 5, 7).translate(0, 2.5, 0),
          std({ color: C('#4A3A2E'), roughness: 1 }),
          NTR,
        );
        crownIM = new InstancedMesh(
          new IcosahedronGeometry(1, 1),
          std({ color: C('#ffffff'), roughness: 0.95, flatShading: true }),
          NTR,
        );
        const brL: MergeItem[] = [];
        for (let k = 0; k < 6; k++) {
          const a = k * 1.05,
            tilt = 0.6 + (k % 2) * 0.25,
            br = new CylinderGeometry(0.06, 0.16, 5, 5);
          br.translate(0, 2.5, 0);
          br.rotateZ(tilt);
          br.rotateY(a);
          br.translate(0, 4.6, 0);
          brL.push([br, null]);
        }
        brL.push([new CylinderGeometry(0.12, 0.25, 4, 6).translate(0, 7, 0), null]);
        branchIM = new InstancedMesh(merge(brL), std({ color: C('#3B332C'), roughness: 1 }), NTR);
        const white = C('#ffffff');
        for (let i = 0; i < n; i++) {
          const x = trees[i * TREE_STRIDE]!,
            z = trees[i * TREE_STRIDE + 1]!,
            s = trees[i * TREE_STRIDE + 2]!,
            r = trees[i * TREE_STRIDE + 4]!;
          trunkIM.setMatrixAt(i, tm(x, 0.08, z, s, s, s));
          crownIM.setMatrixAt(i, tm(x, 0.08 + 7 * s, z, 4 * s, 3.6 * s, 4 * s, r * 6));
          branchIM.setMatrixAt(i, tm(x, 0.08, z, s, s, s, r * 6));
          crownIM.setColorAt(i, white);
        }
        trunkIM.count = crownIM.count = branchIM.count = n;
        for (const ob of [trunkIM, crownIM, branchIM]) {
          // The trees never move, so the bounding sphere three.js would work out on the first frame that draws them is
          // the same now, in a frame that draws nothing (AC-39).
          ob.computeBoundingSphere();
          ob.castShadow = ob.receiveShadow = true;
          ob.frustumCulled = false;
          scene.add(ob);
        }
        break;
      }
      case 'points': {
        glows[part.kind] = ptsOf(part.positions, lightsMat[part.kind]());
        // These lights never move: their bounding sphere is worked out now, in a frame that draws nothing, rather than
        // by three.js on the first frame that draws them (AC-39).
        glows[part.kind]!.geometry.computeBoundingSphere();
        break;
      }
      case 'landmarks': {
        xmas = new Group();
        scene.add(xmas);
        const op = part.xmasTree;
        if (op) {
          mesh(new ConeGeometry(3.6, 7, 10), std({ color: C('#1F3D2B'), roughness: 0.9 }), xmas, op[0], 4, op[1]);
          mesh(new ConeGeometry(2.6, 6, 10), std({ color: C('#23452F'), roughness: 0.9 }), xmas, op[0], 8.2, op[1]);
          mesh(
            new CylinderGeometry(0.3, 0.4, 1, 8),
            std({ color: C('#4A3A2E'), roughness: 1 }),
            xmas,
            op[0],
            0.5,
            op[1],
          );
        }
        const cp3 = part.crane;
        if (cp3) {
          const crane = new Group();
          crane.position.set(cp3[0], 0, cp3[1]);
          scene.add(crane);
          const yellow = std({ color: C('#E8B923'), roughness: 0.6, metalness: 0.3 });
          mesh(box(2, 52, 2), yellow, crane, 0, 26, 0);
          jib = new Group();
          jib.position.y = 52;
          crane.add(jib);
          mesh(box(46, 1.4, 1.4), yellow, jib, 17, 0.7, 0);
          mesh(box(14, 1.2, 2), yellow, jib, -9, 0.6, 0);
          mesh(box(4, 3, 3), std({ color: C('#7C7F84'), roughness: 0.8 }), jib, -14, -0.8, 0);
          mesh(box(2.4, 2.2, 2.4), std({ color: C('#E9E6DE'), roughness: 0.6 }), jib, 1.8, -1.2, 0);
          mesh(box(0.06, 22, 0.06), std({ color: C('#222222') }), jib, 28, -11, 0);
          crane.traverse((ob) => {
            if (ob instanceof Mesh) ob.castShadow = ob.receiveShadow = true;
          });
          glows.crane = ptsOf(
            [cp3[0], 53.6, cp3[1]],
            new PointsMaterial({
              size: 2,
              map: tx.dot,
              color: C('#FF3B2F'),
              transparent: true,
              depthWrite: false,
              blending: AdditiveBlending,
            }),
          );
        }
        break;
      }
      case 'traffic': {
        const { cars: NCAR, buses: NBUS, parkedMax: NPARK } = part;
        const carBody = new BoxGeometry(4.4, 0.8, 1.8).translate(0, 0.6, 0),
          carCab = new BoxGeometry(2.4, 0.62, 1.6).translate(-0.2, 1.3, 0);
        bodyIM = new InstancedMesh(
          carBody,
          std({ color: C('#ffffff'), roughness: 0.35, metalness: 0.5 }),
          Math.max(1, NCAR + NPARK),
        );
        cabIM = new InstancedMesh(
          carCab,
          std({ color: C('#1A2028'), roughness: 0.1, metalness: 0.4 }),
          Math.max(1, NCAR + NPARK),
        );
        busIM = new InstancedMesh(
          new BoxGeometry(12, 2.9, 2.5).translate(0, 1.75, 0),
          std({ color: C('#ffffff'), roughness: 0.5 }),
          Math.max(1, NBUS),
        );
        busWin = new InstancedMesh(
          new BoxGeometry(11.6, 0.9, 2.52).translate(0, 2.2, 0),
          std({ color: C('#1A2028'), roughness: 0.1 }),
          Math.max(1, NBUS),
        );
        const m = part.movers;
        W.movers = [];
        for (let i = 0; i < m.length; i += MOVER_STRIDE)
          W.movers.push({
            lane: part.lanes[m[i]!]!,
            p: m[i + 1]!,
            dir: m[i + 2]!,
            v: m[i + 3]!,
            big: m[i + 4] === 1,
            k: m[i + 5]!,
          });
        colorsInto(bodyIM, part.carColors);
        colorsInto(busIM, part.busColors);
        const Mx = new Matrix4();
        const parkedN = part.parked.length / 16;
        for (let i = 0; i < parkedN; i++) {
          Mx.fromArray(part.parked, i * 16);
          bodyIM.setMatrixAt(NCAR + i, Mx);
          cabIM.setMatrixAt(NCAR + i, Mx);
        }
        bodyIM.count = cabIM.count = NCAR + parkedN;
        busIM.count = busWin.count = NBUS;
        for (const ob of [bodyIM, cabIM, busIM, busWin]) {
          ob.castShadow = true;
          ob.frustumCulled = false;
          scene.add(ob);
        }
        headPts = ptsOf(
          new Float32Array(Math.max(1, NCAR + NBUS) * 6),
          new PointsMaterial({
            size: 1.3,
            map: tx.dot,
            color: C('#FFF1D6'),
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
          }),
        );
        tailPts = ptsOf(
          new Float32Array(Math.max(1, NCAR + NBUS) * 6),
          new PointsMaterial({
            size: 0.9,
            map: tx.dot,
            color: C('#FF2A1A'),
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
          }),
        );
        // Hidden until the whole city is there and the cars have their places: three.js works out the lights' bounding
        // sphere, which orders them among the see-through things, on the first frame that draws them, and never again.
        headPts.visible = tailPts.visible = false;
        const pd = part.peds,
          NPED = pd.length / PED_STRIDE;
        W.peds = [];
        for (let i = 0; i < pd.length; i += PED_STRIDE)
          W.peds.push({ lane: part.lanes[pd[i]!]!, p: pd[i + 1]!, dir: pd[i + 2]!, v: pd[i + 3]!, off: pd[i + 4]! });
        pedIM = new InstancedMesh(
          new CylinderGeometry(0.2, 0.24, 1.7, 6).translate(0, 0.95, 0),
          std({ color: C('#ffffff'), roughness: 0.9 }),
          Math.max(1, NPED),
        );
        colorsInto(pedIM, part.pedColors);
        pedIM.count = NPED;
        pedIM.castShadow = true;
        pedIM.frustumCulled = false;
        scene.add(pedIM);
        break;
      }
      case 'done':
        // The background thread drew the city's random numbers; carry on from where it stopped.
        rng.state = part.seed;
        W.ready = true;
        if (headPts && tailPts) headPts.visible = tailPts.visible = true;
        applySeason();
        apply(nN);
        break;
      case 'error':
        throw new Error(part.message);
    }
  };

  // ---------- seasons (by the visitor's date) and day / night ----------
  const SUNAZ = 0.44;
  const sunDir = (el: number) =>
    V3(-Math.sin(SUNAZ) * Math.cos(el), Math.sin(el), Math.cos(SUNAZ) * Math.cos(el)).normalize();
  let season: Season = SEASONS.includes(o.season) ? o.season : 'winter',
    isAdvent = !!o.advent,
    S = SEA[season];
  const tC = new Color();
  const LEAVES = ['#D8892B', '#C2512A', '#E3B23C', '#9A5A2A'];
  const applySeason = () => {
    S = SEA[season];
    skyU.uSun.value.copy(sunDir(S.el));
    skyU.uDZen.value.fromArray(S.dz);
    skyU.uDHor.value.fromArray(S.dh);
    skyU.uNZen.value.fromArray(S.nz);
    skyU.uNHor.value.fromArray(S.nh);
    skyU.uCloud.value = S.cloud;
    skyU.uStars.value = S.stars;
    grassMat.color.set(S.ground);
    walkMat.color.set(S.walk);
    roadMat.color.set(S.road);
    roadMat.roughness = S.roadR;
    pathMat.color.set(S.path);
    paveMat.color.set(S.pave);
    waterMat.color.set(S.water);
    waterMat.roughness = S.waterR;
    sandMat.color.set(season === 'winter' ? '#DDE3E9' : '#C8B48C');
    const snowy = season === 'winter';
    for (const r of roofs) {
      const col = r.geo.attributes.color as BufferAttribute;
      (col.array as Float32Array).set(snowy ? r.snow : r.base);
      col.needsUpdate = true;
    }
    if (crownIM && branchIM) {
      crownIM.visible = !!S.crown;
      branchIM.visible = !S.crown || season === 'autumn';
      const crown = S.crown;
      if (crown)
        for (let i = 0; i * TREE_STRIDE < W.trees.length; i++) {
          const r = W.trees[i * TREE_STRIDE + 4]!;
          crownIM.setColorAt(
            i,
            tC.set(
              season === 'spring' && r < 0.18
                ? '#F2B7C9'
                : crown[Math.floor(r * 97) % (season === 'spring' ? 3 : crown.length)]!,
            ),
          );
        }
      if (crownIM.instanceColor) crownIM.instanceColor.needsUpdate = true;
    }
    if (cafe) cafe.visible = season === 'summer';
    if (xmas) xmas.visible = isAdvent;
    const lc = leaves.geometry.attributes.color!.array as Float32Array;
    for (let i = 0; i < NLEAF; i++) {
      // Every season draws a leaf colour, so the city's random numbers don't depend on the season.
      const autumnLeaf = pick(LEAVES);
      tC.set(season === 'spring' ? '#F6C6D4' : autumnLeaf);
      lc[i * 3] = tC.r;
      lc[i * 3 + 1] = tC.g;
      lc[i * 3 + 2] = tC.b;
    }
    leaves.geometry.attributes.color!.needsUpdate = true;
  };
  applySeason();
  const DAYHS = C('#BFD4EA'),
    NIGHTHS = C('#22304F'),
    NIGHTHG = C('#2A211A');
  // nT: where day and night are heading (0 day, 1 night); nN: where they are. A change runs from fadeFrom, starting at
  // the first update after it was asked for (fadeAt < 0 until then).
  let nT = o.light ? 0 : 1,
    nN = nT,
    sNow = 0,
    fadeFrom = nN,
    fadeTo = nT,
    fadeAt = -1;
  const bakeEnv = (n: number) => {
    skyU.uNight.value = n;
    const r = o.environment.fromScene(envScene, 0.03, 0.1, 100);
    scene.environment = r.texture;
    if (envRT) envRT.dispose();
    envRT = r;
    envN = n;
    envSeason = season;
  };
  const apply = (n: number) => {
    skyU.uNight.value = n;
    renderer.toneMappingExposure = S.exp[0] + (S.exp[1] - S.exp[0]) * n;
    fog.color.set(S.fogD).lerp(tC.set(S.fogN), n);
    fog.density = S.fog[0] + (S.fog[1] - S.fog[0]) * n;
    sun.position.copy(skyU.uSun.value);
    sun.intensity = (1 - n) * S.sunI;
    moon.intensity = n * (season === 'summer' ? 0.7 : 0.45);
    hemi.color.copy(DAYHS).lerp(NIGHTHS, n);
    hemi.groundColor.set(S.hemiG).lerp(NIGHTHG, n * 0.7);
    hemi.intensity = 0.35 + (season === 'summer' ? 0.6 : 0.35) * n;
    for (const m of cityMats) m.emissiveIntensity = n * S.winLit;
    glassLit.emissiveIntensity = n * 1.5 * S.winLit;
    shopGlass.emissiveIntensity = n * 1.1;
    if (W.ready) {
      const g = glows;
      if (g.streetGlow) g.streetGlow.material.opacity = n * (season === 'summer' ? 0.6 : 1);
      if (g.parkGlow) g.parkGlow.material.opacity = n * (season === 'summer' ? 0.5 : 0.9);
      if (headPts) headPts.material.opacity = 0.25 + 0.75 * n;
      if (tailPts) tailPts.material.opacity = 0.3 + 0.7 * n;
      if (g.crane) g.crane.material.opacity = n;
      for (const k of ['treeLights', 'advStars', 'advCandles'] as const) if (g[k]) g[k].visible = isAdvent;
      if (g.treeLights) g.treeLights.material.opacity = 0.25 + 0.75 * n;
      if (g.advStars) g.advStars.material.opacity = 0.35 + 0.65 * n;
      if (g.advCandles) g.advCandles.material.opacity = 0.3 + 0.7 * n;
    }
    advent.visible = isAdvent;
    starM.emissiveIntensity = 0.3 + 1.7 * n;
    const inside = sm(0.42, 0.62, sNow);
    deskLamp.intensity = (0.25 + 0.65 * n) * inside;
    pendLight.intensity = 6 * n * inside;
    monLight.intensity = 0.35 * inside;
    shade.material.emissiveIntensity = 0.3 + 1.7 * n;
    globe.material.emissiveIntensity = 0.2 + 2.8 * n;
  };
  apply(nN);
  yield;
  // Baking the sky into the reflected light renders it several times, so it has a step of its own. A bake of an empty
  // scene first, in a step before it, prepares the baker's own shaders and targets, so the real bake has less to do
  // (AC-39). The real bake clears every face, so the result is the same.
  o.environment.fromScene(new Scene(), 0.03, 0.1, 100).dispose();
  yield;
  bakeEnv(nN);
  yield;

  // ---------- the camera: a slow panoramic orbit that tightens, ending just outside one window ----------
  // The distance eases in log space. The camera eases its progress along the path, never its
  // position, and rises over any roof it would pass through, so it never enters a building.
  const HEADL = V3(WX - 0.3, FLOOR + 1.15, HZ - 1.9),
    HEADP = new Vector3();
  const D0 = 420,
    DF = Math.hypot(0.75, 0.3, 2.65),
    AZF = Math.atan2(0.75, 2.65),
    ELF = Math.asin(0.3 / DF),
    EL0 = 0.62;
  const tgt = new Vector3(),
    cpos = new Vector3(),
    Mq = new Matrix4(),
    Qq = new Quaternion(),
    Sq = V3(1, 1, 1),
    Vq = new Vector3(),
    Eq = new Euler();
  const lp: [number, number] = [0, 0];
  let asp = 1.6,
    lift = 0;
  const cenS = V3(0, 4, 0);
  // A lens shift, as filmOffset is sideways: it moves the picture down on the canvas without turning the view, so the
  // point the camera looks at the end lands at WINDOW_AIM_Y. A whole-canvas view, so the shape stays the same.
  const lens = { enabled: true, fullWidth: 1, fullHeight: 1, offsetX: 0, offsetY: 0, width: 1, height: 1 };
  camera.view = lens;
  const place = (im: InstancedMesh, i: number, x: number, y: number, z: number, ry: number) => {
    Qq.setFromEuler(Eq.set(0, ry, 0));
    Mq.compose(Vq.set(x, y, z), Qq, Sq);
    im.setMatrixAt(i, Mq);
  };
  const hide = (x: number, y: number, z: number) => {
    toLocal(x, z, lp);
    return (lp[1] < HZ + 0.05 && lp[1] > HZ - 14 && lp[0] > HX0 && lp[0] < HX0 + HW && y > 0 && y < HH + 4) || y < 0;
  };
  const qq: LanePoint = { x: 0, z: 0, fx: 0, fz: 0 };
  const fore = new Vector3();
  const api: Art = {
    dpr: detail.maxPixelRatio,
    budget: 5e6,
    world: W,
    night: nN,
    rng,
    lastNeed: 0,
    add,
    fit: (w, h) => {
      asp = w / h;
    },
    recolor: (q) => {
      nT = q.light ? 0 : 1;
      const ns = SEASONS.includes(q.season) ? q.season : season,
        na = !!q.advent;
      if (ns !== season || na !== isAdvent) {
        season = ns;
        isAdvent = na;
        applySeason();
        envN = -1;
      }
    },
    setHead: (model) => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(model.positions, 3));
      g.setAttribute('color', new BufferAttribute(model.colours, 4, true));
      g.setIndex(new BufferAttribute(model.indices, 1));
      // The file has no shading directions; they come from the shape.
      g.computeVertexNormals();
      const { scale, centre } = HEAD_PLACE;
      const model3d = mesh(
        g,
        std({ vertexColors: true, roughness: 0.6 }),
        head,
        -centre.x * scale,
        -centre.y * scale,
        -centre.z * scale,
      );
      model3d.scale.setScalar(scale);
      model3d.name = 'figure-head-model';
      for (const part of standIn) part.visible = false;
    },
    dispose: () => {
      o.environment.dispose();
      if (envRT) envRT.dispose();
    },
    camPose: (t, s) => {
      HEADP.copy(HEADL).applyMatrix4(site.matrixWorld);
      const wD = sm(0.06, 1, s),
        d = Math.exp(Math.log(D0) + (Math.log(DF) - Math.log(D0)) * wD);
      const f = Math.pow(Math.min(1, Math.max(0, (d - DF) / (D0 - DF))), 1.4);
      tgt.copy(HEADP).lerp(cenS, f);
      const el = d > 20 ? EL0 : ELF + (EL0 - ELF) * sm(0, 1, (d - DF) / (20 - DF));
      const azF = AZF + siteFrame.th;
      let az = 0.5 + t * 0.016,
        dA = (azF - az) % (Math.PI * 2);
      if (dA > Math.PI) dA -= Math.PI * 2;
      if (dA < -Math.PI) dA += Math.PI * 2;
      az += dA * sm(0.28, 0.5, s);
      return { d, el, az };
    },
    update: (t, s, dt, ptr) => {
      sNow = s;
      if (dt <= 0) {
        // Before the first frame with the whole city: straight to the mode asked for, so that frame is always in it.
        nN = nT;
        fadeAt = -1;
      } else if (nN !== nT) {
        if (fadeAt < 0 || fadeTo !== nT) {
          fadeFrom = nN;
          fadeTo = nT;
          fadeAt = t;
        }
        const k = Math.min(1, Math.max(0, (t - fadeAt) / FADE_S));
        nN = k >= 1 ? nT : fadeFrom + (nT - fadeFrom) * sm(0, 1, k);
        if (k >= 1) fadeAt = -1;
      }
      api.night = nN;
      apply(nN);
      if (Math.abs(nN - envN) > 0.12 || (nN === nT && envN !== nN) || envSeason !== season) bakeEnv(nN);
      skyU.uNight.value = nN;
      skyU.uTime.value = t;
      if (dt > 0) cenS.lerp(W.cen, 1 - Math.exp(-dt * 1.2));
      else cenS.copy(W.cen);
      const cp4 = api.camPose(t, s),
        d = cp4.d,
        el = cp4.el;
      let az = cp4.az;
      if (ptr.has) az += ptr.nx * 0.03;
      cpos.set(
        tgt.x + d * Math.cos(el) * Math.sin(az),
        tgt.y + d * Math.sin(el) + (ptr.has ? ptr.ny * d * 0.01 : 0),
        tgt.z + d * Math.cos(el) * Math.cos(az),
      );
      // Never inside a building: lift the camera smoothly over any roof it would pass through.
      const top = W.buildings ? W.buildings.top(cpos.x, cpos.z) : -1,
        need = top > 0 ? Math.max(0, top - cpos.y) : 0;
      lift = dt > 0 ? lift + (need - lift) * (1 - Math.exp(-dt * 4)) : need;
      if (lift < need) lift = need;
      api.lastNeed = need;
      cpos.y += lift;
      camera.position.copy(cpos);
      camera.lookAt(tgt);
      const base = Math.min(80, Math.max(42, (2 * Math.atan(Math.tan(0.5) / asp) * 180) / Math.PI));
      camera.fov = base - 6 * sm(0.86, 1, s);
      camera.filmOffset = asp > 1.15 ? -(4 + 4 * sm(0.86, 1, s)) : 0;
      lens.offsetY = -(WINDOW_AIM_Y - 0.5) * sm(0.86, 1, s);
      camera.near = Math.min(2, Math.max(0.03, d * 0.02));
      camera.far = 6000;
      camera.updateProjectionMatrix();
      sky.position.copy(cpos);
      const ext = Math.min(300, Math.max(6, d * 0.9));
      sun.target.position.copy(tgt);
      sun.position.copy(tgt).addScaledVector(skyU.uSun.value, 450);
      sun.target.updateMatrixWorld();
      const sc = sun.shadow.camera;
      sc.left = -ext;
      sc.right = ext;
      sc.top = ext;
      sc.bottom = -ext;
      sc.near = 1;
      sc.far = 1000;
      sc.updateProjectionMatrix();
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = ext * 0.0015;
      if (W.ready && bodyIM && cabIM && busIM && busWin && pedIM && headPts && tailPts) {
        if (jib) jib.rotation.y = t * 0.05;
        const hp = headPts.geometry.attributes.position!.array as Float32Array,
          tp = tailPts.geometry.attributes.position!.array as Float32Array;
        W.movers.forEach((m, k) => {
          m.p += m.dir * m.v * dt;
          if (m.p > m.lane.L) m.p -= m.lane.L;
          if (m.p < 0) m.p += m.lane.L;
          laneAt(m.lane, m.p, qq);
          const fx2 = qq.fx * m.dir,
            fz2 = qq.fz * m.dir,
            off = m.lane.w / 4,
            x = qq.x - fz2 * off,
            z = qq.z + fx2 * off,
            ry = Math.atan2(-fz2, fx2);
          if (m.big) {
            place(busIM!, m.k, x, 0, z, ry);
            place(busWin!, m.k, x, 0, z, ry);
          } else {
            place(bodyIM!, m.k, x, 0, z, ry);
            place(cabIM!, m.k, x, 0, z, ry);
          }
          const lx = -fz2,
            lz = fx2,
            half = m.big ? 6 : 2.2,
            w = m.big ? 1.0 : 0.7,
            y = m.big ? 0.9 : 0.7;
          hp.set(
            [x + fx2 * half + lx * w, y, z + fz2 * half + lz * w, x + fx2 * half - lx * w, y, z + fz2 * half - lz * w],
            k * 6,
          );
          tp.set(
            [x - fx2 * half + lx * w, y, z - fz2 * half + lz * w, x - fx2 * half - lx * w, y, z - fz2 * half - lz * w],
            k * 6,
          );
        });
        bodyIM.instanceMatrix.needsUpdate =
          cabIM.instanceMatrix.needsUpdate =
          busIM.instanceMatrix.needsUpdate =
          busWin.instanceMatrix.needsUpdate =
            true;
        headPts.geometry.attributes.position!.needsUpdate = tailPts.geometry.attributes.position!.needsUpdate = true;
        W.peds.forEach((q, k) => {
          q.p += q.dir * q.v * dt;
          if (q.p > q.lane.L) q.p -= q.lane.L;
          if (q.p < 0) q.p += q.lane.L;
          laneAt(q.lane, q.p, qq);
          place(pedIM!, k, qq.x - qq.fz * q.off, 0.12, qq.z + qq.fx * q.off, 0);
        });
        pedIM.instanceMatrix.needsUpdate = true;
      }
      const R = Math.min(40, Math.max(3, d * 0.45));
      flakes.visible = S.prt === 'snow';
      rain.visible = S.prt === 'rain';
      leaves.visible = S.prt === 'rain' || S.prt === 'petals';
      if (flakes.visible) {
        const pa = flakes.geometry.attributes.position!.array as Float32Array;
        flakes.material.size = R * 0.0033;
        for (let i = 0; i < NPRT; i++) {
          let y = pN[i * 3 + 1]! - (dt * (0.6 + pV[i]! * 0.4)) / R;
          if (y < -1) y += 2;
          pN[i * 3 + 1] = y;
          const x = cpos.x + (pN[i * 3]! + Math.sin(t * 0.5 + i) * 0.02) * R,
            yy = cpos.y + y * R,
            z = cpos.z + pN[i * 3 + 2]! * R;
          pa[i * 3] = x;
          pa[i * 3 + 1] = hide(x, yy, z) ? -9999 : yy;
          pa[i * 3 + 2] = z;
        }
        flakes.geometry.attributes.position!.needsUpdate = true;
      }
      if (rain.visible) {
        const ra = rainG.attributes.position!.array as Float32Array,
          L = R * 0.03;
        for (let i = 0; i < NPRT; i++) {
          let y = pN[i * 3 + 1]! - (dt * (8 + pV[i]! * 3)) / R;
          if (y < -1) y += 2;
          pN[i * 3 + 1] = y;
          const x = cpos.x + pN[i * 3]! * R,
            yy = cpos.y + y * R,
            z = cpos.z + pN[i * 3 + 2]! * R,
            hd = hide(x, yy, z);
          ra.set([x, hd ? -9999 : yy, z, x + L * 0.08, hd ? -9999 : yy + L, z], i * 6);
        }
        rainG.attributes.position!.needsUpdate = true;
      }
      if (leaves.visible) {
        const la = leaves.geometry.attributes.position!.array as Float32Array;
        leaves.material.size = R * 0.006;
        for (let i = 0; i < NLEAF; i++) {
          let y = pN[i * 3 + 1]! - (dt * (0.5 + pV[i]! * 0.3)) / R;
          if (y < -1) y += 2;
          pN[i * 3 + 1] = y;
          const x = cpos.x + (pN[i * 3]! + Math.sin(t * 0.9 + i) * 0.06) * R,
            yy = cpos.y + y * R,
            z = cpos.z + (pN[i * 3 + 2]! + Math.cos(t * 0.7 + i) * 0.04) * R;
          la[i * 3] = x;
          la[i * 3 + 1] = hide(x, yy, z) ? -9999 : yy;
          la[i * 3 + 2] = z;
        }
        leaves.geometry.attributes.position!.needsUpdate = true;
      }
      room.visible = s > ROOM_AT;
      if (room.visible) {
        const ww = Vq;
        for (const a of arms) {
          const tap =
            Math.max(0, Math.sin(t * 17 + (a.s > 0 ? 0 : 1.9))) * 0.016 + Math.max(0, Math.sin(t * 2.3 + a.s)) * 0.006;
          ww.set(a.hp.x + Math.sin(t * 5.3 + a.s) * 0.012, a.hp.y + tap, a.hp.z + Math.sin(t * 3.1 + a.s * 2) * 0.01);
          const v = fore.subVectors(ww, a.el),
            len = v.length();
          a.fa.position.copy(a.el).addScaledVector(v, 0.5);
          a.fa.scale.set(1, len, 1);
          a.fa.quaternion.setFromUnitVectors(UP, v.normalize());
          a.hand.position.copy(ww);
        }
        head.rotation.set(0.12 + Math.sin(t * 1.7) * 0.025, Math.sin(t * 0.6) * 0.05, Math.sin(t * 0.9) * 0.02);
        cursor.visible = Math.floor(t * 2) % 2 === 0;
        const spa = steamPts.geometry.attributes.position!.array as Float32Array;
        for (let i = 0; i < 24; i++) {
          const q = (t * 0.25 + stPh[i]!) % 1;
          spa[i * 3] = 0.36 + Math.sin(q * 9 + i) * 0.06 * q;
          spa[i * 3 + 1] = 0.87 + q * 0.22;
          spa[i * 3 + 2] = 0.42 + Math.cos(q * 7 + i) * 0.015;
        }
        steamPts.geometry.attributes.position!.needsUpdate = true;
      }
    },
  };
  return api;
}
