// What passes between the page and the background thread (worker.ts), and the map file's shape.
import type { Detail } from './detail';

// Typed arrays with their own memory, so they can be handed over without copying.
export type F32 = Float32Array<ArrayBuffer>;
export type F64 = Float64Array<ArrayBuffer>;
export type U32 = Uint32Array<ArrayBuffer>;

/** The map file at /map/vasastan.json (see SPEC.md: "Where things go"). Only the fields the scene reads.
 *  Coordinates are metres, x east and z south, as flat [x, z, x, z, ...] lists. */
export interface MapData {
  /** Street widths by street class. */
  sw?: number[];
  /** Buildings: height, base height, flags (1 church, 8 modern, 16 dome, 32 spire), which edges face
   *  a street (one bit per edge), the outline, and its holes. */
  b: [number, number, number, number, number[], number[][]?][];
  /** Streets: name, class (0 park path, 1 footway, 3 and up roads, 5 and up main roads), points. */
  s?: [string, number, number[]][];
  /** Greens: kind (2 sand, 3 other, 4 dense trees), outline, holes. */
  g?: [number, number[], number[][]?][];
  /** Water: kind (1 a line with a width), width, points. */
  w?: [number, number, number[]][];
  /** Paved squares. */
  p?: number[][];
  /** Landmarks by name, and the crane. */
  lm?: Record<string, [number, number]>;
  /** The house on the made-up street: the facade centre and the direction it faces. */
  house?: { c: [number, number]; n: [number, number] };
}

/** From the page to the background thread. */
export type ToWorker =
  | { type: 'fetch'; url: string }
  | { type: 'build'; detail: Detail; seed: number };

/** Vertex data for one mesh. Big buffers come in pieces of at most 49,152 vertices (world.ts). */
export interface VertexData {
  position: F32;
  normal: F32;
  uv?: F32;
  color?: F32;
  /** Roofs only: the colours under snow. */
  snow?: F32;
  /** The bounding sphere [x, y, z, radius], as three.js would compute it, so the page doesn't have to go through
   *  every vertex in the frame that first draws the piece (AC-39). Added by the background thread. */
  sphere?: [number, number, number, number];
}

export type CityMesh = 'upper' | 'ground' | 'modern' | 'church' | 'roof' | 'extras' | 'domes' | 'umbrellas' | 'poles';
export type GroundLayer = 'water' | 'grass' | 'sand' | 'pave' | 'road' | 'path';
export type Lights = 'treeLights' | 'streetGlow' | 'parkGlow' | 'advStars' | 'advCandles';

/** A street the traffic moves along: its points [x, z, ...] and the distance along it at each point. */
export interface Lane {
  w: number;
  pts: F64;
  cum: F64;
  L: number;
}

/** From the background thread to the page, in this order. */
export type FromWorker =
  /** The house's facade, made while the map file downloads: cutting its 42 openings is long work (AC-39). Sent first. */
  | { type: 'facade'; data: VertexData }
  /** Where the house stands (its facade centre and turn) and the centre of the opening orbit. */
  | { type: 'site'; x: number; z: number; th: number; cen: [number, number, number] }
  | { type: 'mesh'; kind: CityMesh | GroundLayer; data: VertexData }
  /** Every building as an outline with its height, for keeping the camera above the roofs:
   *  outlines [x, z, ...] with where each starts, and per building bb x0, z0, x1, z1, h, rh, din. */
  | { type: 'buildings'; rings: F64; starts: U32; props: F64 }
  /** Trees: x, z, size, lit (1 or 0) and a random number, five numbers each. */
  | { type: 'trees'; trees: F64 }
  | { type: 'points'; kind: Lights; positions: F32 }
  /** The Christmas tree at Odenplan and the crane, where there is room for them. */
  | { type: 'landmarks'; xmasTree: [number, number] | null; crane: [number, number] | null; cafe: boolean }
  /** Traffic. Movers: lane, position, direction, speed, bus (1) or car (0), and its number among
   *  the cars or buses. Parked cars: a 4×4 matrix each. Colours: linear RGB. */
  | {
      type: 'traffic';
      lanes: Lane[];
      movers: F64;
      cars: number;
      buses: number;
      parkedMax: number;
      parked: F32;
      carColors: F32;
      busColors: F32;
      peds: F64;
      pedColors: F32;
    }
  /** The build is done. `seed` is the random generator's state afterwards. */
  | { type: 'done'; seed: number }
  | { type: 'error'; message: string };

/** The numbers per mover and per pedestrian in the traffic message. */
export const MOVER_STRIDE = 6;
export const PED_STRIDE = 5;
export const TREE_STRIDE = 5;
export const BUILDING_STRIDE = 7;
