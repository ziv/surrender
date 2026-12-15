"""
Street furniture, traffic signs and shop signs for a site.

Three kinds of source, in this order of trust:

  1. site.json   - things read off Street View by hand ("furniture", "signs", "shopSigns")
  2. the city    - hydrants (layer 673), recycling bins (787), notice boards (841),
                   parking bays for shared scooters and bicycles (860), bus stops (956),
                   loading-zone signs (449)
  3. OpenStreetMap - bicycle stands, named shops, turn restrictions, one-way streets

Signs that follow from the map itself are derived here: a street-name sign at each corner
where two named streets meet, a no-entry sign at the far end of each one-way side street,
a sign for each turn restriction, a bus-stop flag at each stop.

Everything is nudged onto the pavement, clear of the kerb. Positions are good to a metre
or two; the hand-surveyed ones say so in site.json.
"""
import json
import math
import os
import re

STREETS = ("tertiary", "secondary", "primary", "residential", "living_street")
SHOP_KEYS = ("shop", "amenity", "leisure")
SHOP_AMENITIES = ("restaurant", "cafe", "fast_food", "bar", "pub", "bank", "pharmacy", "cinema",
                  "ice_cream", "nightclub")


def bearing(d):
    """Compass heading of a direction vector (x east, y north), in degrees."""
    return round(math.degrees(math.atan2(d[0], d[1])) % 360, 1)


def unit(a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    return (dx / length, dy / length) if length else None


def nearest_on(line, p):
    """(distance, point, direction) of the nearest spot on a polyline."""
    best = None
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        dx, dy = b[0] - a[0], b[1] - a[1]
        l2 = dx * dx + dy * dy
        if not l2:
            continue
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
        q = (a[0] + t * dx, a[1] + t * dy)
        d = math.hypot(p[0] - q[0], p[1] - q[1])
        if best is None or d < best[0]:
            length = math.sqrt(l2)
            best = (d, q, (dx / length, dy / length))
    return best


def in_polygon(p, poly):
    inside = False
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1]):
            inside = not inside
    return inside


