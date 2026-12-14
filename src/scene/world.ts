// Builds the city from the map file: walls, roofs, the ground, trees, traffic and street lights.
// It runs in the background thread (worker.ts), so the page never waits for it, and hands each
// finished piece to `emit`; the tests call it directly. Ported from the design's build step. The
// random draws happen in the design's order, so the full setting draws the design's city.
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Matrix3,
  Matrix4,
  ShapeUtils,
  SphereGeometry,
  Vector2,
  Vector3,
  type Color,
} from 'three';
import { buildingIndex } from './buildings';
import { DETAIL, type Detail } from './detail';
import { C, FL0, FLH, HH, HW, HX0, HZ, merge, tm, V3, type MergeItem } from './geometry';
import {
  BUILDING_STRIDE,
  TREE_STRIDE,
  type CityMesh,
  type F32,
  type FromWorker,
  type GroundLayer,
  type Lane,
  type MapData,
  type VertexData,
} from './protocol';
import { Random } from './random';

export type Emit = (message: FromWorker, transfer: Transferable[]) => void;

type Pt = [number, number];
type Ring = Pt[];
type BBox = [number, number, number, number];
interface Rec {
  r: Ring;
  bb: BBox;
  h: number;
  rh: number;
  din: number;
}
interface Street {
  cls: number;
  w: number;
  pts: Pt[];
  cum: number[];
  L: number;
}
type Seg = [Pt, Pt, number, Street];

/** The memory behind each array in a vertex buffer, to hand it over without copying. */
const buffersOf = (data: VertexData): ArrayBuffer[] =>
  [data.position, data.normal, data.uv, data.color, data.snow].filter((a): a is F32 => !!a).map((a) => a.buffer);

/** The most vertices in one mesh piece (a multiple of 6, so no triangle is split). The page adds a
 *  few pieces a frame (engine.ts), so no single frame uploads a big share of the city. */
export const PIECE = 49152;

/** A growing list of 32-bit numbers. */
class Grow {
  a = new Float32Array(8192);
  n = 0;
  push(v: number): void {
    if (this.n === this.a.length) {
      const b = new Float32Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = v;
  }
}

interface Buf {
  p: Grow;
  n: Grow;
  u: Grow | null;
  c: Grow;
  s: Grow | null;
}
const mk = (uv: boolean, snow = false): Buf => ({
  p: new Grow(),
  n: new Grow(),
  u: uv ? new Grow() : null,
  c: new Grow(),
  s: snow ? new Grow() : null,
});

const vtx = (
  b: Buf,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  u: number,
  v: number,
  c: Color,
  sc?: Color,
): void => {
  b.p.push(x);
  b.p.push(y);
  b.p.push(z);
  b.n.push(nx);
  b.n.push(ny);
  b.n.push(nz);
  if (b.u) {
    b.u.push(u);
    b.u.push(v);
  }
  b.c.push(c.r);
  b.c.push(c.g);
  b.c.push(c.b);
  if (b.s) {
    const q = sc || c;
    b.s.push(q.r);
    b.s.push(q.g);
    b.s.push(q.b);
  }
};

/** Emits a buffer as one or more mesh pieces of at most PIECE vertices. */
const emitBuf = (emit: Emit, kind: CityMesh, b: Buf): void => {
  const total = b.p.n / 3;
  for (let v0 = 0; v0 < total; v0 += PIECE) {
    const v1 = Math.min(total, v0 + PIECE);
    const data: VertexData = {
      position: b.p.a.slice(v0 * 3, v1 * 3),
      normal: b.n.a.slice(v0 * 3, v1 * 3),
      color: b.c.a.slice(v0 * 3, v1 * 3),
    };
    if (b.u) data.uv = b.u.a.slice(v0 * 2, v1 * 2);
    if (b.s) data.snow = b.s.a.slice(v0 * 3, v1 * 3);
    emit({ type: 'mesh', kind, data }, buffersOf(data));
  }
};

/** Emits a merged three.js geometry as one or more mesh pieces of at most PIECE vertices. Its triangles stand alone
 *  (merge makes them so), so a cut every PIECE vertices splits none. */
const emitGeometry = (emit: Emit, kind: CityMesh, list: MergeItem[]): void => {
  const g = merge(list);
  const array = (name: string) => g.attributes[name]!.array as F32;
  const total = g.attributes.position!.count;
  for (let v0 = 0; v0 < total; v0 += PIECE) {
    const v1 = Math.min(total, v0 + PIECE);
    const data: VertexData = {
      position: array('position').slice(v0 * 3, v1 * 3),
      normal: array('normal').slice(v0 * 3, v1 * 3),
      uv: array('uv').slice(v0 * 2, v1 * 2),
      color: array('color').slice(v0 * 3, v1 * 3),
    };
    emit({ type: 'mesh', kind, data }, buffersOf(data));
  }
  g.dispose();
};

const mkGrid = <T>(cell: number) => {
  const m = new Map<number, T[]>();
  const key = (i: number, j: number) => i * 73856 + j;
  return {
    add: (it: T, x0: number, z0: number, x1: number, z1: number): void => {
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
        for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
          const k = key(i, j);
          let list = m.get(k);
          if (!list) m.set(k, (list = []));
          list.push(it);
        }
    },
    at: (x: number, z: number): T[] => m.get(key(Math.floor(x / cell), Math.floor(z / cell))) || [],
  };
};

