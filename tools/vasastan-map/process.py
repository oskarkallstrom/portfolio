"""Turn the downloaded Overpass JSON (data only) into compact scene JSON.

usage: python3 -I process.py <download dir> <out.json> [inspect]
"""
import json
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import (proj, area, centroid, pip, seg_dist, simplify_ring, clip_poly, clip_line, r1, Grid, bbox,
                 XMIN, ZMIN, XMAX, ZMAX)
import madeup

DL, OUT = sys.argv[1], sys.argv[2]
INSPECT = len(sys.argv) > 3 and sys.argv[3] == 'inspect'

# every map file in the download folder (the split pieces and/or one combined export), merged by OSM id
els = {}
for fn in sorted(os.listdir(DL)):
    if fn == 'lm.json' or not fn.endswith(('.json', '.txt')):
        continue
    try:
        d = json.load(open(os.path.join(DL, fn), encoding='utf-8'))
    except ValueError:
        continue
    if not isinstance(d, dict) or not isinstance(d.get('elements'), list):
        continue
    for e in d['elements']:
        if isinstance(e, dict) and e.get('type') in ('node', 'way', 'relation') and isinstance(e.get('id'), int):
            els[(e['type'], e['id'])] = e
    print('read', fn, len(d['elements']), 'elements')
lm_els = json.load(open(os.path.join(DL, 'lm.json'), encoding='utf-8'))['elements']


def num(v):
    m = re.match(r'\s*(-?[0-9]+(?:[.,][0-9]+)?)', v or '')
    return float(m.group(1).replace(',', '.')) if m else None


def way_pts(e):
    return [proj(g['lat'], g['lon']) for g in e.get('geometry', []) if g]


def near(a, b, tol=0.3):
    return abs(a[0] - b[0]) < tol and abs(a[1] - b[1]) < tol


def assemble(lines):
    segs = [list(l) for l in lines if len(l) > 1]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while not near(cur[0], cur[-1]) and changed:
            changed = False
            for i, s in enumerate(segs):
                if near(cur[-1], s[0]):
                    cur = cur + s[1:]
                elif near(cur[-1], s[-1]):
                    cur = cur + s[::-1][1:]
                elif near(cur[0], s[-1]):
                    cur = s[:-1] + cur
                elif near(cur[0], s[0]):
                    cur = s[::-1][:-1] + cur
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if near(cur[0], cur[-1]) and len(cur) > 3:
            rings.append(cur[:-1])
    return rings


def polys_of(e):
    """[(outer, [holes])] for a closed way or a multipolygon relation."""
    if e['type'] == 'way':
        pts = way_pts(e)
        if len(pts) > 3 and near(pts[0], pts[-1]):
            return [(pts[:-1], [])]
        return []
    outers = assemble([way_pts(m) for m in e.get('members', []) if m.get('type') == 'way' and m.get('role') in ('outer', '')])
    inners = assemble([way_pts(m) for m in e.get('members', []) if m.get('type') == 'way' and m.get('role') == 'inner'])
    out = []
    for o in outers:
        hs = [h for h in inners if pip(centroid(h), o)]
        out.append((o, hs))
    return out


def ccw(r, want=True):
    a = area(r)
    return r if (a > 0) == want else r[::-1]


def rnd_ring(r):
    return [v for p in r for v in (r1(p[0]), r1(p[1]))]


def in_box(p, m=0):
    return XMIN - m <= p[0] <= XMAX + m and ZMIN - m <= p[1] <= ZMAX + m


# ---------------------------------------------------------------- buildings
SMALL = {'shed', 'kiosk', 'garage', 'garages', 'hut', 'toilets', 'service', 'carport', 'bunker', 'transformer_tower',
         'container', 'cabin', 'gazebo', 'pavilion', 'shelter', 'greenhouse'}
SKIP_B = {'no', 'roof', 'construction_site', 'ruins', 'collapsed', 'demolished'}
CHURCH = {'church', 'cathedral', 'chapel', 'basilica'}


