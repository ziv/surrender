#!/usr/bin/env python3
"""Build sites/<site>/terrain.json: the height of the ground on a regular grid.

Usage: python3 tools/terrain.py <site>

Two open sources from the Tel Aviv municipality GIS are combined, because neither is
enough alone:

  - The city's topographic map (IView2 layer 456) is a picture: the ground is coloured in
    bands of height, about 5 m to the pixel, with no legend. It gives the *shape* of the
    ground - where each contour line runs.
  - The building survey (layer 513, already in city/) has a base elevation for every
    building. A single value is a couple of metres off, but a few hundred of them say what
    height each colour band stands for.

So: the height of each contour line is the value that best separates the buildings on its
two sides, the ground between two contour lines is interpolated by distance, and the result
is smoothed. Heights are written relative to the ground at the site origin; "datum" is that
ground's height above sea level.

The picture is fetched once and kept as city/topo_456.png.
"""
import json
import math
import os
import struct
import sys
import urllib.request
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVICE = "https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer"
TOPO_LAYER = 456

EXTENT = 300  # metres each way from the origin that the grid covers
CELL = 5  # grid spacing, the resolution of the source
MARGIN = 60  # extra picture around the grid, so the edge has neighbours
SAMPLE = 2.5  # spacing of the working grid the contours are traced on
SMOOTH = 12.0  # metres, radius (sigma) of the final blur
REACH = 220.0  # metres: a contour line further away than this counts as this far


def read_png(path):
    """Decode an 8-bit, non-interlaced PNG into rows of (r, g, b)."""
    data = open(path, "rb").read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path} is not a PNG")
    pos, idat, palette = 8, b"", None
    while pos < len(data):
        n, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if kind == b"IHDR":
            w, h, depth, colour, _, _, interlace = struct.unpack(">IIBBBBB", body)
        elif kind == b"PLTE":
            palette = [tuple(body[i:i + 3]) for i in range(0, len(body), 3)]
        elif kind == b"IDAT":
            idat += body
    if depth != 8 or interlace:
        raise ValueError("unsupported PNG variant")
    bpp = {0: 1, 2: 3, 3: 1, 6: 4}[colour]
    raw = zlib.decompress(idat)
    stride = w * bpp
    rows, prev, p = [], bytearray(stride), 0
    for _ in range(h):
        f = raw[p]
        line = bytearray(raw[p + 1:p + 1 + stride])
        p += 1 + stride
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    if colour == 3:
        return w, h, [[palette[v] for v in r] for r in rows]
    if colour == 0:
        return w, h, [[(v, v, v) for v in r] for r in rows]
    return w, h, [[tuple(r[i:i + 3]) for i in range(0, stride, bpp)] for r in rows]


def band_colours(pixels):
    """The colours of the height bands, lowest ground first.

    Resampling leaves a few stray in-between colours along band edges, so colours are
    clustered and only clusters covering a real area are kept. The map's ramp runs from
    light (low) to dark (high).
    """
    count = {}
    for row in pixels:
        for c in row:
            count[c] = count.get(c, 0) + 1
    centres = []
    for c, n in sorted(count.items(), key=lambda kv: -kv[1]):
        for k in centres:
            if sum(abs(c[i] - k["rgb"][i]) for i in range(3)) <= 9:
                k["n"] += n
                break
        else:
            centres.append({"rgb": c, "n": n})
    total = sum(count.values())
    kept = [k["rgb"] for k in centres if k["n"] > total * 0.0015]
    return sorted(kept, key=lambda c: -sum(c))


def nearest_band(c, bands, cache):
    if c not in cache:
        cache[c] = min(range(len(bands)), key=lambda i: sum((c[j] - bands[i][j]) ** 2 for j in range(3)))
    return cache[c]


def best_split(low, high):
    """Height that best separates two samples: fewest values on the wrong side."""
    if not low or not high:
        return None
    values = sorted(set(low + high))
    best = None
    for i in range(len(values) - 1):
        t = (values[i] + values[i + 1]) / 2
        wrong = sum(1 for v in low if v > t) / len(low) + sum(1 for v in high if v < t) / len(high)
        if best is None or wrong < best[0] - 1e-9:
            best = (wrong, [t])
        elif abs(wrong - best[0]) < 1e-9:
            best[1].append(t)
    return sum(best[1]) / len(best[1])


def distance_to(mask, nx, ny, spacing):
    """Distance in metres from every cell to the nearest cell where mask is true (two-pass chamfer)."""
    INF = 1e9
    d = [0.0 if m else INF for m in mask]
    a, b = spacing, spacing * math.sqrt(2)
    for j in range(ny):
        for i in range(nx):
            k = j * nx + i
            v = d[k]
            if i > 0:
                v = min(v, d[k - 1] + a)
            if j > 0:
                v = min(v, d[k - nx] + a)
                if i > 0:
                    v = min(v, d[k - nx - 1] + b)
                if i < nx - 1:
                    v = min(v, d[k - nx + 1] + b)
            d[k] = v
    for j in range(ny - 1, -1, -1):
        for i in range(nx - 1, -1, -1):
            k = j * nx + i
            v = d[k]
            if i < nx - 1:
                v = min(v, d[k + 1] + a)
            if j < ny - 1:
                v = min(v, d[k + nx] + a)
                if i < nx - 1:
                    v = min(v, d[k + nx + 1] + b)
                if i > 0:
                    v = min(v, d[k + nx - 1] + b)
            d[k] = v
    return d


