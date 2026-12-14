"""Where the asphalt ends and the pavement begins.

Open data gives road centre lines, not kerbs. This module turns centre lines (each with
a half width) into the outline of the carriageway: a distance field on a grid, its zero
contour, and the pavement polygons that are left over. A site may add a hand-traced
outline for the part that matters most (traced from the city orthophoto); inside its
zone the trace replaces the centre-line estimate, with a blend at the rim.

Pure Python on purpose: no dependencies beyond the standard library.
"""
import math

FAR = 9.0  # field value for "nowhere near a road"


def _seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def _inside(px, py, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % n]
        if (ay > py) != (by > py) and px < ax + (py - ay) * (bx - ax) / (by - ay):
            inside = not inside
    return inside


def _signed(px, py, poly):
    """Distance to a polygon's edge, negative inside."""
    n = len(poly)
    d = min(_seg_dist(px, py, poly[i][0], poly[i][1], poly[(i + 1) % n][0], poly[(i + 1) % n][1]) for i in range(n))
    return -d if _inside(px, py, poly) else d


def _area(pts):
    return 0.5 * sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                     for i in range(len(pts)))


class Surface:
    def __init__(self, extent, cell=0.5):
        self.g = extent
        self.cell = cell
        self.n = int(round(2 * extent / cell)) + 1
        self.f = [FAR] * (self.n * self.n)

    # ----- grid helpers -----
    def _ix(self, v):
        return int(math.floor((v + self.g) / self.cell))

    def _window(self, x0, y0, x1, y1):
        n = self.n
        return (max(1, self._ix(x0)), max(1, self._ix(y0)), min(n - 2, self._ix(x1) + 1), min(n - 2, self._ix(y1) + 1))

    def _xy(self, ix, iy):
        return (ix * self.cell - self.g, iy * self.cell - self.g)

    # ----- building the field -----
    def add_strip(self, line, half):
        """A road: everything within `half` metres of the polyline."""
        reach = half + 2.5
        f, n = self.f, self.n
        for i in range(len(line) - 1):
            (ax, ay), (bx, by) = line[i], line[i + 1]
            pieces = max(1, int(math.ceil(math.hypot(bx - ax, by - ay) / 8.0)))
            for k in range(pieces):
                x0, y0 = ax + (bx - ax) * k / pieces, ay + (by - ay) * k / pieces
                x1, y1 = ax + (bx - ax) * (k + 1) / pieces, ay + (by - ay) * (k + 1) / pieces
                wx0, wy0, wx1, wy1 = self._window(min(x0, x1) - reach, min(y0, y1) - reach,
                                                  max(x0, x1) + reach, max(y0, y1) + reach)
                for iy in range(wy0, wy1 + 1):
                    py = iy * self.cell - self.g
                    row = iy * n
                    for ix in range(wx0, wx1 + 1):
                        d = _seg_dist(ix * self.cell - self.g, py, x0, y0, x1, y1) - half
                        if d < f[row + ix]:
                            f[row + ix] = d

    def add_disc(self, x, y, r):
        wx0, wy0, wx1, wy1 = self._window(x - r - 2.5, y - r - 2.5, x + r + 2.5, y + r + 2.5)
        for iy in range(wy0, wy1 + 1):
            for ix in range(wx0, wx1 + 1):
                px, py = self._xy(ix, iy)
                d = math.hypot(px - x, py - y) - r
                if d < self.f[iy * self.n + ix]:
                    self.f[iy * self.n + ix] = d

    def close(self, c):
        """Fill gaps narrower than 2c (slivers between paired one-way lines) and soften inside corners.

        Grow the carriageway by c, then shrink it by c: the field inside the grown shape becomes
        c minus the distance to the grown shape's edge.
        """
        f, n = self.f, self.n
        edge = [FAR] * (n * n)
        reach = c + 1.5
        for loop in self.loops(c):
            loop = simplify_loop(loop, 0.04)
            for i in range(len(loop)):
                (ax, ay), (bx, by) = loop[i], loop[(i + 1) % len(loop)]
                pieces = max(1, int(math.ceil(math.hypot(bx - ax, by - ay) / 8.0)))
                for k in range(pieces):
                    x0, y0 = ax + (bx - ax) * k / pieces, ay + (by - ay) * k / pieces
                    x1, y1 = ax + (bx - ax) * (k + 1) / pieces, ay + (by - ay) * (k + 1) / pieces
                    wx0, wy0, wx1, wy1 = self._window(min(x0, x1) - reach, min(y0, y1) - reach,
                                                      max(x0, x1) + reach, max(y0, y1) + reach)
                    for iy in range(wy0, wy1 + 1):
                        py = iy * self.cell - self.g
                        row = iy * n
                        for ix in range(wx0, wx1 + 1):
                            d = _seg_dist(ix * self.cell - self.g, py, x0, y0, x1, y1)
                            if d < edge[row + ix]:
                                edge[row + ix] = d
        for i in range(n * n):
            if f[i] < c:
                f[i] = c - edge[i]

    def set_core(self, poly, zone):
        """Hand-traced carriageway: authoritative within r0 of the zone centre, blended out to r1."""
        cx, cy, r0, r1 = zone
        wx0, wy0, wx1, wy1 = self._window(cx - r1, cy - r1, cx + r1, cy + r1)
        for iy in range(wy0, wy1 + 1):
            for ix in range(wx0, wx1 + 1):
                px, py = self._xy(ix, iy)
                r = math.hypot(px - cx, py - cy)
                if r >= r1:
                    continue
                d = max(-FAR, min(FAR, _signed(px, py, poly)))
                t = 0.0 if r <= r0 else (r - r0) / (r1 - r0)
                t = t * t * (3 - 2 * t)
                i = iy * self.n + ix
                self.f[i] = d * (1 - t) + self.f[i] * t

    def keep_clear(self, poly, margin):
        """No carriageway inside a building or within `margin` of its walls."""
        xs = [p[0] for p in poly]
        ys = [p[1] for p in poly]
        wx0, wy0, wx1, wy1 = self._window(min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin)
        for iy in range(wy0, wy1 + 1):
            for ix in range(wx0, wx1 + 1):
                i = iy * self.n + ix
                if self.f[i] >= margin:
                    continue
                px, py = self._xy(ix, iy)
                need = margin - _signed(px, py, poly)
                if need > self.f[i]:
                    self.f[i] = min(FAR, need)

    # ----- reading the field -----
    def value(self, x, y):
        """Metres to the kerb: negative on the carriageway, positive on the pavement."""
        u = (x + self.g) / self.cell
        v = (y + self.g) / self.cell
        ix, iy = int(math.floor(u)), int(math.floor(v))
        if ix < 0 or iy < 0 or ix >= self.n - 1 or iy >= self.n - 1:
            return FAR
        a, b = u - ix, v - iy
        f, n = self.f, self.n
        return ((f[iy * n + ix] * (1 - a) + f[iy * n + ix + 1] * a) * (1 - b)
                + (f[(iy + 1) * n + ix] * (1 - a) + f[(iy + 1) * n + ix + 1] * a) * b)

    def to_pavement(self, p, margin, reach=9.0):
        """Nearest spot at least `margin` metres behind the kerb, or None if there is none close by."""
        if self.value(p[0], p[1]) >= margin:
            return p
        best, best_d = None, reach
        wx0, wy0, wx1, wy1 = self._window(p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach)
        for iy in range(wy0, wy1 + 1):
            for ix in range(wx0, wx1 + 1):
                if self.f[iy * self.n + ix] < margin + 0.15:
                    continue
                px, py = self._xy(ix, iy)
                d = math.hypot(px - p[0], py - p[1])
                if d < best_d:
                    best, best_d = (px, py), d
        return best

    # ----- contour -----
    def loops(self, level=0.0):
        """Closed kerb lines: the contour of the field at `level` (marching squares)."""
        n, c, g = self.n, self.cell, self.g
        # The rim counts as pavement so every contour closes.
        for k in range(n):
            self.f[k] = self.f[(n - 1) * n + k] = self.f[k * n] = self.f[k * n + n - 1] = FAR
        f = self.f if level == 0 else [v - level for v in self.f]

        points = {}  # crossing on a grid edge -> coordinates
        links = {}   # crossing -> the crossings it is joined to

        def cross(key):
            if key not in points:
                kind, ix, iy = key
                a = f[iy * n + ix]
                b = f[iy * n + ix + 1] if kind == 'h' else f[(iy + 1) * n + ix]
                t = a / (a - b)
                points[key] = (ix * c - g + (t * c if kind == 'h' else 0), iy * c - g + (0 if kind == 'h' else t * c))
            return key

        def join(a, b):
            a, b = cross(a), cross(b)
            links.setdefault(a, []).append(b)
            links.setdefault(b, []).append(a)

        for iy in range(n - 1):
            row, up = iy * n, (iy + 1) * n
            for ix in range(n - 1):
                bl, br, tr, tl = f[row + ix] < 0, f[row + ix + 1] < 0, f[up + ix + 1] < 0, f[up + ix] < 0
                code = bl + 2 * br + 4 * tr + 8 * tl
                if code == 0 or code == 15:
                    continue
                B, R, T, L = ('h', ix, iy), ('v', ix + 1, iy), ('h', ix, iy + 1), ('v', ix, iy)
                if code in (1, 14):
                    join(L, B)
                elif code in (2, 13):
                    join(B, R)
                elif code in (3, 12):
                    join(L, R)
                elif code in (4, 11):
                    join(R, T)
                elif code in (6, 9):
                    join(B, T)
                elif code in (7, 8):
                    join(L, T)
                else:
                    centre = (f[row + ix] + f[row + ix + 1] + f[up + ix + 1] + f[up + ix]) / 4 < 0
                    if (code == 5) == centre:
                        join(L, T)
                        join(B, R)
                    else:
                        join(L, B)
                        join(R, T)

        out, seen = [], set()
        for start in points:
            if start in seen:
                continue
            loop, prev, cur = [], None, start
            while cur not in seen:
                seen.add(cur)
                loop.append(points[cur])
                nxt = [k for k in links[cur] if k != prev]
                prev, cur = cur, (nxt[0] if nxt else start)
            if len(loop) >= 8:
                out.append(loop)
        return out


