// Small helpers shared by the page (house and room) and the background thread (the city).
// Ported from the design.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  ExtrudeGeometry,
  Matrix4,
  Path,
  Quaternion,
  Shape,
  Vector3,
} from 'three';
import type { F32, VertexData } from './protocol';

// The house on the made-up street is built in its own frame: the facade's left edge at HX0, the
// street side towards +z, six storeys. The camera ends at the window in bay TB on floor TF (the
// 4th storey), whose room floor is at FLOOR.
/** The bounding sphere of these positions [x, y, z, radius], computed exactly as three.js's
 *  `BufferGeometry.computeBoundingSphere()` does: the centre of the bounding box, then the largest distance from it.
 *  Kept free of three.js so the background thread can run it. */
export function boundingSphereOf(position: Float32Array): [number, number, number, number] {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < position.length; i += 3) {
    const x = position[i]!,
      y = position[i + 1]!,
      z = position[i + 2]!;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }
  // An empty box has its centre at the origin, as in three.js.
  const empty = maxX < minX || maxY < minY || maxZ < minZ;
  const cx = empty ? 0 : (minX + maxX) * 0.5,
    cy = empty ? 0 : (minY + maxY) * 0.5,
    cz = empty ? 0 : (minZ + maxZ) * 0.5;
  let maxRadiusSq = 0;
  for (let i = 0; i < position.length; i += 3) {
    const dx = cx - position[i]!,
      dy = cy - position[i + 1]!,
      dz = cz - position[i + 2]!;
    maxRadiusSq = Math.max(maxRadiusSq, dx * dx + dy * dy + dz * dz);
  }
  return [cx, cy, cz, Math.sqrt(maxRadiusSq)];
}

export const HX0 = -12;
export const HW = 24;
export const HZ = 0;
export const HH = 22;
export const FL0 = 4.2;
export const FLH = 3.4;
export const BAY = HW / 7;
export const WX = HX0 + 4.5 * BAY;
export const FLOOR = FL0 + 2 * FLH;
export const TF = 3;
export const TB = 4;

/** The house's windows above the ground floor, floor by floor: the window's centre across, its sill, its floor (1 to 5)
 *  and its bay (0 to 6). */
export function houseWindows(): [number, number, number, number][] {
  const wins: [number, number, number, number][] = [];
  for (let f = 1; f <= 5; f++)
    for (let b = 0; b < 7; b++) wins.push([(b + 0.5) * BAY, FL0 + (f - 1) * FLH + 0.85, f, b]);
  return wins;
}

/** The house's facade: a wall 0.6 m thick with the 35 windows, the portal and the six shop windows cut out. Cutting
 *  the 42 openings is long work on a slow phone, so the background thread makes it while the map file downloads
 *  (AC-39); the page makes it itself only when it runs without one (the smoke test). */
export function facadeGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.lineTo(HW, 0);
  shape.lineTo(HW, HH);
  shape.lineTo(0, HH);
  shape.lineTo(0, 0);
  for (const w of houseWindows()) {
    const h = new Path();
    h.moveTo(w[0] - 0.625, w[1]);
    h.lineTo(w[0] + 0.625, w[1]);
    h.lineTo(w[0] + 0.625, w[1] + 1.9);
    h.lineTo(w[0] - 0.625, w[1] + 1.9);
    h.lineTo(w[0] - 0.625, w[1]);
    shape.holes.push(h);
  }
  const PXC = 3.5 * BAY;
  {
    const h = new Path();
    h.moveTo(PXC - 0.95, 0.12);
    h.lineTo(PXC + 0.95, 0.12);
    h.lineTo(PXC + 0.95, 2.6);
    h.absarc(PXC, 2.6, 0.95, 0, Math.PI, false);
    h.lineTo(PXC - 0.95, 0.12);
    shape.holes.push(h);
  }
  for (let b = 0; b < 7; b++)
    if (b !== 3) {
      const x = (b + 0.5) * BAY,
        h = new Path();
      h.moveTo(x - 1.15, 0.7);
      h.lineTo(x + 1.15, 0.7);
      h.lineTo(x + 1.15, 3.4);
      h.lineTo(x - 1.15, 3.4);
      h.lineTo(x - 1.15, 0.7);
      shape.holes.push(h);
    }
  return new ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false, curveSegments: 12 });
}

/** The facade as the background thread sends it to the page: its positions, normals and texture places, its bounding
 *  sphere, and the buffers that move over with the message. */
export function facadeData(): { data: VertexData; transfer: ArrayBuffer[] } {
  const facade = facadeGeometry();
  const array = (name: string) => facade.getAttribute(name).array as F32;
  const position = array('position'),
    normal = array('normal'),
    uv = array('uv');
  return {
    data: { position, normal, uv, sphere: boundingSphereOf(position) },
    transfer: [position.buffer, normal.buffer, uv.buffer],
  };
}

export const C = (hex: string): Color => new Color(hex);
export const V3 = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** A transform: position, scale and a turn about the vertical axis. A scale of 0 counts as 1. */
export const tm = (x: number, y: number, z: number, sx?: number, sy?: number, sz?: number, ry?: number): Matrix4 =>
  new Matrix4().compose(
    V3(x, y, z),
    new Quaternion().setFromEuler(new Euler(0, ry || 0, 0)),
    V3(sx || 1, sy || 1, sz || 1),
  );

/** The design's smoothstep: 0 below a, 1 above b. */
export const sm = (a: number, b: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

const WHITE = new Color('#ffffff');

/** A part for `merge`: a geometry, where to put it, and its colour (white if none). */
export type MergeItem = [BufferGeometry, (Matrix4 | null)?, Color?];

/** Many small geometries as one, each with its colour in a vertex colour attribute. */
export function merge(list: MergeItem[]): BufferGeometry {
  const parts: [BufferGeometry, Color][] = [];
  let n = 0;
  for (const item of list) {
    const g = item[0].index ? item[0].toNonIndexed() : item[0].clone();
    if (item[1]) g.applyMatrix4(item[1]);
    parts.push([g, item[2] || WHITE]);
    n += g.attributes.position!.count;
  }
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of parts) {
    const k = g.attributes.position!.count;
    pos.set(g.attributes.position!.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    for (let i = 0; i < k; i++) {
      col[(o + i) * 3] = c.r;
      col[(o + i) * 3 + 1] = c.g;
      col[(o + i) * 3 + 2] = c.b;
    }
    o += k;
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(nor, 3));
  out.setAttribute('uv', new BufferAttribute(uv, 2));
  out.setAttribute('color', new BufferAttribute(col, 3));
  return out;
}
