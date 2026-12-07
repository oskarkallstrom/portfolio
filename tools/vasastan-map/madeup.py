"""The one made-up street between Gästrikegatan and Hälsingegatan, its lots and the house.

In inspect mode it only measures the blocks between the two streets and prints them.
In build mode it reads the chosen stretch from choice.json (next to this file).
"""
import json
import math
import os
import random

from geo import area, centroid, pip, seg_dist, bbox, r1

HERE = os.path.dirname(os.path.abspath(__file__))
STREET_W = 18.0   # facade to facade
LOT_D = 13.0      # lot depth on both sides
CARRIAGE = 8.0    # cls 3 street drawn 8 m wide


def chains(streets, name):
    return [s['pts'] for s in streets if s['name'] == name and s['cls'] >= 1]


def nearest_on(p, lines):
    best = (1e9, None, None)
    for pts in lines:
        for i in range(len(pts) - 1):
            d, t = seg_dist(p, pts[i], pts[i + 1])
            if d < best[0]:
                a, b = pts[i], pts[i + 1]
                best = (d, (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), (b[0] - a[0], b[1] - a[1]))
    return best


def sample(pts, step):
    out = []
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, int(L / step))
        for k in range(n):
            t = k / n
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    out.append(pts[-1])
    return out


def seg_inter(p, q, a, b):
    """parameter t on p->q where it crosses a->b, or None"""
    rx, rz = q[0] - p[0], q[1] - p[1]
    sx, sz = b[0] - a[0], b[1] - a[1]
    den = rx * sz - rz * sx
    if abs(den) < 1e-9:
        return None
    t = ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / den
    u = ((a[0] - p[0]) * rz - (a[1] - p[1]) * rx) / den
    if 0 <= t <= 1 and 0 <= u <= 1:
        return t
    return None


def line_hits(pts, other):
    """distances along pts where it crosses polyline other"""
    out, acc = [], 0.0
    for i in range(len(pts) - 1):
        p, q = pts[i], pts[i + 1]
        L = math.hypot(q[0] - p[0], q[1] - p[1])
        for j in range(len(other) - 1):
            t = seg_inter(p, q, other[j], other[j + 1])
            if t is not None:
                out.append(acc + t * L)
        acc += L
    return out


def runs(occ):
    first = next((k for k, o in enumerate(occ) if o), None)
    if first is None:
        return None, None, None
    last = max(k for k, o in enumerate(occ) if o)
    k = first
    while k <= last and occ[k]:
        k += 1
    endG = k
    k = last
    while k >= first and occ[k]:
        k -= 1
    startH = k + 1
    return first, last, (endG, startH)


def inspect(blds, streets):
    G = chains(streets, 'Gästrikegatan')
    H = chains(streets, 'Hälsingegatan')
    print('Gästrikegatan chains', len(G), 'Hälsingegatan chains', len(H))
    for nm, cs in (('G', G), ('H', H)):
        for c in cs:
            L = sum(math.hypot(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]) for i in range(len(c) - 1))
            print(' ', nm, 'from', [round(v) for v in c[0]], 'to', [round(v) for v in c[-1]], 'len', round(L), 'pts', len(c))
    others = [s for s in streets if s['name'] not in ('Gästrikegatan', 'Hälsingegatan') and s['name'] and s['cls'] >= 1]
    for nm, cs in (('G', G), ('H', H)):
        for c in cs:
            hits = []
            for s in others:
                for d in line_hits(c, s['pts']):
                    hits.append((round(d), s['name']))
            print('  cross streets along this', nm, 'chain (m from its start):', sorted(set(hits)))
    rows = []
    for c in G:
        acc = 0.0
        for i in range(len(c) - 1):
            a, b = c[i], c[i + 1]
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            n = max(1, int(L / 10))
            for k in range(n):
                p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
                dist_along = acc + L * k / n
                d, q, _ = nearest_on(p, H)
                if q is None or d > 220:
                    continue
                near_b = [bb for bb in blds if seg_dist(bb['c'], p, q)[0] < 90]
                steps = max(2, int(d / 0.5))
                occ = []
                for kk in range(steps + 1):
                    t = kk / steps
                    occ.append(any(pip((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t), bb['outer']) for bb in near_b))
                first, last, gap = runs(occ)
                m = d / steps
                rows.append((dist_along, p, q, d, None if first is None else (first * m, gap[0] * m, gap[1] * m, last * m)))
            acc += L
    for r in rows:
        da, p, q, d, o = r
        if o is None:
            print('  at %4dm G%s H%s  width %5.1f  no buildings on the line' % (da, [round(v) for v in p], [round(v) for v in q], d))
        else:
            print('  at %4dm G%s H%s  width %5.1f  G-front %4.1f..%4.1f  H-front %4.1f..%4.1f  between fronts %5.1f' % (da, [round(v) for v in p], [round(v) for v in q], d, o[0], o[1], o[2], o[3], o[2] - o[1]))
    return rows


def clip_half(r, o, n, keep_ge):
    """Clip ring r to the half-plane dot(p - o, n) >= keep_ge."""
    def val(p):
        return (p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] - keep_ge
    out = []
    for i in range(len(r)):
        cur, prev = r[i], r[i - 1]
        vc, vp = val(cur), val(prev)
        if vc >= 0:
            if vp < 0:
                t = vp / (vp - vc)
                out.append((prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t))
            out.append(cur)
        elif vp >= 0:
            t = vp / (vp - vc)
            out.append((prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t))
    return out