const ringOf = (a: number[]): Ring => {
  const r: Ring = [];
  for (let i = 0; i + 1 < a.length; i += 2) r.push([a[i]!, a[i + 1]!]);
  return r;
};
const sarea = (r: Ring): number => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!,
      q = r[(i + 1) % r.length]!;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
};
const orient = (r: Ring, pos: boolean): Ring => (sarea(r) > 0 === pos ? r : r.slice().reverse());
const pip = (x: number, z: number, r: Ring): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!,
      b = r[j]!;
    if (a[1] > z !== b[1] > z && x < a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) c = !c;
  }
  return c;
};
const segD = (x: number, z: number, a: Pt, b: Pt): number => {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
const bboxOf = (r: Ring): BBox => {
  let x0 = 1e9,
    z0 = 1e9,
    x1 = -1e9,
    z1 = -1e9;
  for (const p of r) {
    x0 = Math.min(x0, p[0]);
    z0 = Math.min(z0, p[1]);
    x1 = Math.max(x1, p[0]);
    z1 = Math.max(z1, p[1]);
  }
  return [x0, z0, x1, z1];
};

export interface WorldOptions {
  detail: Detail;
  /** The random generator's state when the page has drawn its part (see random.ts). */
  seed: number;
}

/** Builds the city and emits it piece by piece; the last message is `done` with the generator's state. */
export function buildWorld(DD: MapData, options: WorldOptions, emit: Emit): void {
  const rng = new Random(options.seed);
  const rnd = () => rng.next();
  const pick = <T>(a: readonly T[]): T => rng.pick(a);
  const detail = DETAIL[options.detail];

  const SW = DD.sw || [2.5, 8, 4.5, 8, 10, 12, 15];
  const hs = DD.house || { c: [0, 0], n: [0, 1] };
  const th = Math.atan2(hs.n[0], hs.n[1]);
  const siteM = tm(hs.c[0], 0, hs.c[1], 1, 1, 1, th);
  const house = V3(hs.c[0], 0, hs.c[1]);
  const lm = DD.lm || {};
  const lmv = (k: string): Vector3 | null => (lm[k] ? V3(lm[k][0], 0, lm[k][1]) : null);
  const odenplan = lmv('Odenplan') || lmv('Gustaf Vasa kyrka');
  const parkC = lmv('Vasaparken');
  // The opening orbit circles a point between the house, Vasaparken and Odenplan.
  const cen = house.clone();
  if (parkC) cen.lerp(parkC, 0.35);
  if (odenplan) cen.lerp(odenplan, 0.25);
  emit({ type: 'site', x: hs.c[0], z: hs.c[1], th, cen: [cen.x, 4, cen.z] }, []);

  // ---- buildings: walls (a ground-floor band and repeating upper floors), hip roofs, street details
  const BU = mk(true),
    BG = mk(true),
    BX = mk(true),
    BC = mk(true),
    RB = mk(false, true),
    MB = mk(false);
  const tA = new Vector3(),
    tB = new Vector3(),
    tN = new Vector3();
  type P3 = [number, number, number];
  const tri = (b: Buf, a: P3, bb: P3, cc: P3, col: Color, sc?: Color, up?: boolean): void => {
    tA.set(bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]);
    tB.set(cc[0] - a[0], cc[1] - a[1], cc[2] - a[2]);
    tN.crossVectors(tA, tB);
    if (tN.lengthSq() < 1e-10) return;
    tN.normalize();
    if (up && tN.y < 0) {
      tN.negate();
      for (const q of [a, cc, bb]) vtx(b, q[0], q[1], q[2], tN.x, tN.y, tN.z, 0, 0, col, sc);
      return;
    }
    for (const q of [a, bb, cc]) vtx(b, q[0], q[1], q[2], tN.x, tN.y, tN.z, 0, 0, col, sc);
  };
  const quad = (b: Buf, a: P3, bb: P3, cc: P3, d: P3, col: Color, sc?: Color): void => {
    tri(b, a, bb, cc, col, sc);
    tri(b, a, cc, d, col, sc);
  };
  // A wall from a to b (outward normal on the right of a->b) between heights y0 and y1.
  const wallSeg = (
    buf: Buf,
    a: Pt,
    b: Pt,
    y0: number,
    y1: number,
    nx: number,
    nz: number,
    ua: number,
    ub: number,
    v0: number,
    v1: number,
    col: Color,
  ): void => {
    vtx(buf, b[0], y0, b[1], nx, 0, nz, ub, v0, col);
    vtx(buf, a[0], y0, a[1], nx, 0, nz, ua, v0, col);
    vtx(buf, a[0], y1, a[1], nx, 0, nz, ua, v1, col);
    vtx(buf, b[0], y0, b[1], nx, 0, nz, ub, v0, col);
    vtx(buf, a[0], y1, a[1], nx, 0, nz, ua, v1, col);
    vtx(buf, b[0], y1, b[1], nx, 0, nz, ub, v1, col);
  };
  const UB = new BoxGeometry(1, 1, 1).toNonIndexed(),
    UBp = UB.attributes.position!.array,
    UBn = UB.attributes.normal!.array;
  const tV = new Vector3(),
    tM3 = new Matrix3();
  const addBox = (buf: Buf, m4: Matrix4, col: Color, sc?: Color): void => {
    tM3.getNormalMatrix(m4);
    for (let i = 0; i < UBp.length; i += 3) {
      tV.set(UBp[i]!, UBp[i + 1]!, UBp[i + 2]!).applyMatrix4(m4);
      const px2 = tV.x,
        py2 = tV.y,
        pz2 = tV.z;
      tV.set(UBn[i]!, UBn[i + 1]!, UBn[i + 2]!)
        .applyMatrix3(tM3)
        .normalize();
      vtx(buf, px2, py2, pz2, tV.x, tV.y, tV.z, 0, 0, col, sc);
    }
  };
  const WALLC = [
    '#D8B07A',
    '#E6CF95',
    '#D9967A',
    '#C4704F',
    '#C9C4B8',
    '#E8E2D4',
    '#B9C2A2',
    '#E2B96F',
    '#CDA88A',
    '#B88A6A',
    '#D7C3A0',
    '#BFA58A',
  ].map(C);
  const ROOFC = [C('#2E3136'), C('#3B4047'), C('#33373D'), C('#7E3528'), C('#8E3B2E')] as const;
  const BRICK = C('#8E4B3A'),
    RAIL = C('#24262A'),
    SNOWR = C('#E3EAF2');
  const AWN = ['#1F4D3A', '#6B1E2B', '#1E3354', '#D8CBB0', '#2B2B2B'].map(C);
  const CREAM = C('#E8DDC6'),
    MODC = ['#B9B3A8', '#8E7466', '#A9A39A', '#6F6A66'].map(C),
    FLATR = C('#4B4E52');
  const spots: number[] = [],
    capL: MergeItem[] = [],
    recs: Rec[] = [];
  const hx0 = house.x,
    hz0 = house.z;
  const inset = (r: Ring, d: number): Ring => {
    const n = r.length,
      out: Ring = [];
    for (let i = 0; i < n; i++) {
      const a = r[(i - 1 + n) % n]!,
        p = r[i]!,
        b = r[(i + 1) % n]!;
      const e1x = p[0] - a[0],
        e1z = p[1] - a[1],
        l1 = Math.hypot(e1x, e1z) || 1,
        e2x = b[0] - p[0],
        e2z = b[1] - p[1],
        l2 = Math.hypot(e2x, e2z) || 1;
      const n1x = -e1z / l1,
        n1z = e1x / l1,
        n2x = -e2z / l2,
        n2z = e2x / l2;
      let mx2 = n1x + n2x,
        mz2 = n1z + n2z,
        ml = Math.hypot(mx2, mz2);
      if (ml < 1e-3) {
        mx2 = n1x;
        mz2 = n1z;
        ml = 1;
      }
      mx2 /= ml;
      mz2 /= ml;
      const k = d / Math.max(0.45, mx2 * n1x + mz2 * n1z);
      out.push([p[0] + mx2 * k, p[1] + mz2 * k]);
    }
    return out;
  };
  const v2 = (r: Ring) => r.map((p) => new Vector2(p[0], p[1]));
  const triangulate = (outer: Ring, holes: Ring[]): number[][] => {
    try {
      return ShapeUtils.triangulateShape(v2(outer), holes.map(v2));
    } catch {
      return [];
    }
  };
  const cap = (outer: Ring, holes: Ring[], y: number, col: Color, sc: Color): void => {
    const all = outer.concat(...holes);
    for (const f of triangulate(outer, holes)) {
      const a = all[f[0]!],
        b = all[f[1]!],
        c = all[f[2]!];
      if (a && b && c) tri(RB, [a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], col, sc, true);
    }
  };
  const centre = (outer: Ring): Pt =>
    outer.reduce<Pt>((s, p) => [s[0] + p[0] / outer.length, s[1] + p[1] / outer.length], [0, 0]);
  /** The roof; returns its height and how far in it rises (for keeping the camera above it). */
  const roofOf = (
    outer: Ring,
    holes: Ring[],
    h: number,
    flag: number,
    rc: Color,
    A: number,
    P: number,
  ): [number, number] => {
    if (flag & 16) {
      const c = centre(outer),
        rad = Math.sqrt(A / Math.PI);
      capL.push([
        new SphereGeometry(rad, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        tm(c[0], h, c[1], 1, 0.9, 1),
        C('#5E9C86'),
      ]);
      capL.push([
        new CylinderGeometry(rad * 0.18, rad * 0.2, rad * 0.5, 12),
        tm(c[0], h + rad * 0.9 + rad * 0.25, c[1]),
        C('#E8DDC6'),
      ]);
      capL.push([new ConeGeometry(rad * 0.22, rad * 0.35, 12), tm(c[0], h + rad * 1.32, c[1]), C('#5E9C86')]);
      capL.push([new SphereGeometry(0.5, 10, 8), tm(c[0], h + rad * 1.55, c[1]), C('#D8B25A')]);
      cap(outer, holes, h, C('#5E9C86'), SNOWR);
      return [rad * 1.6, 0];
    }
    if (flag & 32) {
      const c = centre(outer),
        rad = Math.sqrt(A / Math.PI);
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i]!,
          b = outer[(i + 1) % outer.length]!;
        tri(RB, [b[0], h, b[1]], [a[0], h, a[1]], [c[0], h + rad * 1.6, c[1]], C('#5E9C86'), SNOWR, true);
      }
      return [rad * 1.6, 0];
    }
    const wmin = (2 * A) / Math.max(P, 1);
    const d = flag & 8 ? 0 : Math.min(4.2, wmin * 0.4);
    if (d < 0.8) {
      cap(outer, holes, h, flag & 8 ? FLATR : rc, SNOWR);
      return [0, 0];
    }
    const rh = d * 0.8,
      io = inset(outer, d),
      ih = holes.map((r) => inset(r, d));
    const ok =
      io.every((p) => pip(p[0], p[1], outer)) &&
      sarea(io) > 0 &&
      ih.every((r) => sarea(r) < 0 && r.every((p) => !pip(p[0], p[1], holes[ih.indexOf(r)]!)));
    if (!ok) {
      cap(outer, holes, h, rc, SNOWR);
      return [0, 0];
    }
    const pairs: [Ring, Ring][] = [[outer, io], ...holes.map((r, k): [Ring, Ring] => [r, ih[k]!])];
    for (const [r, q] of pairs) {
      for (let i = 0; i < r.length; i++) {
        const j = (i + 1) % r.length,
          a = r[i]!,
          b = r[j]!,
          a2 = q[i]!,
          b2 = q[j]!;
        quad(RB, [b[0], h, b[1]], [a[0], h, a[1]], [a2[0], h + rh, a2[1]], [b2[0], h + rh, b2[1]], rc, SNOWR);
      }
    }
    cap(io, ih, h + rh, rc, SNOWR);
    if (A > 120)
      for (let k = 0; k < 2; k++) {
        const bb = bboxOf(io),
          x = bb[0] + (bb[2] - bb[0]) * (0.2 + 0.6 * rnd()),
          z = bb[1] + (bb[3] - bb[1]) * (0.2 + 0.6 * rnd());
        if (pip(x, z, io)) addBox(RB, tm(x, h + rh + 0.6, z, 0.9, 2.2, 1.3), BRICK, BRICK);
      }
    return [rh + 1.8, (d * (rh + 1.8)) / rh];
  };
  // Shop awnings, balconies and window places (for Advent stars) on street-facing walls.
  const extras = (
    a: Pt,
    b: Pt,
    L: number,
    nx: number,
    nz: number,
    s0: number,
    h: number,
    wc: Color,
    dist: number,
  ): void => {
    const dx = (b[0] - a[0]) / L,
      dz = (b[1] - a[1]) / L,
      ry = Math.atan2(-dz, dx);
    const Pt3 = (t: number, y: number, o: number): P3 => [a[0] + dx * t + nx * o, y, a[1] + dz * t + nz * o];
    for (let k = Math.ceil(s0 / 3.4 - 0.5); ; k++) {
      const t = (k + 0.5) * 3.4 - s0;
      if (t > L - 1.6) break;
      if (t < 1.6) continue;
      const kk = ((k % 8) + 8) % 8;
      if (dist < 750)
        for (let y = FL0 + 1.6; y < h - 1; y += FLH)
          spots.push(a[0] + dx * t + nx * 0.06, y, a[1] + dz * t + nz * 0.06, dx, dz);
      if (h > 8 && kk % 4 !== 2 && rnd() < 0.3) {
        const c = pick(AWN);
        quad(MB, Pt3(t + 1.3, 3.75, 0.02), Pt3(t + 1.3, 3.3, 1.2), Pt3(t - 1.3, 3.3, 1.2), Pt3(t - 1.3, 3.75, 0.02), c);
      }
      if (dist < 500 && (kk === 1 || kk === 5) && h > 14 && rnd() < 0.22) {
        for (let f = 1; f <= 3 && FL0 + f * FLH + 2 < h; f++) {
          const y = FL0 + f * FLH + 0.05,
            c0 = Pt3(t, 0, 0.5),
            c1 = Pt3(t, 0, 0.98);
          addBox(MB, tm(c0[0], y, c0[2], 2.4, 0.16, 1.0, ry), wc);
          addBox(MB, tm(c1[0], y + 0.5, c1[2], 2.4, 0.9, 0.05, ry), RAIL);
        }
      }
    }
  };
  for (const rec of DD.b) {
    const h = rec[0],
      mh = rec[1],
      flag = rec[2],
      emask = rec[3];
    const outer = orient(ringOf(rec[4]), true);
    if (outer.length < 3) continue;
    const holes = (rec[5] || []).map((a) => orient(ringOf(a), false)).filter((r) => r.length >= 3);
    const A = sarea(outer) - holes.reduce((s, r) => s - sarea(r), 0);
    let Pm = 0;
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i]!,
        q = outer[(i + 1) % outer.length]!;
      Pm += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    const church = flag & 1,
      modern = flag & 8 && !church;
    const wc = church ? CREAM : modern ? pick(MODC) : pick(WALLC);
    const rc = church ? C('#5E9C86') : rnd() < 0.3 ? ROOFC[3 + Math.floor(rnd() * 2)]! : ROOFC[Math.floor(rnd() * 3)]!;
    const uo = Math.floor(rnd() * 8) * 3.4,
      vo = Math.floor(rnd() * 4) / 4;
    const cx = outer[0]![0],
      cz = outer[0]![1],
      dist = Math.hypot(cx - hx0, cz - hz0);
    [outer, ...holes].forEach((r, ri) => {
      let s = uo;
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!,
          b = r[(i + 1) % r.length]!,
          L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        const nx = (b[1] - a[1]) / L,
          nz = -(b[0] - a[0]) / L;
        if (church) wallSeg(BC, a, b, mh, h, nx, nz, s / 6, (s + L) / 6, mh / 6, h / 6, wc);
        else if (modern) wallSeg(BX, a, b, mh, h, nx, nz, s / 13.6, (s + L) / 13.6, mh / 13.6, h / 13.6, wc);
        else {
          if (mh < FL0 - 0.3)
            wallSeg(
              BG,
              a,
              b,
              mh,
              Math.min(h, FL0),
              nx,
              nz,
              s / 27.2,
              (s + L) / 27.2,
              mh / FL0,
              Math.min(h, FL0) / FL0,
              wc,
            );
          if (h > FL0)
            wallSeg(
              BU,
              a,
              b,
              Math.max(mh, FL0),
              h,
              nx,
              nz,
              s / 27.2,
              (s + L) / 27.2,
              (Math.max(mh, FL0) - FL0) / 13.6 + vo,
              (h - FL0) / 13.6 + vo,
              wc,
            );
          if (ri === 0 && i < 30 && (emask >> i) & 1 && mh < 1 && L > 5) extras(a, b, L, nx, nz, s, h, wc, dist);
        }
        s += L;
      }
    });
    const ro = roofOf(outer, holes, h, flag, modern ? FLATR : rc, A, Pm);
    recs.push({ r: outer, bb: bboxOf(outer), h, rh: ro[0], din: ro[1] });
  }
  // The house: its roof joins the city's roofs; its body is the detailed model on the page.
  {
    const Lp = (x: number, z: number): Pt => {
      const v = V3(x, 0, z).applyMatrix4(siteM);
      return [v.x, v.z];
    };
    const hr = orient([Lp(HX0, HZ), Lp(HX0 + HW, HZ), Lp(HX0 + HW, HZ - 14), Lp(HX0, HZ - 14)], true);
    const ro = roofOf(hr, [], HH, 0, ROOFC[2], HW * 14, 2 * (HW + 14));
    recs.push({ r: hr, bb: bboxOf(hr), h: HH + 0.6, rh: ro[0], din: ro[1] });
  }
  emitBuf(emit, 'upper', BU);
  emitBuf(emit, 'ground', BG);
  emitBuf(emit, 'modern', BX);
  emitBuf(emit, 'church', BC);
  emitBuf(emit, 'roof', RB);
  emitBuf(emit, 'extras', MB);
  if (capL.length) emitGeometry(emit, 'domes', capL);
  // Every building's outline and roof height, for keeping trees and cars off the buildings here
  // and the camera above the roofs on the page.
  let ringLength = 0;
  for (const b of recs) ringLength += b.r.length * 2;
  const rings = new Float64Array(ringLength),
    starts = new Uint32Array(recs.length + 1),
    props = new Float64Array(recs.length * BUILDING_STRIDE);
  {
    let o = 0;
    recs.forEach((b, i) => {
      starts[i] = o;
      for (const p of b.r) {
        rings[o++] = p[0];
        rings[o++] = p[1];
      }
      props.set([...b.bb, b.h, b.rh, b.din], i * BUILDING_STRIDE);
    });
    starts[recs.length] = o;
  }
  const index = buildingIndex(rings, starts, props);
  const bldAt = (x: number, z: number): number => index.top(x, z);
  {
    // Copies, because handing the arrays over empties them here.
    const r2 = rings.slice(),
      s2 = starts.slice(),
      p2 = props.slice();
    emit({ type: 'buildings', rings: r2, starts: s2, props: p2 }, [r2.buffer, s2.buffer, p2.buffer]);
  }

  // ---- ground layers: water, green, squares, streets and park paths
  const ftri = (b: number[], a: Pt, c: Pt, d: Pt, y: number): void => {
    if ((c[1] - a[1]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[1] - a[1]) > 0)
      b.push(a[0], y, a[1], c[0], y, c[1], d[0], y, d[1]);
    else b.push(a[0], y, a[1], d[0], y, d[1], c[0], y, c[1]);
  };
  const fpoly = (b: number[], outer: Ring, holes: Ring[], y: number): void => {
    const all = outer.concat(...holes);
    for (const f of triangulate(outer, holes)) {
      const a = all[f[0]!],
        c = all[f[1]!],
        d = all[f[2]!];
      if (a && c && d) ftri(b, a, c, d, y);
    }
  };
  const ribbon = (b: number[], pts: Pt[], w: number, y: number): void => {
    const hw = w / 2;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!,
        c = pts[i + 1]!,
        L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (L < 0.01) continue;
      const nx = (-(c[1] - a[1]) / L) * hw,
        nz = ((c[0] - a[0]) / L) * hw;
      ftri(b, [a[0] + nx, a[1] + nz], [c[0] + nx, c[1] + nz], [c[0] - nx, c[1] - nz], y);
      ftri(b, [a[0] + nx, a[1] + nz], [c[0] - nx, c[1] - nz], [a[0] - nx, a[1] - nz], y);
    }
    for (const p of pts)
      for (let k = 0; k < 8; k++) {
        const a0 = (k * Math.PI) / 4,
          a1 = a0 + Math.PI / 4;
        ftri(
          b,
          p,
          [p[0] + Math.cos(a0) * hw, p[1] + Math.sin(a0) * hw],
          [p[0] + Math.cos(a1) * hw, p[1] + Math.sin(a1) * hw],
          y,
        );
      }
  };
  const LW: number[] = [],
    LG: number[] = [],
    LS: number[] = [],
    LP: number[] = [],
    LR: number[] = [],
    LF: number[] = [];
  for (const w of DD.w || []) {
    if (w[0] === 1) ribbon(LW, ringOf(w[2]), w[1], 0.04);
    else fpoly(LW, orient(ringOf(w[2]), true), [], 0.04);
  }
  const greens: { k: number; r: Ring; holes: Ring[]; bb: BBox; A: number }[] = [];
  for (const g of DD.g || []) {
    const r = orient(ringOf(g[1]), true),
      hs2 = (g[2] || []).map((a) => orient(ringOf(a), false));
    fpoly(g[0] === 2 ? LS : LG, r, hs2, 0.08);
    greens.push({ k: g[0], r, holes: hs2, bb: bboxOf(r), A: sarea(r) });
  }
  for (const p of DD.p || []) fpoly(LP, orient(ringOf(p), true), [], 0.1);
  const streets: Street[] = [],
    pathGrid = mkGrid<Seg>(30),
    roadGrid = mkGrid<Seg>(30);
  for (const s of DD.s || []) {
    const pts = ringOf(s[2]),
      cls = s[1],
      w = SW[cls] || 8;
    if (pts.length < 2) continue;
    ribbon(cls === 0 ? LF : cls === 1 ? LP : LR, pts, w, cls === 0 ? 0.16 : cls === 1 ? 0.11 : 0.13);
    const cum = [0];
    for (let i = 1; i < pts.length; i++)
      cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    const st: Street = { cls, w, pts, cum, L: cum[cum.length - 1]! };
    streets.push(st);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!,
        c = pts[i + 1]!,
        g = cls === 0 ? pathGrid : roadGrid;
      g.add(
        [a, c, w, st],
        Math.min(a[0], c[0]) - w,
        Math.min(a[1], c[1]) - w,
        Math.max(a[0], c[0]) + w,
        Math.max(a[1], c[1]) + w,
      );
    }
  }
  const nearSeg = (grid: ReturnType<typeof mkGrid<Seg>>, x: number, z: number, pad: number, skip?: Street): boolean => {
    for (const sg of grid.at(x, z)) if (sg[3] !== skip && segD(x, z, sg[0], sg[1]) < sg[2] / 2 + pad) return true;
    return false;
  };
  const layers: [GroundLayer, number[]][] = [
    ['water', LW],
    ['grass', LG],
    ['sand', LS],
    ['pave', LP],
    ['road', LR],
    ['path', LF],
  ];
  for (const [kind, b] of layers)
    for (let v0 = 0; v0 * 3 < b.length; v0 += PIECE) {
      const position = new Float32Array(b.slice(v0 * 3, (v0 + PIECE) * 3)),
        normal = new Float32Array(position.length);
      for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
      emit({ type: 'mesh', kind, data: { position, normal } }, [position.buffer, normal.buffer]);
    }

  // ---- trees in the parks (positions made up, kept off buildings and paths)
  type Tree = [number, number, number, boolean, number];
  const trees: Tree[] = [],
    tGrid = mkGrid<Tree>(12);
  const tryTree = (x: number, z: number, s: number, lit: boolean): boolean => {
    if (bldAt(x, z) >= 0 || nearSeg(pathGrid, x, z, 1.2) || nearSeg(roadGrid, x, z, 1.5)) return false;
    for (const t of tGrid.at(x, z)) if (Math.hypot(t[0] - x, t[1] - z) < 5.5) return false;
    const t: Tree = [x, z, s, lit, rnd()];
    trees.push(t);
    tGrid.add(t, x - 6, z - 6, x + 6, z + 6);
    return true;
  };
  const litNear = (x: number, z: number): boolean =>
    (!!odenplan && Math.hypot(x - odenplan.x, z - odenplan.z) < 170) || Math.hypot(x - hx0, z - hz0) < 260;
  for (const g of greens) {
    if (g.k === 2 || g.k === 3 || trees.length > 2600) continue;
    const want = Math.min(260, Math.round(g.A / (g.k === 4 ? 60 : 210)));
    let n = 0;
    for (let k = 0; k < want * 5 && n < want; k++) {
      const x = g.bb[0] + rnd() * (g.bb[2] - g.bb[0]),
        z = g.bb[1] + rnd() * (g.bb[3] - g.bb[1]);
      if (!pip(x, z, g.r) || g.holes.some((hh) => pip(x, z, hh))) continue;
      if (tryTree(x, z, 0.75 + rnd() * 0.55, litNear(x, z) && rnd() < 0.5)) n++;
    }
  }
  // The low setting keeps an even spread of the trees, at most detail.trees of them.
  const keep = new Set<Tree>(
    trees.length <= detail.trees
      ? trees
      : Array.from({ length: detail.trees }, (_, j) => trees[Math.floor((j * trees.length) / detail.trees)]!),
  );
  const kept = trees.filter((t) => keep.has(t));
  {
    const out = new Float64Array(kept.length * TREE_STRIDE);
    kept.forEach((t, i) => out.set([t[0], t[1], t[2], t[3] ? 1 : 0, t[4]], i * TREE_STRIDE));
    emit({ type: 'trees', trees: out }, [out.buffer]);
  }

  // ---- Odenplan: a Christmas tree in Advent, café umbrellas in summer
  const openSpot = (x: number, z: number, r: number): Pt | null => {
    for (let k = 0; k < 400; k++) {
      const a = k * 2.4,
        d = Math.sqrt(k) * 3,
        px2 = x + Math.cos(a) * d,
        pz2 = z + Math.sin(a) * d;
      let ok = bldAt(px2, pz2) < 0 && !nearSeg(roadGrid, px2, pz2, r);
      for (let j = 0; ok && j < 8; j++) ok = bldAt(px2 + Math.cos(j * 0.785) * r, pz2 + Math.sin(j * 0.785) * r) < 0;
      if (ok) return [px2, pz2];
    }
    return null;
  };
  const tl: number[] = [];
  // The lights are drawn for every lit tree, so the low setting keeps the draws that follow.
  for (const t of trees)
    if (t[3])
      for (let k = 0; k < 10; k++) {
        const a = rnd() * 6.283,
          h = rnd();
        if (keep.has(t))
          tl.push(
            t[0] + Math.cos(a) * 3.2 * t[2] * (1 - h * 0.5),
            0.08 + (4.5 + h * 5) * t[2],
            t[1] + Math.sin(a) * 3.2 * t[2] * (1 - h * 0.5),
          );
      }
  const op = odenplan ? openSpot(odenplan.x, odenplan.z, 4) : null;
  if (op)
    for (let k = 0; k < 60; k++) {
      const h = rnd(),
        a = rnd() * 6.283;
      tl.push(op[0] + Math.cos(a) * 3.4 * (1 - h), 1 + h * 10, op[1] + Math.sin(a) * 3.4 * (1 - h));
    }
  const emitPoints = (kind: Extract<FromWorker, { type: 'points' }>['kind'], list: number[]): void => {
    const positions = new Float32Array(list.length ? list : [0, -999, 0]);
    emit({ type: 'points', kind, positions }, [positions.buffer]);
  };
  emitPoints('treeLights', tl);
  const cs = odenplan ? openSpot(odenplan.x + 18, odenplan.z + 6, 9) : null;
  let cafe = false;
  if (cs) {
    const umbL: MergeItem[] = [],
      poleL: MergeItem[] = [],
      UMB = ['#EDE4D3', '#2F5D4A', '#8E2F2F'].map(C);
    for (let k = 0; k < 9; k++) {
      const x = cs[0] - 8 + (k % 3) * 8,
        z = cs[1] - 6 + Math.floor(k / 3) * 6;
      if (bldAt(x, z) >= 0) continue;
      umbL.push([new ConeGeometry(1.5, 0.7, 10), tm(x, 2.6, z), pick(UMB)]);
      poleL.push([new CylinderGeometry(0.04, 0.04, 2.5, 6), tm(x, 1.25, z)]);
    }
    if (umbL.length) {
      emitGeometry(emit, 'umbrellas', umbL);
      emitGeometry(emit, 'poles', poleL);
      cafe = true;
    }
  }
  emit({ type: 'landmarks', xmasTree: op, crane: lm.crane || null, cafe }, []);

  // ---- present-day traffic, buses, parked cars, pedestrians and street lights
  const q0 = { x: 0, z: 0, fx: 0, fz: 0 };
  const at = (st: Street, p: number, o: typeof q0): typeof q0 => {
    let lo = 0,
      hi = st.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (st.cum[mid]! <= p) lo = mid;
      else hi = mid;
    }
    const a = st.pts[lo]!,
      b = st.pts[hi]!,
      L = st.cum[hi]! - st.cum[lo]! || 1,
      t = (p - st.cum[lo]!) / L;
    o.x = a[0] + (b[0] - a[0]) * t;
    o.z = a[1] + (b[1] - a[1]) * t;
    o.fx = (b[0] - a[0]) / L;
    o.fz = (b[1] - a[1]) / L;
    return o;
  };
  const drive = streets.filter((s) => s.cls >= 3 && s.L > 120),
    main = drive.filter((s) => s.cls >= 5);
  const walkS = streets.filter((s) => (s.cls >= 3 && s.L > 60) || (s.cls === 0 && s.L > 40));
  const totL = (arr: Street[]) => arr.reduce((s, x) => s + x.L, 0);
  const byLen = (arr: Street[]): Street => {
    const tot = totL(arr);
    let r = rnd() * tot;
    for (const s of arr) {
      r -= s.L;
      if (r <= 0) return s;
    }
    return arr[arr.length - 1]!;
  };
  const NCAR = drive.length ? detail.cars : 0,
    NBUS = main.length ? detail.buses : 0,
    NPARK = 300,
    NPED = walkS.length ? detail.pedestrians : 0;
  const CARC = ['#1D1F23', '#E9E8E4', '#8C9097', '#2C3E59', '#7A1F24', '#3A4A3A', '#B9BDC3', '#14161A'].map(C);
  const lanes: Street[] = [],
    laneOf = new Map<Street, number>();
  const lane = (st: Street): number => {
    let i = laneOf.get(st);
    if (i === undefined) {
      i = lanes.length;
      lanes.push(st);
      laneOf.set(st, i);
    }
    return i;
  };
  const movers: number[] = [],
    carColors: number[] = [],
    busColors: number[] = [];
  const rgb = (list: number[], c: Color) => list.push(c.r, c.g, c.b);
  for (let k = 0; k < NCAR; k++) {
    const st = byLen(drive);
    movers.push(lane(st), rnd() * st.L, rnd() < 0.5 ? 1 : -1, 7 + rnd() * 5, 0, k);
    rgb(carColors, pick(CARC));
  }
  for (let k = 0; k < NBUS; k++) {
    const st = byLen(main);
    movers.push(lane(st), rnd() * st.L, rnd() < 0.5 ? 1 : -1, 7, 1, k);
    rgb(busColors, C(k % 3 ? '#C8102E' : '#1F5AA6'));
  }
  const parked: number[] = [];
  let pc = NCAR;
  const parkS = streets.filter((s) => s.cls >= 3 && s.cls <= 4 && s.L > 40);
  for (let tries = 0; parkS.length && pc < NCAR + NPARK && tries < 4000; tries++) {
    const st = byLen(parkS),
      p = 6 + rnd() * (st.L - 12),
      side = rnd() < 0.5 ? 1 : -1;
    at(st, p, q0);
    const off = st.w / 2 - 1.1,
      x = q0.x - q0.fz * off * side,
      z = q0.z + q0.fx * off * side;
    if (nearSeg(roadGrid, x, z, 6, st) || bldAt(x, z) >= 0 || Math.hypot(x - hx0, z - hz0) < 16) continue;
    parked.push(...tm(x, 0, z, 1, 1, 1, Math.atan2(-q0.fz, q0.fx)).elements);
    rgb(carColors, pick(CARC));
    pc++;
  }
  const peds: number[] = [],
    pedColors: number[] = [];
  const PEDC = ['#1E2228', '#3B4252', '#6B4A3A', '#2F4E5E', '#8A8F98', '#B33A3A', '#D9C7A3', '#25303A'].map(C);
  for (let k = 0; k < NPED; k++) {
    const st = byLen(walkS);
    const p = rnd() * st.L,
      dir = rnd() < 0.5 ? 1 : -1,
      v = 1.1 + rnd() * 0.5;
    const off = st.cls === 0 ? (rnd() - 0.5) * 1.2 : (st.w / 2 + 1.5 + rnd() * 0.8) * (rnd() < 0.5 ? 1 : -1);
    peds.push(lane(st), p, dir, v, off);
    rgb(pedColors, pick(PEDC));
  }
  {
    const laneData: Lane[] = lanes.map((st) => ({
      w: st.w,
      pts: Float64Array.from(st.pts.flat()),
      cum: Float64Array.from(st.cum),
      L: st.L,
    }));
    const msg = {
      type: 'traffic' as const,
      lanes: laneData,
      movers: Float64Array.from(movers),
      cars: NCAR,
      buses: NBUS,
      parkedMax: NPARK,
      parked: Float32Array.from(parked),
      carColors: Float32Array.from(carColors),
      busColors: Float32Array.from(busColors),
      peds: Float64Array.from(peds),
      pedColors: Float32Array.from(pedColors),
    };
    const transfer: Transferable[] = [
      msg.movers.buffer,
      msg.parked.buffer,
      msg.carColors.buffer,
      msg.busColors.buffer,
      msg.peds.buffer,
      msg.pedColors.buffer,
    ];
    for (const l of laneData) transfer.push(l.pts.buffer, l.cum.buffer);
    emit(msg, transfer);
  }
  const sl: number[] = [],
    pl: number[] = [];
  for (const st of streets) {
    if (st.cls >= 3)
      for (let p = 12; p < st.L; p += 30) {
        at(st, p, q0);
        sl.push(q0.x, 7.5, q0.z);
      }
    else if (st.cls === 0)
      for (let p = 10; p < st.L; p += 28) {
        at(st, p, q0);
        pl.push(q0.x - q0.fz * 1.6, 3.8, q0.z + q0.fx * 1.6);
      }
  }
  emitPoints('streetGlow', sl);
  emitPoints('parkGlow', pl);
  const starPts: number[] = [],
    candlePts: number[] = [];
  for (let i = 0; i < spots.length; i += 5) {
    const r = rnd(),
      x = spots[i]!,
      y = spots[i + 1]!,
      z = spots[i + 2]!,
      dx = spots[i + 3]!,
      dz = spots[i + 4]!;
    if (r < 0.16) starPts.push(x, y + 0.35, z);
    else if (r < 0.3)
      for (let c = 0; c < 7; c++) {
        const o = (c - 3) * 0.13;
        candlePts.push(x + dx * o, y - 0.55 + (3 - Math.abs(c - 3)) * 0.05, z + dz * o);
      }
  }
  emitPoints('advStars', starPts);
  emitPoints('advCandles', candlePts);
  emit({ type: 'done', seed: rng.state }, []);
}

/** Where a mover is along its lane: position and direction. Shared with the page. */
export interface LanePoint {
  x: number;
  z: number;
  fx: number;
  fz: number;
}
export function laneAt(st: Lane, p: number, o: LanePoint): LanePoint {
  let lo = 0,
    hi = st.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (st.cum[mid]! <= p) lo = mid;
    else hi = mid;
  }
  const ax = st.pts[lo * 2]!,
    az = st.pts[lo * 2 + 1]!,
    bx = st.pts[hi * 2]!,
    bz = st.pts[hi * 2 + 1]!;
  const L = st.cum[hi]! - st.cum[lo]! || 1,
    t = (p - st.cum[lo]!) / L;
  o.x = ax + (bx - ax) * t;
  o.z = az + (bz - az) * t;
  o.fx = (bx - ax) / L;
  o.fz = (bz - az) / L;
  return o;
}
