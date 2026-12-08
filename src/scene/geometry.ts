// Small helpers shared by the page (house and room) and the background thread (the city).
// Ported from the design.
import { BufferAttribute, BufferGeometry, Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';

// The house on the made-up street is built in its own frame: the facade's left edge at HX0, the
// street side towards +z, six storeys. The camera ends at the window in bay TB on floor TF (the
// 4th storey), whose room floor is at FLOOR.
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

export const C = (hex: string): Color => new Color(hex);
export const V3 = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** A transform: position, scale and a turn about the vertical axis. A scale of 0 counts as 1. */
export const tm = (x: number, y: number, z: number, sx?: number, sy?: number, sz?: number, ry?: number): Matrix4 =>
  new Matrix4().compose(V3(x, y, z), new Quaternion().setFromEuler(new Euler(0, ry || 0, 0)), V3(sx || 1, sy || 1, sz || 1));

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
