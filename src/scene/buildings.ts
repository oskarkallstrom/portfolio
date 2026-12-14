// How high the roofs are at any point: the background thread uses it to keep trees, parked cars
// and the Christmas tree off buildings, and the page uses it to keep the camera above the roofs.
// Ported from the design.
import { BUILDING_STRIDE } from './protocol';

export interface BuildingIndex {
  /** The height of the roof surface over (x, z) plus 1 m, or -1 outside every building. */
  top(x: number, z: number): number;
}

/** `rings` holds each outline as [x, z, ...], from starts[i] to starts[i + 1]; `props` holds per
 *  building its bounding box (x0, z0, x1, z1), wall height h, roof height rh and how far in the
 *  roof rises (din; 0 for a flat or domed roof). */
export function buildingIndex(rings: Float64Array, starts: Uint32Array, props: Float64Array): BuildingIndex {
  const cell = 40;
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number) => i * 73856 + j;
  const count = starts.length - 1;
  for (let b = 0; b < count; b++) {
    const o = b * BUILDING_STRIDE;
    for (let i = Math.floor(props[o]! / cell); i <= Math.floor(props[o + 2]! / cell); i++)
      for (let j = Math.floor(props[o + 1]! / cell); j <= Math.floor(props[o + 3]! / cell); j++) {
        const k = key(i, j);
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(b);
      }
  }
  const inside = (x: number, z: number, s: number, e: number): boolean => {
    let c = false;
    for (let i = s, j = e - 2; i < e; j = i, i += 2) {
      const ax = rings[i]!,
        az = rings[i + 1]!,
        bx = rings[j]!,
        bz = rings[j + 1]!;
      if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az)) c = !c;
    }
    return c;
  };
  const edgeD = (x: number, z: number, s: number, e: number): number => {
    let m = 1e9;
    for (let i = s; i < e; i += 2) {
      const j = i + 2 < e ? i + 2 : s;
      const ax = rings[i]!,
        az = rings[i + 1]!,
        dx = rings[j]! - ax,
        dz = rings[j + 1]! - az,
        L2 = dx * dx + dz * dz;
      const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
      m = Math.min(m, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return m;
  };
  return {
    top(x, z) {
      let top = -1;
      for (const b of grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []) {
        const o = b * BUILDING_STRIDE;
        if (x < props[o]! || x > props[o + 2]! || z < props[o + 1]! || z > props[o + 3]!) continue;
        const s = starts[b]!,
          e = starts[b + 1]!;
        if (!inside(x, z, s, e)) continue;
        const h = props[o + 4]!,
          rh = props[o + 5]!,
          din = props[o + 6]!;
        top = Math.max(top, h + (din > 0 ? rh * Math.min(1, edgeD(x, z, s, e) / din) : rh) + 1);
      }
      return top;
    },
  };
}
