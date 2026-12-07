"""Small geometry helpers (no external deps beyond the stdlib)."""
import math

S, W, N, E = 59.336, 18.028, 59.354, 18.068
LAT0, LON0 = (S + N) / 2, (W + E) / 2
_phi = math.radians(LAT0)
MLAT = 111132.954 - 559.822 * math.cos(2 * _phi) + 1.175 * math.cos(4 * _phi)
MLON = 111412.84 * math.cos(_phi) - 93.5 * math.cos(3 * _phi) + 0.118 * math.cos(5 * _phi)


def proj(lat, lon):
    """Local metres around the bbox centre: x east, z south."""
    return ((lon - LON0) * MLON, -(lat - LAT0) * MLAT)


XMIN, ZMIN = proj(N, W)
XMAX, ZMAX = proj(S, E)


def area(r):
    a = 0.0
    n = len(r)
    for i in range(n):
        x0, z0 = r[i]
        x1, z1 = r[(i + 1) % n]
        a += x0 * z1 - x1 * z0
    return a / 2


def centroid(r):
    a = area(r)
    if abs(a) < 1e-9:
        xs = [p[0] for p in r]
        zs = [p[1] for p in r]
        return (sum(xs) / len(xs), sum(zs) / len(zs))
    cx = cz = 0.0
    n = len(r)
    for i in range(n):
        x0, z0 = r[i]
        x1, z1 = r[(i + 1) % n]
        c = x0 * z1 - x1 * z0
        cx += (x0 + x1) * c
        cz += (z0 + z1) * c
    return (cx / (6 * a), cz / (6 * a))


def pip(pt, r):
    x, z = pt
    inside = False
    n = len(r)
    j = n - 1
    for i in range(n):
        xi, zi = r[i]
        xj, zj = r[j]
        if (zi > z) != (zj > z):
            xc = xi + (z - zi) * (xj - xi) / (zj - zi)
            if x < xc:
                inside = not inside
        j = i
    return inside


def seg_dist(p, a, b):
    ax, az = a
    bx, bz = b
    px, pz = p
    dx, dz = bx - ax, bz - az
    L2 = dx * dx + dz * dz
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / L2))
    qx, qz = ax + dx * t, az + dz * t
    return math.hypot(px - qx, pz - qz), t


def dp(pts, tol):
    """Douglas-Peucker on an open polyline."""
    if len(pts) < 3:
        return list(pts)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        best, bi = -1, -1
        for k in range(i + 1, j):
            d, _ = seg_dist(pts[k], pts[i], pts[j])
            if d > best:
                best, bi = d, k
        if best > tol:
            keep[bi] = True
            stack.append((i, bi))
            stack.append((bi, j))
    return [p for p, k in zip(pts, keep) if k]


def simplify_ring(r, tol):
    if len(r) > 1 and r[0] == r[-1]:
        r = r[:-1]
    if len(r) < 4:
        return r
    # split at the vertex farthest from r[0]
    far = max(range(len(r)), key=lambda k: (r[k][0] - r[0][0]) ** 2 + (r[k][1] - r[0][1]) ** 2)
    a = dp(r[: far + 1], tol)
    b = dp(r[far:] + [r[0]], tol)
    out = a[:-1] + b[:-1]
    # drop collinear/duplicate leftovers
    clean = []
    for p in out:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 0.05:
            clean.append(p)
    if len(clean) > 2 and math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) < 0.05:
        clean.pop()
    return clean


def clip_poly(r, xmin, zmin, xmax, zmax):
    """Sutherland-Hodgman against an axis-aligned rectangle."""
    def clip(pts, inside, inter):
        out = []
        n = len(pts)
        for i in range(n):
            cur, prev = pts[i], pts[i - 1]
            ci, pi_ = inside(cur), inside(prev)
            if ci:
                if not pi_:
                    out.append(inter(prev, cur))
                out.append(cur)
            elif pi_:
                out.append(inter(prev, cur))
        return out

    def ix(x):
        return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))

    def iz(z):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]), z)

    pts = list(r)
    for inside, inter in ((lambda p: p[0] >= xmin, ix(xmin)), (lambda p: p[0] <= xmax, ix(xmax)),
                          (lambda p: p[1] >= zmin, iz(zmin)), (lambda p: p[1] <= zmax, iz(zmax))):
        if not pts:
            break
        pts = clip(pts, inside, inter)
    return pts


def clip_line(pts, xmin, zmin, xmax, zmax):
    """Liang-Barsky per segment; returns a list of polylines inside the rectangle."""
    out, cur = [], []
    for i in range(len(pts) - 1):
        (x0, z0), (x1, z1) = pts[i], pts[i + 1]
        dx, dz = x1 - x0, z1 - z0
        t0, t1 = 0.0, 1.0
        ok = True
        for p, q in ((-dx, x0 - xmin), (dx, xmax - x0), (-dz, z0 - zmin), (dz, zmax - z0)):
            if p == 0:
                if q < 0:
                    ok = False
                    break
            else:
                t = q / p
                if p < 0:
                    t0 = max(t0, t)
                else:
                    t1 = min(t1, t)
        if not ok or t0 > t1:
            if len(cur) > 1:
                out.append(cur)
            cur = []
            continue
        a = (x0 + dx * t0, z0 + dz * t0)
        b = (x0 + dx * t1, z0 + dz * t1)
        if not cur:
            cur = [a]
        elif math.hypot(cur[-1][0] - a[0], cur[-1][1] - a[1]) > 0.01:
            if len(cur) > 1:
                out.append(cur)
            cur = [a]
        cur.append(b)
        if t1 < 1.0:
            if len(cur) > 1:
                out.append(cur)
            cur = []
    if len(cur) > 1:
        out.append(cur)
    return out


def r1(v):
    return round(v * 10) / 10


class Grid:
    """Uniform grid for quick neighbour lookups of items with bounding boxes."""

    def __init__(self, cell=40.0):
        self.c = cell
        self.d = {}

    def add(self, item, x0, z0, x1, z1):
        c = self.c
        for i in range(int(math.floor(x0 / c)), int(math.floor(x1 / c)) + 1):
            for j in range(int(math.floor(z0 / c)), int(math.floor(z1 / c)) + 1):
                self.d.setdefault((i, j), []).append(item)

    def near(self, x, z, r=0.0):
        c = self.c
        seen = set()
        out = []
        for i in range(int(math.floor((x - r) / c)), int(math.floor((x + r) / c)) + 1):
            for j in range(int(math.floor((z - r) / c)), int(math.floor((z + r) / c)) + 1):
                for it in self.d.get((i, j), ()):
                    if id(it) not in seen:
                        seen.add(id(it))
                        out.append(it)
        return out


def bbox(r):
    xs = [p[0] for p in r]
    zs = [p[1] for p in r]
    return min(xs), min(zs), max(xs), max(zs)
