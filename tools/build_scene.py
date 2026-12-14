#!/usr/bin/env python3
"""Build sites/<site>/scene.json from the raw open data of a site.

Usage: python3 tools/build_scene.py <site>

Everything is projected to local metres around the site origin: x = east, y = north.
Polygons are normalised to counter-clockwise so the viewer can derive outward
facade normals from the vertex order.

Sources, chosen per site in site.json:
  - OpenStreetMap extract (osm_raw.json): roads, crossings, traffic signals,
    and buildings when "buildingSource" is "osm".
  - Tel Aviv municipality GIS (city/layer_*.json) when "buildingSource" is "city":
    surveyed building footprints with heights, trees, tree canopies, street lights.
  - Signs, street furniture and shop names from both, plus what site.json lists as
    surveyed by hand (see furniture.py).

With "surface" in site.json the script also works out where the carriageway ends and the
pavement begins (see surface.py) and writes the pavement polygons, so the viewer can
raise the pavements above the asphalt.

With a terrain.json next to site.json (made by terrain.py) the ground is not flat: the
streets are graded into it (see grade.py), the result is written as the scene's "terrain",
and every building gets the level of its ground floor ("z") and the depth of foundation
that shows where the ground falls away from it ("drop").
"""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from surface import Surface, simplify_loop, fillet_loop, pavements  # noqa: E402
from grade import Terrain, KerbIndex, grade_streets, floor_level  # noqa: E402
from furniture import street_furniture  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PILOTIS_YES = ("כן", "קיימת קומה מפולשת")
BUS_SHELTER = "תחנת אוטובוס"
TEMPORARY = "מבנה ארעי"


def signed_area(pts):
    return 0.5 * sum(
        pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
        for i in range(len(pts))
    )


def ccw(pts):
    return pts if signed_area(pts) > 0 else pts[::-1]