def street_furniture(cfg, raw, project, roads, buildings, surface, city_dir, radius, half_width):
    nodes = {e["id"]: e for e in raw["elements"] if e["type"] == "node"}
    ways = {e["id"]: e for e in raw["elements"] if e["type"] == "way"}
    streets = [r for r in roads if r["kind"] in STREETS]
    solid = [b["pts"] for b in buildings if not b.get("part")]

    def inside(p):
        return math.hypot(*p) <= radius

    def road_at(p, pool=streets):
        """The street a point belongs to: (distance, nearest point, direction, road)."""
        best = None
        for r in pool:
            hit = nearest_on(r["pts"], p)
            if hit and (best is None or hit[0] < best[0]):
                best = hit + (r,)
        return best

    def settle(p, margin=0.7):
        """The nearest spot on the pavement, clear of the kerb and of buildings."""
        if surface is None:
            return p
        q = surface.to_pavement(p, margin)
        if q is None or any(in_polygon(q, poly) for poly in solid):
            return None
        return q

    def city(layer):
        path = os.path.join(city_dir, "layer_%d.json" % layer)
        if not os.path.exists(path):
            return []
        out = []
        for f in json.load(open(path)).get("features", []):
            g = f.get("geometry")
            if g and "x" in g:
                p = project(g["x"], g["y"])
                if inside(p):
                    out.append((p, f["attributes"]))
        return out

    def xy(p):
        return {"x": round(p[0], 1), "y": round(p[1], 1)}

    furniture, signs, shop_signs, entrances = [], [], [], []

    # ---------- surveyed by hand ----------
    for item in cfg.get("furniture", []):
        p = settle((item["x"], item["y"]), item.get("margin", 0.7)) if item.get("settle", True) else (item["x"], item["y"])
        if p:
            entry = {**{k: v for k, v in item.items() if k not in ("margin", "settle", "_note")}, **xy(p), "src": "survey"}
            hit = road_at(p)
            if item["kind"] == "bench" and "face" not in item and hit and hit[0] > 0:
                # A bench has its back to the buildings and looks at the street.
                entry["face"] = bearing((hit[1][0] - p[0], hit[1][1] - p[1]))
            furniture.append(entry)
    for item in cfg.get("signs", []):
        p = settle((item["x"], item["y"]), 0.5)
        if p:
            signs.append({**xy(p), "plates": item["plates"], "src": "survey"})
    for item in cfg.get("shopSigns", []):
        shop_signs.append({**{k: v for k, v in item.items() if k != "_note"}, "src": "survey"})

    def taken(kind, p, reach):
        return any(f["kind"] == kind and math.hypot(f["x"] - p[0], f["y"] - p[1]) < reach for f in furniture)

    # ---------- the city's layers ----------
    for p, a in city(673):  # fire hydrants; the old below-ground ones do not show
        if "עילי" in (a.get("t_sug") or ""):
            q = settle(p, 0.5)
            if q:
                furniture.append({"kind": "hydrant", **xy(q), "src": "city"})

    for p, a in city(787):  # recycling bins for packaging, with a solar compactor
        q = settle(p, 0.9)
        hit = road_at(p)
        if q and hit:
            furniture.append({"kind": "recycling", **xy(q), "a": bearing(hit[2]), "src": "city"})

    for p, a in city(841):  # municipal notice boards
        q = settle(p, 0.9)
        hit = road_at(p)
        if q and hit:
            furniture.append({"kind": "noticeBoard", **xy(q), "a": bearing(hit[2]), "src": "city"})

    for p, a in city(860):  # painted parking bays for shared scooters and bicycles
        size = [float(v) for v in re.findall(r"\d+(?:\.\d+)?", a.get("cell_size") or "")]
        hit = road_at(p)
        if len(size) != 2 or not hit or taken("bay", p, 2.0):
            continue
        on_road = "מסעה" in (a.get("location") or "")
        q = p if on_road else settle(p, min(size) / 2 + 0.3)
        if q:
            furniture.append({"kind": "bay", **xy(q), "a": bearing(hit[2]), "l": max(size), "w": min(size),
                              "road": on_road, "src": "city"})

    for p, a in city(956):  # bus stops: the flag on its pole (shelters come from OpenStreetMap)
        hit = road_at(p)
        q = settle(p, 0.6)
        if q and hit:
            signs.append({**xy(q), "plates": [{"type": "busStop", "heading": bearing((-hit[2][0], -hit[2][1]))}],
                          "src": "city", "name": a.get("stop_name")})

    for p, a in city(449):  # loading-zone signs, with the wording the city records
        if a.get("status") != "קיים":
            continue
        hit = road_at(p)
        q = settle(p, 0.5)
        if q and hit:
            text = [line.strip() for line in (a.get("traffic_sign_text") or "").splitlines() if line.strip()]
            signs.append({**xy(q), "plates": [{"type": "loading", "heading": bearing((-hit[2][0], -hit[2][1])),
                                               "text": "\n".join(text[:7])}], "src": "city"})

    # ---------- OpenStreetMap points ----------
    for n in nodes.values():
        tags = n.get("tags") or {}
        p = project(n["lon"], n["lat"])
        if not inside(p):
            continue
        if tags.get("amenity") == "bicycle_parking" and not taken("bikeRack", p, 6.0):
            hit = road_at(p)
            q = settle(p, 0.8)
            if q and hit:
                stands = max(2, min(8, int(tags.get("capacity", 8)) // 2))
                furniture.append({"kind": "bikeRack", **xy(q), "a": bearing(hit[2]), "n": stands, "src": "osm"})
        if tags.get("entrance") in ("main", "yes"):
            # A mapped way into a building, e.g. the numbered gates of a shopping centre.
            entrances.append({**xy(p), "name": tags.get("name", ""), "src": "osm"})
            continue
        if tags.get("level") not in (None, "0"):
            continue
        name = tags.get("name") or tags.get("name:en")
        kind = next((k for k in SHOP_KEYS if k in tags), None)
        if not name or not kind or (kind == "amenity" and tags[kind] not in SHOP_AMENITIES):
            continue
        if any(s["text"].lower() == name.lower() or math.hypot(s["x"] - p[0], s["y"] - p[1]) < 2.5 for s in shop_signs):
            continue  # already there, as seen in Street View
        shop_signs.append({**xy(p), "text": name, "src": "osm"})

    # ---------- signs that follow from the map ----------
    def add_sign(p, plates, src, reach=3.0):
        q = settle(p, 0.5)
        if q is None or not inside(q):
            return
        for s in signs:
            if math.hypot(s["x"] - q[0], s["y"] - q[1]) < reach:
                for plate in plates:
                    if all(o["type"] != plate["type"] for o in s["plates"]) and len(s["plates"]) < 4:
                        s["plates"].append(plate)
                return
        signs.append({**xy(q), "plates": plates, "src": src})

    # Junctions: places where the centre lines of streets share a point.
    corners = {}
    for r in streets:
        for i, q in enumerate(r["pts"]):
            corners.setdefault((round(q[0], 1), round(q[1], 1)), []).append((r, i))

    def directions(r, i):
        out = []
        if i > 0:
            out.append(unit(r["pts"][i], r["pts"][i - 1]))
        if i < len(r["pts"]) - 1:
            out.append(unit(r["pts"][i], r["pts"][i + 1]))
        return [d for d in out if d]

    # Street names: one post at a corner of each junction of two named streets.
    posts = []
    for key, members in corners.items():
        named = {}
        for r, i in members:
            if r.get("he") and not r["he"].isdigit():
                named.setdefault(r["he"], (r, i))
        if len(named) < 2 or not inside(key):
            continue
        (name_a, (ra, ia)), (name_b, (rb, ib)) = sorted(named.items())[:2]
        if any({name_a, name_b} == names and math.hypot(key[0] - q[0], key[1] - q[1]) < 30 for q, names in posts):
            continue
        spot = None
        for da in directions(ra, ia):
            for db in directions(rb, ib):
                if abs(da[0] * db[0] + da[1] * db[1]) > 0.9:
                    continue
                wa, wb = (half_width(ra) or 3) + 1.6, (half_width(rb) or 3) + 1.6
                p = (key[0] + da[0] * wb + db[0] * wa, key[1] + da[1] * wb + db[1] * wa)
                if surface is not None and surface.value(p[0], p[1]) < 0.3:
                    continue
                q = settle(p, 0.5)
                if q and math.hypot(q[0] - p[0], q[1] - p[1]) < 2.5:
                    spot = (q, da, db)
                    break
            if spot:
                break
        if not spot:
            continue
        q, da, db = spot
        posts.append((key, {name_a, name_b}))
        # Each plate runs along its own street, so it is read from across it.
        signs.append({**xy(q), "src": "osm", "plates": [
            {"type": "street", "heading": bearing((-da[1], da[0])), "text": name_a, "en": ra["name"]},
            {"type": "street", "heading": bearing((-db[1], db[0])), "text": name_b, "en": rb["name"]},
        ]})

    # Turn restrictions: a sign on the right, a few metres before the junction.
    kinds = {"no_left_turn": "noLeft", "no_right_turn": "noRight", "no_u_turn": "noU"}
    for e in raw["elements"]:
        tags = e.get("tags") or {}
        if e["type"] != "relation" or tags.get("type") != "restriction" or tags.get("restriction") not in kinds:
            continue
        member = {m["role"]: m for m in e["members"]}
        via, source = member.get("via"), member.get("from")
        if not via or not source or via["type"] != "node" or via["ref"] not in nodes or source["ref"] not in ways:
            continue
        ids = ways[source["ref"]]["nodes"]
        if via["ref"] not in (ids[0], ids[-1]) or len(ids) < 2:
            continue
        end = nodes[via["ref"]]
        before = nodes.get(ids[-2] if via["ref"] == ids[-1] else ids[1])
        if not before:
            continue
        j = project(end["lon"], end["lat"])
        d = unit(project(before["lon"], before["lat"]), j)
        road = next((r for r in streets if r["id"] == source["ref"]), None)
        if not d or not road or not inside(j):
            continue
        back = 9.0
        w = half_width(road) + 1.2
        p = (j[0] - d[0] * back + d[1] * w, j[1] - d[1] * back - d[0] * w)
        add_sign(p, [{"type": kinds[tags["restriction"]], "heading": bearing((-d[0], -d[1]))}], "osm")

    # No entry: at the far end of a one-way side street, facing whoever would turn into it.
    for r in streets:
        if not r["oneway"] or r["kind"] not in ("residential", "living_street") or len(r["pts"]) < 2:
            continue
        end = r["pts"][-1]
        others = [o for o, _ in corners.get((round(end[0], 1), round(end[1], 1)), []) if o is not r]
        if not others or all(o["name"] == r["name"] for o in others):
            continue  # the street simply carries on
        d = unit(r["pts"][-2], end)
        if not d or not inside(end):
            continue
        cross = max(half_width(o) or 3 for o in others)
        w = half_width(r) + 1.2
        p = (end[0] - d[0] * (cross + 2.5) - d[1] * w, end[1] - d[1] * (cross + 2.5) + d[0] * w)
        add_sign(p, [{"type": "noEntry", "heading": bearing(d)}], "osm")

    return {"furniture": furniture, "signs": signs, "shopSigns": shop_signs, "entrances": entrances}
