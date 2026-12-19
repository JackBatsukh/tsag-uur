"""Clip Natural Earth 1:10m rivers and lakes (public domain) to Mongolia +-1 deg.

Usage: python -I scripts/data/clip-natural-earth-water.py <dir with rivers.geojson, lakes.geojson> public/data/mn-water.json
Inputs: github.com/nvkelso/natural-earth-vector geojson/ne_10m_rivers_lake_centerlines.geojson and ne_10m_lakes.geojson.
"""
import json, sys, math
src, out = sys.argv[1], sys.argv[2]
# Mongolian names for features in Mongolia; others keep the Natural Earth name.
NAME_MN = {
    "Herlen": "Хэрлэн гол", "Selenga": "Сэлэнгэ мөрөн", "Orhon": "Орхон гол", "Onon": "Онон гол",
    "Ideriyn": "Идэр гол", "Shishhid Gol": "Шишхэд гол", "Khövsgöl Nuur": "Хөвсгөл нуур",
    "Har Us Nuur": "Хар-Ус нуур", "Buyr Nuur": "Буйр нуур", "Achit Nuur": "Ачит нуур",
    "Telmen Nuur": "Тэлмэн нуур", "Sangiyn Dalay Nuur": "Сангийн далай нуур", "Uvs Nuur": "Увс нуур",
    "Khyargas Nuur": "Хяргас нуур", "Har Nuur": "Хар нуур", "Airag Lake": "Айраг нуур",
    "Dood-Tsagaan Nuur": "Доод Цагаан нуур",
}
def mn(name): return NAME_MN.get(name or "", name or "")
W, E, S, N = 86.0, 121.5, 40.5, 53.5  # Mongolia + ~1° margin
def inside(p): return W <= p[0] <= E and S <= p[1] <= N
def dp(points, tol):
    if len(points) < 3: return points
    a, b = points[0], points[-1]
    dx, dy = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dy) or 1e-12
    idx, dmax = 0, -1
    for i in range(1, len(points)-1):
        p = points[i]; d = abs(dy*(p[0]-a[0]) - dx*(p[1]-a[1])) / L
        if d > dmax: idx, dmax = i, d
    if dmax <= tol: return [a, b]
    return dp(points[:idx+1], tol)[:-1] + dp(points[idx:], tol)
def clip_line(coords):
    runs, run = [], []
    for p in coords:
        if inside(p): run.append(p)
        elif run: runs.append(run); run = []
    if run: runs.append(run)
    return [r for r in runs if len(r) >= 2]
def r3(p): return [round(p[0], 3), round(p[1], 3)]
rivers, lakes = [], []
data = json.load(open(f"{src}/rivers.geojson", encoding="utf8"))
for f in data["features"]:
    g = f["geometry"]; props = f["properties"]
    if not g: continue
    lines = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
    for line in lines:
        for run in clip_line(line):
            s = [r3(p) for p in dp(run, 0.004)]
            if len(s) >= 2: rivers.append({"n": mn(props.get("name")), "k": props.get("featurecla", ""), "c": s})
data = json.load(open(f"{src}/lakes.geojson", encoding="utf8"))
for f in data["features"]:
    g = f["geometry"]; props = f["properties"]
    if not g: continue
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    for poly in polys:
        ring = poly[0]
        if not any(inside(p) for p in ring): continue
        half = len(ring) // 2
        simple = dp(ring[:half + 1], 0.004)[:-1] + dp(ring[half:], 0.004)
        s = [r3(p) for p in simple]
        if len(s) >= 4: lakes.append({"n": mn(props.get("name")), "c": s})
json.dump({"source": "Natural Earth 1:10m rivers/lake centerlines and lakes (public domain), clipped to Mongolia ±1°", "rivers": rivers, "lakes": lakes}, open(out, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
print("rivers", len(rivers), "lakes", len(lakes))