def centroid(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    t = 0 if l2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def line_dist(p, line):
    return min(seg_dist(p, line[i], line[i + 1]) for i in range(len(line) - 1))


def ring_dist(p, ring):
    return min(seg_dist(p, ring[i], ring[(i + 1) % len(ring)]) for i in range(len(ring)))


def in_polygon(p, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        a, b = poly[i], poly[j]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            inside = not inside
        j = i
    return inside


def simplify(ring, tol):
    """Drop vertices that sit within tol metres of the line between their neighbours."""
    pts = [p for i, p in enumerate(ring) if i == 0 or math.hypot(p[0] - ring[i - 1][0], p[1] - ring[i - 1][1]) > 0.05]
    while len(pts) > 4:
        best, best_d = None, tol
        for i in range(len(pts)):
            d = seg_dist(pts[i], pts[i - 1], pts[(i + 1) % len(pts)])
            if d < best_d:
                best, best_d = i, d
        if best is None:
            break
        pts.pop(best)
    return pts


def rounded(pts):
    return [(round(x, 2), round(y, 2)) for x, y in pts]


def frange(a, b, step):
    x = a
    while x < b:
        yield x
        x += step


def main():
    site = sys.argv[1] if len(sys.argv) > 1 else "junction"
    sdir = os.path.join(ROOT, "sites", site)
    cfg = json.load(open(os.path.join(sdir, "site.json")))
    lat0, lon0 = cfg["origin"]["lat"], cfg["origin"]["lon"]
    radius = cfg.get("radius", 175)
    kx = 111320.0 * math.cos(math.radians(lat0))
    ky = 110574.0

    def project(lon, lat):
        return ((lon - lon0) * kx, (lat - lat0) * ky)

    align_path = os.path.join(sdir, "alignment.json")
    shift_of = {}
    if os.path.exists(align_path):
        for s in json.load(open(align_path))["shifts"]:
            for i in s["ids"]:
                shift_of[i] = (s["dx"], s["dy"])

    def shifted(ident, pts):
        dx, dy = shift_of.get(ident, (0, 0))
        return [(x + dx, y + dy) for x, y in pts]

    # ---------- OpenStreetMap ----------
    raw = json.load(open(os.path.join(sdir, "osm_raw.json")))
    nodes = {e["id"]: e for e in raw["elements"] if e["type"] == "node"}
    ways = [e for e in raw["elements"] if e["type"] == "way"]

    def way_pts(e):
        return [project(nodes[n]["lon"], nodes[n]["lat"]) for n in e["nodes"] if n in nodes]

    roads, areas, buildings = [], [], []
    for e in ways:
        tags = e.get("tags", {})
        pts = way_pts(e)
        if len(pts) < 2:
            continue
        closed = e["nodes"][0] == e["nodes"][-1]
        if "highway" in tags:
            if tags.get("footway") == "sidewalk":
                continue
            kind = "crossing" if tags.get("footway") == "crossing" else tags["highway"]
            if min(math.hypot(*p) for p in pts) > radius + 40:
                continue
            # The extract returns whole ways, so cut each one where it leaves the modelled area.
            run = []
            for p in pts + [None]:
                if p is not None and math.hypot(*p) < radius + 100:
                    run.append(p)
                    continue
                if len(run) >= 2:
                    roads.append({
                        "id": e["id"],
                        "kind": kind,
                        "name": tags.get("name:en"),
                        "he": tags.get("name"),
                        "oneway": tags.get("oneway") == "yes",
                        "roundabout": tags.get("junction") == "roundabout",
                        "pts": rounded(run),
                    })
                run = []
        elif closed and "building" not in tags and "building:part" not in tags:
            kind = tags.get("landuse") or tags.get("leisure")
            if kind in ("grass", "pitch", "playground", "garden"):
                ring = ccw(pts[:-1])
                if math.hypot(*centroid(ring)) < radius + 40:
                    areas.append({"id": e["id"], "kind": kind, "pts": rounded(ring)})

    main_roads = [r["pts"] for r in roads if r["kind"] in ("tertiary", "secondary", "primary")]

    def half_width(r):
        # Keep in step with roadStyle() in src/ground.js.
        if r["kind"] in ("tertiary", "secondary", "primary"):
            return 3.5 if r["oneway"] else 5.5
        if r["kind"] == "residential":
            return 2.75 if r["oneway"] else 3.25
        return {"living_street": 2.5, "service": 1.75}.get(r["kind"])

    drivable = [(r["pts"], half_width(r)) for r in roads if half_width(r)]

    def off_road(p):
        """Move a tree trunk from the carriageway to the nearest pavement edge."""
        for _ in range(3):
            moved = False
            for line, w in drivable:
                for i in range(len(line) - 1):
                    a, b = line[i], line[i + 1]
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    l2 = dx * dx + dy * dy
                    if l2 == 0:
                        continue
                    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
                    q = (a[0] + t * dx, a[1] + t * dy)
                    d = math.hypot(p[0] - q[0], p[1] - q[1])
                    if d < w + 0.9:
                        if d < 0.01:
                            n = (-dy / math.sqrt(l2), dx / math.sqrt(l2))
                        else:
                            n = ((p[0] - q[0]) / d, (p[1] - q[1]) / d)
                        p = (q[0] + n[0] * (w + 1.0), q[1] + n[1] * (w + 1.0))
                        moved = True
            if not moved:
                return p
        return None

    def shop_edges(pts):
        """Edges that face a main street closely enough to carry shopfronts."""
        out = []
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            if math.hypot(b[0] - a[0], b[1] - a[1]) < 3:
                continue
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            nrm = (b[1] - a[1], -(b[0] - a[0]))
            for line in main_roads:
                if line_dist(mid, line) < 17:
                    # The road must be on the outside of this edge.
                    q = min(line, key=lambda p: math.hypot(p[0] - mid[0], p[1] - mid[1]))
                    if (q[0] - mid[0]) * nrm[0] + (q[1] - mid[1]) * nrm[1] > 0:
                        out.append(i)
                        break
        return out

    shelters = []
    if cfg.get("buildingSource", "osm") == "osm":
        for e in ways:
            tags = e.get("tags", {})
            if "building" not in tags or e["nodes"][0] != e["nodes"][-1]:
                continue
            ring = ccw(way_pts(e)[:-1])
            if len(ring) < 3 or math.hypot(*centroid(ring)) > radius:
                continue
            buildings.append({"id": e["id"], "pts": rounded(shifted(e["id"], ring)), "levels": tags.get("building:levels")})
    else:
        city = json.load(open(os.path.join(sdir, "city", "layer_513.json")))
        drop = set(cfg.get("dropCity", []))
        for f in city["features"]:
            a = f["attributes"]
            ident = a["id_binyan"]
            ring = [project(p[0], p[1]) for p in f["geometry"]["rings"][0]][:-1]
            if ident in drop or len(ring) < 3 or math.hypot(*centroid(ring)) > radius:
                continue
            kind = a["t_sug_mivne"]
            if kind == TEMPORARY:
                continue  # kiosks and sheds: not permanent
            ring = ccw(simplify(ring, 0.6))
            if kind == BUS_SHELTER:
                shelters.append({"pts": rounded(ring)})
                continue
            floors = a["ms_komot"] or 0
            height = a["dsm_max"] or a["gova_simplex_2019"] or floors * 3.2
            if abs(signed_area(ring)) < 12 or height < 2.5:
                continue
            ring = shifted(ident, ring)
            buildings.append({
                "id": ident,
                "pts": rounded(ring),
                "floors": floors,
                "height": round(height, 1),
                "pilotis": a["t_amudim"] in PILOTIS_YES,
                "year": a["year"],
                "name": (a["shem_mivne"] or "").strip() or None,
                "shopEdges": shop_edges(ring),
            })
        # Building parts that only OpenStreetMap describes separately.
        want = set(cfg.get("osmParts", []))
        for e in ways:
            if e["id"] in want:
                tags = e.get("tags", {})
                ring = shifted(e["id"], ccw(way_pts(e)[:-1]))
                buildings.append({
                    "id": e["id"],
                    "pts": rounded(ring),
                    "name": tags.get("name:en"),
                    "part": True,
                    "shopEdges": [],
                })
        # City outlines used only as footprints for hand-built pieces (e.g. a tower).
        for ident in cfg.get("cityOutlines", []):
            for f in city["features"]:
                if f["attributes"]["id_binyan"] == ident:
                    ring = ccw(simplify([project(p[0], p[1]) for p in f["geometry"]["rings"][0]][:-1], 0.3))
                    buildings.append({"id": ident, "pts": rounded(shifted(ident, ring)), "part": True, "shopEdges": [],
                                      "height": round(f["attributes"]["dsm_max"], 1)})

    # ---------- carriageway and pavements ----------
    surface = None
    pavement_polys = None
    if cfg.get("surface"):
        scfg = cfg["surface"]
        extent = radius + 60
        surface = Surface(extent)

        def kerb_half(r):
            """Half the kerb-to-kerb width. Pairs of one-way lines share one carriageway, so each is narrow."""
            if r["kind"] in ("tertiary", "secondary", "primary"):
                return 2.75 if r["oneway"] else 4.6
            if r["kind"] == "residential":
                return 3.0 if r["oneway"] else 3.5
            return {"living_street": 2.5, "service": 1.75, "cycleway": 1.1}.get(r["kind"])

        for r in roads:
            if kerb_half(r):
                surface.add_strip(r["pts"], kerb_half(r))
        for x, y, rad in scfg.get("discs", []):
            surface.add_disc(x, y, rad)
        surface.close(1.2)
        core = scfg.get("core")
        if core:
            surface.set_core(core["carriageway"], core["zone"])
        # Roads never run through walls: keep a strip of pavement in front of every building
        # that stands on the ground (bridges and other raised parts are left alone).
        specs_path = os.path.join(sdir, "specs.json")
        specs = json.load(open(specs_path)) if os.path.exists(specs_path) else {}
        for b in buildings:
            if specs.get(str(b["id"]), {}).get("base"):
                continue
            surface.keep_clear(b["pts"], 1.2)
        loops = [fillet_loop(simplify_loop(l, 0.12), 3.5) for l in surface.loops()]
        loops = [[(round(x, 2), round(y, 2)) for x, y in l] for l in loops if len(l) >= 3]
        pavement_polys = pavements(loops)

    def on_pavement(p, margin):
        return surface.to_pavement(p, margin) if surface else p

    # Lane markings away from the hand-drawn junction, from what the centre lines say:
    # a double line along two-way main streets and between paired one-way lines, and a
    # broken lane line along each one-way line. Left out near junctions.
    markings = []
    if surface:
        zone = (cfg["surface"].get("core") or {}).get("zone")
        mains = [r for r in roads if r["kind"] in ("tertiary", "secondary", "primary")]
        ends = {}
        for r in roads:
            if r["kind"] in ("tertiary", "secondary", "primary", "residential", "living_street"):
                for q in (r["pts"][0], r["pts"][-1]):
                    key = (round(q[0]), round(q[1]))
                    ends[key] = ends.get(key, 0) + 1
        nodes_busy = [k for k, v in ends.items() if v >= 3]

        def clear(p):
            if zone and math.hypot(p[0] - zone[0], p[1] - zone[1]) < zone[3] - 1:
                return False
            if math.hypot(*p) > radius + 40:
                return False
            return all(math.hypot(p[0] - k[0], p[1] - k[1]) > 9 for k in nodes_busy)

        def samples(line, step=2.0):
            out = []
            for i in range(len(line) - 1):
                (ax, ay), (bx, by) = line[i], line[i + 1]
                seg = math.hypot(bx - ax, by - ay)
                k = max(1, int(seg / step))
                for j in range(k):
                    out.append(((ax + (bx - ax) * j / k, ay + (by - ay) * j / k), ((bx - ax) / seg, (by - ay) / seg)))
            return out

        def emit(kind, run):
            if len(run) >= 2:
                markings.append({"type": kind, "pts": [[round(x, 2), round(y, 2)] for x, y in run]})

        for r in mains:
            run, mid_run = [], []
            for p, t in samples(r["pts"]):
                ok = clear(p)
                if ok and surface.value(p[0], p[1]) < -1.0:
                    run.append(p)
                else:
                    emit("dashed" if r["oneway"] else "double", run)
                    run = []
                # Centre line between this one-way line and its opposite partner.
                partner = None
                if ok and r["oneway"]:
                    best = 8.5
                    for o in mains:
                        if o is r or not o["oneway"]:
                            continue
                        for i in range(len(o["pts"]) - 1):
                            a, b = o["pts"][i], o["pts"][i + 1]
                            seg = math.hypot(b[0] - a[0], b[1] - a[1])
                            if seg == 0 or (b[0] - a[0]) / seg * t[0] + (b[1] - a[1]) / seg * t[1] > -0.7:
                                continue
                            d = seg_dist(p, a, b)
                            if 3.0 < d < best:
                                u = max(0, min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / seg ** 2))
                                best, partner = d, (a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), o["id"])
                if partner and r["id"] < partner[2]:
                    m = ((p[0] + partner[0]) / 2, (p[1] + partner[1]) / 2)
                    if surface.value(m[0], m[1]) < -1.0:
                        mid_run.append(m)
                        continue
                emit("double", mid_run)
                mid_run = []
            emit("dashed" if r["oneway"] else "double", run)
            emit("double", mid_run)

    # ---------- street furniture and trees ----------
    signals, benches = [], []
    for n in nodes.values():
        tags = n.get("tags")
        if not tags:
            continue
        p = project(n["lon"], n["lat"])
        if math.hypot(*p) > radius:
            continue
        if tags.get("highway") == "traffic_signals":
            zone = (cfg.get("surface") or {}).get("core", {}).get("zone")
            if zone and math.hypot(p[0] - zone[0], p[1] - zone[1]) < zone[3]:
                continue  # this junction's signals are placed by hand in site.json
            # Mapped at the middle of the junction; the pole stands on the nearest pavement.
            p = on_pavement(p, 0.6) or p
            signals.append([round(p[0], 1), round(p[1], 1)])
        elif tags.get("amenity") == "bench":
            benches.append([round(p[0], 1), round(p[1], 1)])

    trees, lamps = [], []
    city_dir = os.path.join(sdir, "city")
    if os.path.exists(os.path.join(city_dir, "layer_628.json")):
        for f in json.load(open(os.path.join(city_dir, "layer_628.json")))["features"]:
            p = project(f["geometry"]["x"], f["geometry"]["y"])
            if math.hypot(*p) > radius:
                continue
            name = f["attributes"].get("tree_name") or ""
            kind = "generic"
            if "פיקוס" in name:
                kind = "ficus"
            elif "זית" in name:
                kind = "olive"
            elif "תמר" in name or "דקל" in name or "וושינגטוניה" in name:
                kind = "palm"
            elif "צייקס" in name:
                kind = "shrub"
            p = on_pavement(p, 0.4) or p
            trees.append({"x": round(p[0], 1), "y": round(p[1], 1), "kind": kind, "src": "city"})

    if os.path.exists(os.path.join(city_dir, "layer_543.json")):
        for f in json.load(open(os.path.join(city_dir, "layer_543.json")))["features"]:
            p = project(f["geometry"]["x"], f["geometry"]["y"])
            a = f["attributes"]
            if math.hypot(*p) > radius or "קיר" in (a["t_sug"] or ""):
                continue
            p = on_pavement(p, 0.4) or p
            lamps.append({"x": round(p[0], 1), "y": round(p[1], 1), "heads": a["ms_panasim"] or 1,
                          "utility": "חח" in (a["t_sug"] or "")})

    # Crown sizes come from the surveyed canopy outlines (2024): each outline's area is
    # shared by the registered trees standing in it. Registered trees with no canopy
    # outline are young. Outlines with no registered tree (private gardens) get trees
    # placed inside them, away from roads and buildings.
    canopy_path = os.path.join(city_dir, "layer_574.json")
    if os.path.exists(canopy_path):
        rnd = random.Random(7)
        polys = [b["pts"] for b in buildings]
        step = 7.0
        rings = []
        for f in json.load(open(canopy_path))["features"]:
            ring = [project(p[0], p[1]) for p in f["geometry"]["rings"][0]]
            xs = [p[0] for p in ring]
            ys = [p[1] for p in ring]
            if min(xs) > radius or max(xs) < -radius or min(ys) > radius or max(ys) < -radius:
                continue
            rings.append((ring, xs, ys))

        owners = {}
        for i, t in enumerate(trees):
            p = (t["x"], t["y"])
            best, best_d = None, 2.5
            for k, (ring, xs, ys) in enumerate(rings):
                if p[0] < min(xs) - 3 or p[0] > max(xs) + 3 or p[1] < min(ys) - 3 or p[1] > max(ys) + 3:
                    continue
                d = 0 if in_polygon(p, ring) else ring_dist(p, ring)
                if d < best_d:
                    best, best_d = k, d
            if best is None:
                t["r"] = 1.3
            else:
                owners.setdefault(best, []).append(i)
        for k, idx in owners.items():
            area = abs(signed_area(rings[k][0]))
            r = math.sqrt(area / (math.pi * len(idx)))
            for i in idx:
                trees[i]["r"] = round(max(1.3, min(6.5, r)), 1)

        for k, (ring, xs, ys) in enumerate(rings):
            if k in owners:
                continue
            area = abs(signed_area(ring))
            small = area < 90
            grid = [centroid(ring)] if small else [
                (x + rnd.uniform(-2, 2), y + rnd.uniform(-2, 2))
                for x in frange(min(xs) + 2, max(xs), step)
                for y in frange(min(ys) + 2, max(ys), step)
            ]
            r = max(1.3, min(4.0, math.sqrt(area / math.pi))) if small else 3.6
            for p in grid:
                if math.hypot(*p) > radius or not in_polygon(p, ring):
                    continue
                # Street trees overhang the road: the crown is surveyed there, the trunk is on the pavement.
                at = p
                p = off_road(p)
                if p is not None:
                    p = on_pavement(p, 0.8)
                if p is None:
                    continue
                street = math.hypot(p[0] - at[0], p[1] - at[1]) > 0.3  # the pavement trees of these streets are ficus, as the register shows
                if any(math.hypot(p[0] - t["x"], p[1] - t["y"]) < 5 for t in trees):
                    continue
                if any(in_polygon(p, poly) or ring_dist(p, poly) < 1.0 for poly in polys):
                    continue
                trees.append({"x": round(p[0], 1), "y": round(p[1], 1), "kind": "ficus" if street else "generic", "src": "canopy", "r": round(r, 1)})

    # ---------- terrain ----------
    terrain = None
    terrain_path = os.path.join(sdir, "terrain.json")
    if os.path.exists(terrain_path):
        terrain = Terrain(json.load(open(terrain_path, encoding="utf-8")))
        if pavement_polys is not None:
            grade_streets(terrain, surface)
            terrain.blur(5.0)
        # The origin stays at height zero, so the datum moves with whatever grading did there.
        shift = terrain.height(0, 0)
        terrain.z = [v - shift for v in terrain.z]
        terrain.meta["datum"] = round(terrain.meta["datum"] + shift, 2)
        by_id = {b["id"]: b for b in buildings}
        kerbs = None
        if pavement_polys is not None:
            rings = [r for p in pavement_polys for r in ([p["outer"]] if p["outer"] else []) + p["holes"]]
            kerbs = KerbIndex(rings, rim=radius + 58)
        for b in buildings:
            floor, drop = floor_level(terrain, kerbs, b["pts"])
            b["z"], b["drop"] = round(floor, 2), round(drop, 2)
        # Buildings that are one structure share one floor level, read at a point on the street.
        for group in cfg.get("levels", []):
            floor = terrain.height(*group["at"]) + group.get("lift", 0)
            for bid in group["ids"]:
                b = by_id.get(bid)
                if b is None:
                    continue
                lowest = min(terrain.height(x, y) for x, y in b["pts"])
                b["z"], b["drop"] = round(floor, 2), round(max(0.0, floor - lowest), 2)
        slope, kink = terrain.roughness()
        drops = sorted(b["drop"] for b in buildings)
        print("terrain: origin %.1f m above sea level, ground %.1f to %.1f m around it, steepest %.1f%%, "
              "largest change of slope between cells %.2f%%" % (
                  terrain.meta["datum"], min(terrain.z), max(terrain.z), slope * 100, kink * 100))
        print("         foundations showing: median %.2f m, deepest %.2f m" % (drops[len(drops) // 2], drops[-1]))

    extras = street_furniture(cfg, raw, project, roads, buildings, surface, city_dir, radius, half_width)

    scene = {
        "origin": cfg["origin"],
        "buildings": buildings,
        "roads": roads,
        "areas": areas,
        "trees": trees,
        "lamps": lamps,
        "signals": signals,
        "benches": benches,
        "shelters": shelters,
    }
    if pavement_polys is not None:
        scene["pavements"] = pavement_polys
        scene["markings"] = markings
        # Street trees stand in pits cut into the paving; garden trees do not.
        for t in trees:
            if 0 < surface.value(t["x"], t["y"]) < 3.5:
                t["pit"] = True
    scene.update(extras)
    if terrain is not None:
        scene["terrain"] = terrain.to_json()
    out = os.path.join(sdir, "scene.json")
    json.dump(scene, open(out, "w"), separators=(",", ":"), ensure_ascii=False)
    print("wrote %s: %d buildings, %d roads, %d areas, %d trees, %d lamps, %d signals, %d shelters" % (
        out, len(buildings), len(roads), len(areas), len(trees), len(lamps), len(signals), len(shelters)))
    kinds = {}
    for f in extras["furniture"]:
        kinds[f["kind"]] = kinds.get(f["kind"], 0) + 1
    print("street furniture: %s; %d sign posts, %d shop signs" % (
        ", ".join("%d %s" % (n, k) for k, n in sorted(kinds.items())) or "none",
        len(extras["signs"]), len(extras["shopSigns"])))


if __name__ == "__main__":
    main()