def height_of(t, a, eid):
    h = num(t.get('height'))
    src = 'height'
    if h is None:
        lv = num(t.get('building:levels'))
        if lv is not None and lv > 0:
            h = lv * 3.4
            src = 'levels'
    if h is None:
        if t.get('building') in SMALL or a < 50:
            h, src = 3.4, 'small'
        else:
            h, src = (5 if eid % 2 else 6) * 3.4, 'default'
    mh = num(t.get('min_height'))
    if mh is None:
        ml = num(t.get('building:min_level'))
        mh = ml * 3.4 if ml else 0.0
    return h, mh, src


outlines, parts = [], []
stats = {'height': 0, 'levels': 0, 'small': 0, 'default': 0}
for (typ, eid), e in els.items():
    t = e.get('tags', {})
    isb = 'building' in t and t.get('building') not in SKIP_B
    isp = 'building:part' in t and t.get('building:part') not in ('no',)
    if not (isb or isp):
        continue
    if num(t.get('layer')) is not None and num(t.get('layer')) < 0:
        continue
    if t.get('location') in ('underground',) or t.get('building') == 'underground':
        continue
    for outer, holes in polys_of(e):
        a = abs(area(outer))
        if a < 4:
            continue
        c = centroid(outer)
        if not in_box(c):
            continue
        h, mh, src = height_of(t, a, eid)
        if h <= mh + 0.5:
            continue
        rec = {'id': eid, 'outer': outer, 'holes': holes, 'h': h, 'mh': mh, 'src': src, 't': t, 'a': a, 'c': c}
        (parts if isp and not isb else outlines).append(rec)
        if not (isp and not isb):
            stats[src] += 1

# parts replace their outline when they cover most of it; otherwise only taller parts are kept
pg = Grid(60)
for p in parts:
    pg.add(p, *bbox(p['outer']))
keep_parts = set()
drop_outline = set()
for o in outlines:
    inside = [p for p in pg.near(o['c'][0], o['c'][1], 200) if pip(p['c'], o['outer'])]
    if not inside:
        continue
    cover = sum(p['a'] for p in inside)
    if cover >= 0.6 * o['a']:
        drop_outline.add(id(o))
        keep_parts.update(id(p) for p in inside)
    else:
        keep_parts.update(id(p) for p in inside if p['h'] > o['h'] + 0.5)
    for p in inside:
        p['parent'] = o
for p in parts:
    if 'parent' not in p:
        keep_parts.add(id(p))
blds = [o for o in outlines if id(o) not in drop_outline] + [p for p in parts if id(p) in keep_parts]
for b in blds:
    pt = b.get('parent', b)['t']
    t = b['t']
    b['church'] = t.get('building') in CHURCH or pt.get('building') in CHURCH or t.get('amenity') == 'place_of_worship' or pt.get('amenity') == 'place_of_worship'
    rs = t.get('roof:shape', '')
    b['flat'] = rs == 'flat' or (b['h'] > 34 and rs == '')
    b['dome'] = rs in ('dome', 'onion', 'round')
    b['cone'] = rs in ('pyramidal', 'cone', 'conical')

# ---------------------------------------------------------------- streets
CLS = {'footway': 0, 'path': 0, 'cycleway': 0, 'bridleway': 0, 'steps': 0, 'track': 0, 'pedestrian': 1, 'service': 2,
       'residential': 3, 'unclassified': 3, 'living_street': 3, 'tertiary': 4, 'tertiary_link': 4, 'secondary': 5,
       'secondary_link': 5, 'primary': 6, 'primary_link': 6, 'trunk': 6, 'trunk_link': 6}
SW = [2.5, 8.0, 4.5, 8.0, 10.0, 12.0, 15.0]
raw_streets, paved = [], []
for (typ, eid), e in els.items():
    t = e.get('tags', {})
    if typ != 'way' or 'highway' not in t:
        continue
    hw = t['highway']
    if hw not in CLS:
        continue
    if t.get('tunnel') not in (None, 'no') or t.get('covered') not in (None, 'no') or t.get('indoor') not in (None, 'no'):
        continue
    if num(t.get('layer')) is not None and num(t.get('layer')) < 0:
        continue
    if t.get('footway') in ('sidewalk', 'crossing', 'traffic_island') or t.get('cycleway') in ('crossing',):
        continue
    if t.get('area') == 'yes' or (hw == 'pedestrian' and t.get('area') != 'no' and len(e.get('geometry', [])) > 3 and near(way_pts(e)[0], way_pts(e)[-1]) and t.get('area') == 'yes'):
        for outer, _ in polys_of(e):
            paved.append({'name': t.get('name', ''), 'r': outer})
        continue
    pts = way_pts(e)
    if len(pts) < 2:
        continue
    raw_streets.append({'name': t.get('name', ''), 'cls': CLS[hw], 'pts': pts, 'id': eid, 'bridge': t.get('bridge') not in (None, 'no')})

