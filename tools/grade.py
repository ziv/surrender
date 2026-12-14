"""Fit the natural ground (terrain.json) to the streets and stand the buildings on it.

terrain.py gives the lie of the land. A street is not the lie of the land: it climbs along
its length but is level from kerb to kerb, and the plots beside it step up or down from the
pavement. This module does that grading, and works out the floor level of every building.
"""
import math


class Terrain:
    """Heights on a regular grid, in metres relative to the ground at the site origin."""

    def __init__(self, data):
        self.x0, self.y0, self.cell = data["x0"], data["y0"], data["cell"]
        self.nx, self.ny = data["nx"], data["ny"]
        self.z = list(data["z"])
        self.meta = {k: v for k, v in data.items() if k != "z"}

    def node(self, i, j):
        return (self.x0 + i * self.cell, self.y0 + j * self.cell)

    def height(self, x, y):
        fx = (x - self.x0) / self.cell
        fy = (y - self.y0) / self.cell
        i = min(self.nx - 2, max(0, int(fx)))
        j = min(self.ny - 2, max(0, int(fy)))
        u = min(1.0, max(0.0, fx - i))
        v = min(1.0, max(0.0, fy - j))
        z, n = self.z, self.nx
        a, b, c, d = z[j * n + i], z[j * n + i + 1], z[(j + 1) * n + i], z[(j + 1) * n + i + 1]
        return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v

    def blur(self, sigma):
        s = sigma / self.cell
        r = max(1, int(s * 3))
        w = [math.exp(-(k * k) / (2 * s * s)) for k in range(-r, r + 1)]
        total = sum(w)
        w = [v / total for v in w]
        nx, ny, z = self.nx, self.ny, self.z
        tmp = [sum(w[k + r] * z[j * nx + min(nx - 1, max(0, i + k))] for k in range(-r, r + 1))
               for j in range(ny) for i in range(nx)]
        self.z = [sum(w[k + r] * tmp[min(ny - 1, max(0, j + k)) * nx + i] for k in range(-r, r + 1))
                  for j in range(ny) for i in range(nx)]

    def roughness(self):
        """Steepest slope, and the largest change of slope from one cell to the next."""
        slope = kink = 0.0
        nx, ny, z, c = self.nx, self.ny, self.z, self.cell
        for j in range(ny):
            for i in range(nx):
                if i < nx - 1:
                    s = (z[j * nx + i + 1] - z[j * nx + i]) / c
                    slope = max(slope, abs(s))
                    if i:
                        kink = max(kink, abs(s - (z[j * nx + i] - z[j * nx + i - 1]) / c))
                if j < ny - 1:
                    s = (z[(j + 1) * nx + i] - z[j * nx + i]) / c
                    slope = max(slope, abs(s))
                    if j:
                        kink = max(kink, abs(s - (z[j * nx + i] - z[(j - 1) * nx + i]) / c))
        return slope, kink

    def to_json(self):
        out = dict(self.meta)
        out["z"] = [round(v, 3) for v in self.z]
        return out


def grade_streets(terrain, surface, level=4.0, fade=12.0, sigma=6.0, step=2.5):
    """Make every street level across its width.

    `surface.value(x, y)` is the distance to the nearest kerb, negative on the carriageway.
    Within `level` metres behind the kerb the ground takes the height of the carriageway next
    to it (an average of the natural ground over the road surface nearby); from there to
    `fade` metres it eases back to the natural ground.
    """
    # Natural height at points on the carriageway, in buckets for a quick neighbour search.
    reach = sigma * 2.4
    buckets = {}
    lo_x, lo_y = terrain.x0, terrain.y0
    hi_x, hi_y = terrain.node(terrain.nx - 1, terrain.ny - 1)
    y = lo_y
    while y <= hi_y:
        x = lo_x
        while x <= hi_x:
            if surface.value(x, y) < 0:
                buckets.setdefault((int(x // reach), int(y // reach)), []).append((x, y, terrain.height(x, y)))
            x += step
        y += step

    graded = list(terrain.z)
    for j in range(terrain.ny):
        for i in range(terrain.nx):
            x, y = terrain.node(i, j)
            v = surface.value(x, y)
            if v >= fade:
                continue
            bx, by = int(x // reach), int(y // reach)
            total = weight = 0.0
            for cx in (bx - 1, bx, bx + 1):
                for cy in (by - 1, by, by + 1):
                    for sx, sy, sz in buckets.get((cx, cy), ()):
                        d2 = (sx - x) ** 2 + (sy - y) ** 2
                        if d2 < reach * reach:
                            w = math.exp(-d2 / (2 * sigma * sigma))
                            total += w * sz
                            weight += w
            if weight < 1e-6:
                continue
            t = min(1.0, max(0.0, (v - level) / (fade - level)))
            k = 1 - t * t * (3 - 2 * t)
            graded[j * terrain.nx + i] = k * (total / weight) + (1 - k) * terrain.z[j * terrain.nx + i]
    terrain.z = graded


def footprint_points(pts, spacing=4.0):
    """Corners of a footprint plus points along its walls."""
    out = []
    for i, a in enumerate(pts):
        b = pts[(i + 1) % len(pts)]
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / spacing))
        for k in range(n):
            out.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
    return out


class KerbIndex:
    """Distance from a point to the nearest kerb line, up to `reach` metres."""

    def __init__(self, rings, reach=25.0, rim=1e9):
        self.reach = reach
        self.cells = {}
        for ring in rings:
            for i, a in enumerate(ring):
                b = ring[(i + 1) % len(ring)]
                if max(abs(a[0]), abs(a[1]), abs(b[0]), abs(b[1])) > rim:
                    continue  # the edge of the model is not a kerb
                for cx in range(int(min(a[0], b[0]) // reach), int(max(a[0], b[0]) // reach) + 1):
                    for cy in range(int(min(a[1], b[1]) // reach), int(max(a[1], b[1]) // reach) + 1):
                        self.cells.setdefault((cx, cy), []).append((a, b))

    def distance(self, x, y):
        best = self.reach
        bx, by = int(x // self.reach), int(y // self.reach)
        for cx in (bx - 1, bx, bx + 1):
            for cy in (by - 1, by, by + 1):
                for a, b in self.cells.get((cx, cy), ()):
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    l2 = dx * dx + dy * dy
                    t = 0 if l2 == 0 else max(0.0, min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / l2))
                    best = min(best, math.hypot(x - a[0] - t * dx, y - a[1] - t * dy))
        return best


def floor_level(terrain, kerbs, pts):
    """Where a building's ground floor stands, and how far the ground falls below it.

    A building near a street has its floor at the pavement in front of it: the walls nearest
    the kerb decide. Along a climbing street the floor sits a step below the upper end, so
    one end shows some plinth and the other loses a little of its doorway. A building away
    from any street stands on the low side of its plot. The second value is how deep the
    foundation must reach to meet the lowest ground around the building.
    """
    samples = [(terrain.height(x, y), kerbs.distance(x, y) if kerbs else 1e9) for x, y in footprint_points(pts)]
    nearest = min(d for _, d in samples)
    lowest = min(h for h, _ in samples)
    if kerbs and nearest < kerbs.reach - 1:
        front = [h for h, d in samples if d <= nearest + 3.0]
        top, bottom = max(front), min(front)
        floor = top - min(0.5 * (top - bottom), 0.4)
    else:
        floor = lowest + min(0.5 * (max(h for h, _ in samples) - lowest), 0.3)
    return floor, max(0.0, floor - lowest)