def blur(z, nx, ny, sigma_cells):
    """Separable Gaussian blur with the edge value repeated outwards."""
    r = max(1, int(sigma_cells * 3))
    w = [math.exp(-(i * i) / (2 * sigma_cells * sigma_cells)) for i in range(-r, r + 1)]
    s = sum(w)
    w = [v / s for v in w]
    tmp = [0.0] * (nx * ny)
    for j in range(ny):
        row = z[j * nx:(j + 1) * nx]
        for i in range(nx):
            tmp[j * nx + i] = sum(w[k + r] * row[min(nx - 1, max(0, i + k))] for k in range(-r, r + 1))
    out = [0.0] * (nx * ny)
    for j in range(ny):
        for i in range(nx):
            out[j * nx + i] = sum(w[k + r] * tmp[min(ny - 1, max(0, j + k)) * nx + i] for k in range(-r, r + 1))
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    site_dir = os.path.join(ROOT, "sites", sys.argv[1])
    site = json.load(open(os.path.join(site_dir, "site.json"), encoding="utf-8"))
    origin = site["origin"]
    ky = 110574.0
    kx = 111320.0 * math.cos(math.radians(origin["lat"]))

    # The picture: one pixel per metre, asked for in longitude/latitude so that it maps
    # straight onto the local metre grid.
    half = EXTENT + MARGIN
    size = 2 * half
    bbox = (origin["lon"] - half / kx, origin["lat"] - half / ky, origin["lon"] + half / kx, origin["lat"] + half / ky)
    png = os.path.join(site_dir, "city", f"topo_{TOPO_LAYER}.png")
    if not os.path.exists(png):
        url = (f"{SERVICE}/export?bbox={bbox[0]:.7f},{bbox[1]:.7f},{bbox[2]:.7f},{bbox[3]:.7f}"
               f"&bboxSR=4326&imageSR=4326&size={size},{size}&layers=show:{TOPO_LAYER}&format=png24&f=image")
        print("fetching", url)
        with urllib.request.urlopen(url, timeout=90) as res:
            open(png, "wb").write(res.read())
    w, h, pixels = read_png(png)
    if (w, h) != (size, size):
        sys.exit(f"{png} is {w}x{h}, expected {size}x{size}; delete it to fetch it again")
    bands = band_colours(pixels)
    cache = {}

    def band_at(x, y):
        i = min(w - 1, max(0, int(x + half)))
        j = min(h - 1, max(0, int(half - y)))
        return nearest_band(pixels[j][i], bands, cache)

    # What height each band stands for, from the buildings standing on it.
    survey = json.load(open(os.path.join(site_dir, "city", "layer_513.json"), encoding="utf-8"))
    on_band = [[] for _ in bands]
    for f in survey["features"]:
        base = f["attributes"].get("min_height")
        ring = f["geometry"]["rings"][0]
        if base is None:
            continue
        x = (sum(p[0] for p in ring) / len(ring) - origin["lon"]) * kx
        y = (sum(p[1] for p in ring) / len(ring) - origin["lat"]) * ky
        if abs(x) < half and abs(y) < half:
            on_band[band_at(x, y)].append(base)

    # Contour line k separates band k from band k + 1.
    contours = [best_split(on_band[k], on_band[k + 1]) if min(len(on_band[k]), len(on_band[k + 1])) >= 8 else None
                for k in range(len(bands) - 1)]
    known = [k for k, v in enumerate(contours) if v is not None]
    if len(known) < 2:
        sys.exit("too few buildings to tell what the height bands mean")
    # Lines without enough buildings beside them continue the spacing of their neighbours.
    step_lo = contours[known[1]] - contours[known[0]]
    step_hi = contours[known[-1]] - contours[known[-2]]
    for k in range(known[0] - 1, -1, -1):
        contours[k] = contours[k + 1] - step_lo
    for k in range(known[-1] + 1, len(contours)):
        contours[k] = contours[k - 1] + step_hi
    for k in range(len(contours)):
        if contours[k] is None:
            lo = max(i for i in known if i < k)
            hi = min(i for i in known if i > k)
            contours[k] = contours[lo] + (contours[hi] - contours[lo]) * (k - lo) / (hi - lo)
    for k in range(1, len(contours)):
        contours[k] = max(contours[k], contours[k - 1] + 0.5)
    print("height bands, lowest first:")
    for k, c in enumerate(bands):
        lo = f"{contours[k - 1]:.1f}" if k else "    "
        hi = f"{contours[k]:.1f}" if k < len(contours) else "    "
        vals = sorted(on_band[k])
        med = f"median base {vals[len(vals) // 2]:.1f}" if vals else "no buildings"
        print(f"  {c}  {lo:>5} .. {hi:<5} m   {len(vals):3d} buildings, {med}")

    # Working grid over the picture: which band each point is on.
    n = int(size / SAMPLE) + 1
    xs = [-half + i * SAMPLE for i in range(n)]
    cls = [band_at(xs[i], xs[j]) for j in range(n) for i in range(n)]
    present = sorted(set(cls))
    # Distance to the nearest ground that is lower (below the band's bottom contour) and higher.
    to_lower, to_higher = {}, {}
    for k in present:
        if k > 0:
            to_lower[k] = distance_to([c < k for c in cls], n, n, SAMPLE)
        if k < len(bands) - 1:
            to_higher[k] = distance_to([c > k for c in cls], n, n, SAMPLE)
    z = [0.0] * (n * n)
    for idx, k in enumerate(cls):
        bottom = contours[k - 1] if k > 0 else contours[0] - step_lo
        top = contours[k] if k < len(contours) else contours[-1] + step_hi
        dl = min(REACH, to_lower[k][idx]) if k in to_lower else REACH
        dh = min(REACH, to_higher[k][idx]) if k in to_higher else REACH
        # Half a sample either way: the contour runs between the two cells.
        dl = max(dl - SAMPLE / 2, 0.0)
        dh = max(dh - SAMPLE / 2, 0.0)
        z[idx] = bottom + (top - bottom) * (dl / (dl + dh) if dl + dh > 0 else 0.5)
    z = blur(z, n, n, SMOOTH / SAMPLE)

    def height(x, y):
        fx = (x + half) / SAMPLE
        fy = (y + half) / SAMPLE
        i = min(n - 2, max(0, int(fx)))
        j = min(n - 2, max(0, int(fy)))
        u, v = fx - i, fy - j
        a, b, c, d = z[j * n + i], z[j * n + i + 1], z[(j + 1) * n + i], z[(j + 1) * n + i + 1]
        return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v

    datum = height(0, 0)
    m = int(2 * EXTENT / CELL) + 1
    grid = [round(height(-EXTENT + i * CELL, -EXTENT + j * CELL) - datum, 3) for j in range(m) for i in range(m)]

    # How well the surface agrees with the building bases it was tuned on, and how smooth it is.
    errs = []
    for f in survey["features"]:
        base = f["attributes"].get("min_height")
        ring = f["geometry"]["rings"][0]
        if base is None:
            continue
        x = (sum(p[0] for p in ring) / len(ring) - origin["lon"]) * kx
        y = (sum(p[1] for p in ring) / len(ring) - origin["lat"]) * ky
        if abs(x) < EXTENT and abs(y) < EXTENT:
            errs.append(abs(height(x, y) - base))
    errs.sort()
    slope = 0.0
    kink = 0.0
    for j in range(m):
        for i in range(m - 1):
            s = (grid[j * m + i + 1] - grid[j * m + i]) / CELL
            slope = max(slope, abs(s))
            if i:
                kink = max(kink, abs(s - (grid[j * m + i] - grid[j * m + i - 1]) / CELL))
    for i in range(m):
        for j in range(m - 1):
            s = (grid[(j + 1) * m + i] - grid[j * m + i]) / CELL
            slope = max(slope, abs(s))
            if j:
                kink = max(kink, abs(s - (grid[j * m + i] - grid[(j - 1) * m + i]) / CELL))

    out = {
        "_readme": "Ground height on a grid, in metres relative to the ground at the site origin. "
                   "Row 0 is the south edge, column 0 the west edge. Built by tools/terrain.py.",
        "source": "Tel Aviv municipality GIS: topographic map (layer 456) for the shape, "
                  "building base elevations (layer 513) for the heights",
        "datum": round(datum, 2),
        "x0": -EXTENT,
        "y0": -EXTENT,
        "cell": CELL,
        "nx": m,
        "ny": m,
        "contours": [round(c, 1) for c in contours],
        "z": grid,
    }
    with open(os.path.join(site_dir, "terrain.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"))
    print(f"origin stands {datum:.1f} m above sea level")
    print(f"ground from {min(grid) + datum:.1f} to {max(grid) + datum:.1f} m, steepest slope {slope * 100:.1f}%, "
          f"largest change of slope between cells {kink * 100:.2f}%")
    print(f"against {len(errs)} building bases: median difference {errs[len(errs) // 2]:.1f} m, "
          f"90% within {errs[int(len(errs) * 0.9)]:.1f} m")
    print(f"wrote {os.path.relpath(os.path.join(site_dir, 'terrain.json'), ROOT)} ({m}x{m} points)")


if __name__ == "__main__":
    main()