def apply(blds, streets, greens, SW, inspect_only):
    if inspect_only:
        inspect(blds, streets)
        return None, None
    ch = json.load(open(os.path.join(HERE, 'choice.json'), encoding='utf-8'))
    A, B = ch['a'], ch['b']                 # centreline end points (x, z)
    ux, uz = B[0] - A[0], B[1] - A[1]
    L = math.hypot(ux, uz)
    ux, uz = ux / L, uz / L
    nx, nz = -uz, ux                        # one side's normal
    half = STREET_W / 2 + LOT_D             # corridor half width
    ext = ch.get('extend', [0, 0])          # how far the corridor goes past A and B (to clear corner buildings)
    rng = random.Random(1906)

    def along(p):
        return (p[0] - A[0]) * ux + (p[1] - A[1]) * uz

    def side(p):
        return (p[0] - A[0]) * nx + (p[1] - A[1]) * nz

    kept, removed, clipped = [], 0, 0
    for b in blds:
        r = b['outer']
        al = [along(p) for p in r]
        sd = [side(p) for p in r]
        if max(al) < -ext[0] or min(al) > L + ext[1] or max(sd) < -half or min(sd) > half:
            kept.append(b)
            continue
        # inside the corridor: removed; across its edge: the parts outside it are kept (on either side)
        parts = [nr for nr in (clip_half(r, A, (nx, nz), half), clip_half(r, A, (-nx, -nz), half))
                 if len(nr) >= 3 and abs(area(nr)) > 8]
        if not parts:
            removed += 1
            continue
        clipped += 1
        for k, nr in enumerate(parts):
            nb = dict(b)
            nb['outer'] = nr
            nb['holes'] = []
            nb['c'] = centroid(nr)
            nb['a'] = abs(area(nr))
            if k:
                nb['id'] = -100000 - clipped
            kept.append(nb)
    blds[:] = kept

    # lots on both sides: 13 m deep, 14-26 m wide, 5-6 storeys; the house lot (24 m) on the chosen side
    hs, ha = ch['house_side'], ch['house_at']    # side +1/-1, distance along the street of the house centre
    madeup = []
    extra = ch.get('lot_extra', [0, 0])          # lots on side +1 / -1 run this much past B (a slanted end street)
    for s in (1, -1):
        Ls = L + (extra[0] if s == 1 else extra[1])
        cuts = [0.0]
        x = 0.0
        while x < Ls - 1:
            w = 14 + rng.random() * 12
            if s == hs and x < ha - 12 < x + w + 6:
                w = ha - 12 - x
                if w < 6:
                    # merge the sliver into the previous lot
                    cuts.pop()
                    x = cuts[-1] if cuts else 0.0
                    w = ha - 12 - x
                cuts.append(x + w)
                cuts.append(ha + 12)
                x = ha + 12
                continue
            if Ls - (x + w) < 10:
                w = Ls - x
            x += w
            cuts.append(min(x, Ls))
        cuts = sorted(set(round(c, 2) for c in cuts))
        for i in range(len(cuts) - 1):
            a0, a1 = cuts[i], cuts[i + 1]
            if a1 - a0 < 3:
                continue
            is_house = s == hs and abs((a0 + a1) / 2 - ha) < 1
            if is_house:
                continue
            o0, o1 = STREET_W / 2, STREET_W / 2 + LOT_D
            P = lambda a, o: (A[0] + ux * a + nx * o * s, A[1] + uz * a + nz * o * s)
            ring = [P(a0, o0), P(a1, o0), P(a1, o1), P(a0, o1)]
            lv = 5 if rng.random() < 0.4 else 6
            h = lv * 3.4 + (0.6 if lv == 6 else 0.0) + rng.choice([0.0, 0.0, 0.4, 0.8])
            madeup.append({'id': -len(madeup) - 1, 'outer': ring, 'holes': [], 'h': h, 'mh': 0.0, 'src': 'madeup',
                           't': {'building': 'apartments'}, 'a': abs(area(ring)), 'c': centroid(ring), 'madeup': True,
                           'church': False, 'flat': False, 'dome': False, 'cone': False})
    blds.extend(madeup)

    # the street itself
    streets.append({'name': 'made-up', 'cls': 3, 'pts': [(A[0] - ux * ext[0], A[1] - uz * ext[0]), (B[0] + ux * ext[1], B[1] + uz * ext[1])]})

    # the house: facade centre on the street edge, outward normal towards the street
    F = (A[0] + ux * ha + nx * (STREET_W / 2) * hs, A[1] + uz * ha + nz * (STREET_W / 2) * hs)
    N = (-nx * hs, -nz * hs)
    house = {'c': [r1(F[0]), r1(F[1])], 'n': [round(N[0], 4), round(N[1], 4)], 'w': 24, 'd': LOT_D, 'storeys': 6, 'window_storey': 4}
    info = {'a': [r1(A[0]), r1(A[1])], 'b': [r1(B[0]), r1(B[1])], 'width': STREET_W, 'lot': LOT_D,
            'removed': removed, 'clipped': clipped, 'lots': len(madeup)}
    print('made-up street', info)
    return house, info