def simplify_loop(loop, tol):
    """Douglas-Peucker on a closed line, anchored at two far-apart points."""
    def dp(pts):
        if len(pts) < 3:
            return pts
        (ax, ay), (bx, by) = pts[0], pts[-1]
        worst, at = 0.0, 0
        for i in range(1, len(pts) - 1):
            d = _seg_dist(pts[i][0], pts[i][1], ax, ay, bx, by)
            if d > worst:
                worst, at = d, i
        if worst <= tol:
            return [pts[0], pts[-1]]
        return dp(pts[:at + 1])[:-1] + dp(pts[at:])

    far = max(range(len(loop)), key=lambda i: math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]))
    # Recursion depth stays small because each half is split near its middle on average;
    # very long contours are cut into runs first to be safe.
    def run(pts):
        out = []
        for s in range(0, len(pts) - 1, 400):
            part = dp(pts[s:s + 401])
            out += part if not out else part[1:]
        return out
    a = run(loop[:far + 1])
    b = run(loop[far:] + [loop[0]])
    return a[:-1] + b[:-1]


def fillet_loop(loop, radius, min_turn=math.radians(18)):
    """Round the corners of a closed line the way kerbs are rounded."""
    n = len(loop)
    out = []
    for i in range(n):
        p0, p1, p2 = loop[i - 1], loop[i], loop[(i + 1) % n]
        ax, ay = p1[0] - p0[0], p1[1] - p0[1]
        bx, by = p2[0] - p1[0], p2[1] - p1[1]
        la, lb = math.hypot(ax, ay), math.hypot(bx, by)
        if la < 1e-6 or lb < 1e-6:
            continue
        cosang = max(-1.0, min(1.0, (ax * bx + ay * by) / (la * lb)))
        turn = math.acos(cosang)
        if turn < min_turn:
            out.append(p1)
            continue
        d = min(radius * math.tan(turn / 2), 0.45 * la, 0.45 * lb)
        s = (p1[0] - ax / la * d, p1[1] - ay / la * d)
        e = (p1[0] + bx / lb * d, p1[1] + by / lb * d)
        steps = 2 if d < 0.6 else 5
        for k in range(steps + 1):
            t = k / steps
            out.append(((1 - t) ** 2 * s[0] + 2 * t * (1 - t) * p1[0] + t * t * e[0],
                        (1 - t) ** 2 * s[1] + 2 * t * (1 - t) * p1[1] + t * t * e[1]))
    return out


def pavements(loops):
    """Sort kerb loops into pavement polygons with holes.

    Loops nest: outermost ones bound the road network (pavement outside, asphalt inside),
    the next level in bounds city blocks, and so on. Returns a list of
    {"outer": ring or None, "holes": [ring, ...]}; None stands for the edge of the model.
    """
    loops = [l if _area(l) > 0 else l[::-1] for l in loops]
    order = sorted(range(len(loops)), key=lambda i: -abs(_area(loops[i])))
    parent = {}
    for pos, i in enumerate(order):
        x, y = loops[i][0]
        parent[i] = None
        for j in reversed(order[:pos]):  # smallest containing loop comes last among the bigger ones
            if _inside(x, y, loops[j]):
                parent[i] = j
                break

    def depth(i):
        d = 0
        while parent[i] is not None:
            i = parent[i]
            d += 1
        return d

    out = [{"outer": None, "holes": [loops[i] for i in order if parent[i] is None]}]
    for i in order:
        if depth(i) % 2 == 1:
            out.append({"outer": loops[i], "holes": [loops[j] for j in order if parent[j] == i]})
    return out