# green and water
GK = {'park': 0, 'grass': 0, 'village_green': 0, 'recreation_ground': 0, 'meadow': 0, 'grassland': 0, 'garden': 1,
      'playground': 2, 'pitch': 3, 'wood': 4, 'forest': 4, 'scrub': 4, 'cemetery': 1}
greens, waters, squares = [], [], []
for (typ, eid), e in els.items():
    t = e.get('tags', {})
    kind = None
    for k in ('leisure', 'landuse', 'natural'):
        if t.get(k) in GK and not (k == 'natural' and t.get(k) == 'water'):
            kind = GK[t[k]]
            break
    if kind is not None:
        for outer, holes in polys_of(e):
            greens.append({'k': kind, 'r': outer, 'holes': holes, 'name': t.get('name', ''), 'tag': t.get('leisure') or t.get('landuse') or t.get('natural')})
    if t.get('natural') == 'water' or 'water' in t and t.get('natural') in (None, 'water'):
        for outer, holes in polys_of(e):
            waters.append({'r': outer, 'holes': holes, 'name': t.get('name', '')})
    if t.get('waterway') in ('canal', 'river') and typ == 'way':
        pts = way_pts(e)
        if len(pts) > 1 and not near(pts[0], pts[-1]):
            waters.append({'line': pts, 'w': num(t.get('width')) or 20.0, 'name': t.get('name', '')})
    if t.get('place') == 'square':
        for outer, _ in polys_of(e):
            squares.append({'name': t.get('name', ''), 'r': outer})

if INSPECT:
    print('elements', len(els), 'outlines', len(outlines), 'parts', len(parts), 'kept', len(blds), stats)
    names = {}
    for s in raw_streets:
        names.setdefault(s['name'], [0, set()])
        names[s['name']][0] += 1
        names[s['name']][1].add(s['cls'])
    for n in sorted(names):
        print(repr(n), names[n][0], sorted(names[n][1]))
    print('greens', len(greens), 'waters', len(waters), 'squares', len(squares), 'paved', len(paved))
    for g in greens:
        if g['name']:
            print('green', g['name'], g['tag'], round(abs(area(g['r']))), [round(v) for v in centroid(g['r'])])
    for w in waters:
        print('water', w.get('name'), 'line' if 'line' in w else round(abs(area(w['r']))))
    for s in squares + paved:
        print('paved', s['name'], round(abs(area(s['r']))), [round(v) for v in centroid(s['r'])])
    for b in blds:
        if b['church'] or b['h'] > 34 or b['t'].get('name'):
            print('bld', b['t'].get('name', ''), b['t'].get('building', b['t'].get('building:part')), round(b['h'], 1), b['mh'], b['t'].get('roof:shape', ''), [round(v) for v in b['c']], round(b['a']))
    tagkeys = {}
    for b in blds:
        for k in b['t']:
            tagkeys[k] = tagkeys.get(k, 0) + 1
    print(sorted(tagkeys.items(), key=lambda kv: -kv[1])[:60])
    for e in lm_els:
        t = e.get('tags', {})
        c = e.get('center') or e
        print('lm', e['type'], t.get('name'), t.get('amenity') or t.get('railway') or t.get('place') or t.get('public_transport'), [round(v) for v in proj(c['lat'], c['lon'])])


# ---------------------------------------------------------------- merge street chains
def merge_chains(items):
    out = []
    groups = {}
    for s in items:
        groups.setdefault((s['name'], s['cls']), []).append(list(s['pts']))
    for (name, cls), lines in groups.items():
        lines = [l for l in lines]
        while lines:
            cur = lines.pop(0)
            changed = True
            while changed:
                changed = False
                for i, l in enumerate(lines):
                    if near(cur[-1], l[0], 0.5):
                        cur = cur + l[1:]
                    elif near(cur[-1], l[-1], 0.5):
                        cur = cur + l[::-1][1:]
                    elif near(cur[0], l[-1], 0.5):
                        cur = l[:-1] + cur
                    elif near(cur[0], l[0], 0.5):
                        cur = l[::-1][:-1] + cur
                    else:
                        continue
                    lines.pop(i)
                    changed = True
                    break
            out.append({'name': name, 'cls': cls, 'pts': cur})
    return out


streets = merge_chains(raw_streets)

# unnamed footways only where they run through green areas (park paths)
gg = Grid(80)
for g in greens:
    gg.add(g, *bbox(g['r']))


def in_green(p):
    return any(pip(p, g['r']) for g in gg.near(p[0], p[1]))


def keep_street(s):
    if s['name']:
        return True
    if s['cls'] == 0:
        pts = s['pts']
        mids = [((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2) for i in range(len(pts) - 1)]
        return sum(1 for m in mids if in_green(m)) >= max(1, len(mids) // 2)
    return s['cls'] >= 3


streets = [s for s in streets if keep_street(s)]

# ---------------------------------------------------------------- the made-up street (edits buildings and streets)
house, madeup_info = madeup.apply(blds, streets, greens, SW, INSPECT)

# ---------------------------------------------------------------- street-facing edges (for awnings, balconies, window decor)
bg = Grid(50)
for b in blds:
    b['outer'] = ccw(simplify_ring(b['outer'], 0.25))
    b['holes'] = [ccw(simplify_ring(h, 0.25), False) for h in b['holes']]
    b['holes'] = [h for h in b['holes'] if len(h) >= 3]
    if len(b['outer']) >= 3:
        bg.add(b, *bbox(b['outer']))
blds = [b for b in blds if len(b['outer']) >= 3]
sg = Grid(50)
for s in streets:
    if s['cls'] >= 1:
        for i in range(len(s['pts']) - 1):
            a, c = s['pts'][i], s['pts'][i + 1]
            sg.add((a, c, SW[s['cls']]), min(a[0], c[0]), min(a[1], c[1]), max(a[0], c[0]), max(a[1], c[1]))


def street_mask(b):
    r = b['outer']
    m = 0
    for i in range(min(len(r), 30)):
        a, c = r[i], r[(i + 1) % len(r)]
        L = math.hypot(c[0] - a[0], c[1] - a[1])
        if L < 3:
            continue
        # outward normal for a ccw ring (x east, z south; ccw in x-z means positive shoelace)
        nx, nz = (c[1] - a[1]) / L, -(c[0] - a[0]) / L
        mx, mz = (a[0] + c[0]) / 2 + nx * 3.5, (a[1] + c[1]) / 2 + nz * 3.5
        if any(o is not b and o['mh'] < 3 and pip((mx, mz), o['outer']) for o in bg.near(mx, mz)):
            continue
        best = 1e9
        for sa, sc, w in sg.near(mx, mz, 30):
            d, _ = seg_dist((mx, mz), sa, sc)
            best = min(best, d - w / 2)
        if best < 11:
            m |= 1 << i
    return m


for b in blds:
    b['e'] = street_mask(b) if b['mh'] < 3 else 0


# ---------------------------------------------------------------- output
def clip_ring(r):
    c = clip_poly(r, XMIN, ZMIN, XMAX, ZMAX)
    return simplify_ring(c, 0.4) if len(c) >= 3 else []


out_b = []
for b in blds:
    f = (1 if b['church'] else 0) | (2 if b.get('madeup') else 0) | (8 if b['flat'] else 0) | (16 if b['dome'] else 0) | (32 if b['cone'] else 0)
    rec = [r1(b['h']), r1(b['mh']), f, b['e'], rnd_ring(b['outer'])]
    if b['holes']:
        rec.append([rnd_ring(h) for h in b['holes']])
    out_b.append(rec)

out_s = []
for s in streets:
    for part in clip_line(s['pts'], XMIN, ZMIN, XMAX, ZMAX):
        part = [p for p in part]
        simp = []
        from geo import dp
        simp = dp(part, 0.4)
        if len(simp) >= 2 and sum(math.hypot(simp[i + 1][0] - simp[i][0], simp[i + 1][1] - simp[i][1]) for i in range(len(simp) - 1)) > 4:
            out_s.append([s['name'], s['cls'], rnd_ring(simp)])

out_g = []
for g in greens:
    r = clip_ring(ccw(g['r']))
    if len(r) >= 3 and abs(area(r)) > 20:
        rec = [g['k'], rnd_ring(r)]
        hs = [rnd_ring(ccw(simplify_ring(h, 0.4), False)) for h in g['holes'] if abs(area(h)) > 20]
        if hs:
            rec.append(hs)
        out_g.append(rec)

out_w = []
for w in waters:
    if 'line' in w:
        for part in clip_line(w['line'], XMIN, ZMIN, XMAX, ZMAX):
            out_w.append([1, r1(w['w']), rnd_ring(part)])
    else:
        r = clip_ring(ccw(w['r']))
        if len(r) >= 3:
            out_w.append([0, 0, rnd_ring(r)])

out_p = []
for p in paved + squares:
    r = clip_ring(ccw(p['r']))
    if len(r) >= 3 and abs(area(r)) > 30:
        out_p.append(rnd_ring(r))

# landmarks: positions from the data itself
lms = {}


def setlm(key, p):
    if p and key not in lms:
        lms[key] = [r1(p[0]), r1(p[1])]


for g in greens:
    if g['name'] in ('Vasaparken', 'Observatorielunden', 'Bellevueparken', 'Vanadislunden'):
        if abs(area(g['r'])) > 2000:
            setlm(g['name'], centroid(g['r']))
for e in lm_els:
    t = e.get('tags', {})
    c = e.get('center') or e
    n = t.get('name', '')
    if n in ('Odenplan', 'Sankt Eriksplan', 'S:t Eriksplan', 'Gustav Vasa kyrka', 'Gustav Vasa församling'):
        setlm(n, proj(c['lat'], c['lon']))
for b in blds:
    n = b['t'].get('name', '')
    if n and (b['church'] or n in ('Stockholms stadsbibliotek', 'Stadsbiblioteket')):
        setlm(n, b['c'])

# a tower crane (present-day life, made up): an open spot near the Hagastaden building sites in the north-west
def open_spot(x0, z0):
    for k in range(4000):
        a = k * 2.399963
        d = math.sqrt(k) * 4
        x, z = x0 + math.cos(a) * d, z0 + math.sin(a) * d
        if not in_box((x, z), -40):
            continue
        if any(pip((x + dx, z + dz), b['outer']) for b in bg.near(x, z, 20) for dx, dz in ((0, 0), (8, 0), (-8, 0), (0, 8), (0, -8))):
            continue
        if any(seg_dist((x, z), sa, sc)[0] < w / 2 + 4 for sa, sc, w in sg.near(x, z, 30)):
            continue
        return (x, z)
    return None


hag = proj(59.3482, 18.0345)
cr = open_spot(*hag)
if cr:
    lms['crane'] = [r1(cr[0]), r1(cr[1])]

doc = {
    'v': 1,
    'note': 'Map data (c) OpenStreetMap contributors (https://www.openstreetmap.org/copyright). This file is a derivative database available under the Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). Projected to local metres around 59.345N 18.048E: x east, z south. Includes one made-up street with made-up buildings (flag 2).',
    'o': [59.345, 18.048],
    'ext': [r1(XMIN), r1(ZMIN), r1(XMAX), r1(ZMAX)],
    'sw': SW,
    'b': out_b,
    's': out_s,
    'g': out_g,
    'w': out_w,
    'p': out_p,
    'lm': lms,
    'mu': madeup_info,
    'house': house,
}
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
print('wrote', OUT, os.path.getsize(OUT), 'bytes;', len(out_b), 'buildings', len(out_s), 'streets', len(out_g), 'greens', len(out_w), 'water', len(out_p), 'paved')
