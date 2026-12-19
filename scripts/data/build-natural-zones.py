"""Build the natural-zone grid for the missing-livestock estimate.

Source: RESOLVE Ecoregions 2017 (Dinerstein et al. 2017, BioScience 67(6),
CC-BY 4.0), https://storage.googleapis.com/teow2016/Ecoregions2017.zip.
Each ecoregion around Mongolia is grouped into one of six natural zones
(below); the polygons are rasterised at 0.1° cell centres over
40–54° N, 86–122° E and written run-length encoded to public/data/mn-zones.json.

Usage: python -I scripts/data/build-natural-zones.py <dir>/Ecoregions2017 public/data/mn-zones.json
Reads the shapefile with the standard library and numpy (no GIS packages).
"""
import json
import struct
import sys

import numpy as np

BASE, OUT = sys.argv[1], sys.argv[2]
SOUTH, NORTH, WEST, EAST, CELL = 40.0, 54.0, 86.0, 122.0, 0.1
ROWS = round((NORTH - SOUTH) / CELL)
COLUMNS = round((EAST - WEST) / CELL)

ZONES = ["alpine", "forest", "forest-steppe", "steppe", "desert-steppe", "desert"]
GROUP = {
    # High mountain: alpine meadows, tundra, glaciers.
    "Altai alpine meadow and tundra": "alpine",
    "Khangai Mountains alpine meadow": "alpine",
    "Sayan alpine meadows and tundra": "alpine",
    "Trans-Baikal Bald Mountain tundra": "alpine",
    "Tian Shan montane steppe and meadows": "alpine",
    "Rock and Ice": "alpine",
    # Taiga and mountain forest.
    "Sayan montane conifer forests": "forest",
    "Khangai Mountains conifer forests": "forest",
    "Trans-Baikal conifer forests": "forest",
    "East Siberian taiga": "forest",
    "Da Hinggan-Dzhagdy Mountains conifer forests": "forest",
    "Tian Shan montane conifer forests": "forest",
    "Manchurian mixed forests": "forest",
    "Western Siberian hemiboreal forests": "forest",
    "Northeast China Plain deciduous forests": "forest",
    "Central China Loess Plateau mixed forests": "forest",
    # Forest steppe (the Altai region mixes forest and steppe; it is not
    # counted as forest so the forest wind rule is not over-applied).
    "Selenge-Orkhon forest steppe": "forest-steppe",
    "Daurian forest steppe": "forest-steppe",
    "Altai montane forest and forest steppe": "forest-steppe",
    "South Siberian forest steppe": "forest-steppe",
    "Kazakh forest steppe": "forest-steppe",
    # Steppe.
    "Mongolian-Manchurian grassland": "steppe",
    "Sayan Intermontane steppe": "steppe",
    "Emin Valley steppe": "steppe",
    "Ordos Plateau steppe": "steppe",
    # Desert steppe.
    "Gobi Lakes Valley desert steppe": "desert-steppe",
    "Eastern Gobi desert steppe": "desert-steppe",
    "Great Lakes Basin desert steppe": "desert-steppe",
    "Altai steppe and semi-desert": "desert-steppe",
    # Desert.
    "Alashan Plateau semi-desert": "desert",
    "Junggar Basin semi-desert": "desert",
    "Taklimakan desert": "desert",
    "Tarim Basin deciduous forests and steppe": "desert",
}


def read_dbf(path):
    with open(path, "rb") as handle:
        data = handle.read()
    count, header, size = struct.unpack("<IHH", data[4:12])
    fields, pos = [], 32
    while data[pos] != 0x0D:
        fields.append((data[pos:pos + 11].split(b"\0")[0].decode(), data[pos + 16]))
        pos += 32
    rows = []
    for index in range(count):
        offset, record = header + index * size + 1, {}
        for name, width in fields:
            record[name] = data[offset:offset + width].decode("latin-1").strip()
            offset += width
        rows.append(record)
    return rows


names = [row["ECO_NAME"] for row in read_dbf(BASE + ".dbf")]
centres_y = SOUTH + (np.arange(ROWS) + 0.5) * CELL
centres_x = WEST + (np.arange(COLUMNS) + 0.5) * CELL
grid = np.zeros((ROWS, COLUMNS), dtype=np.uint8)
unmapped = set()

with open(BASE + ".shp", "rb") as handle:
    shp = handle.read()
pos, index = 100, 0
while pos < len(shp):
    _, length = struct.unpack(">II", shp[pos:pos + 8])
    body = pos + 8
    shape_type = struct.unpack("<i", shp[body:body + 4])[0]
    xmin, ymin, xmax, ymax = struct.unpack("<4d", shp[body + 4:body + 36])
    name = names[index]
    pos, index = body + length * 2, index + 1
    if shape_type != 5 or xmax < WEST or xmin > EAST or ymax < SOUTH or ymin > NORTH:
        continue
    if name not in GROUP:
        unmapped.add(name)
        continue
    parts_count, points_count = struct.unpack("<ii", shp[body + 36:body + 44])
    parts = list(struct.unpack(f"<{parts_count}i", shp[body + 44:body + 44 + 4 * parts_count])) + [points_count]
    start = body + 44 + 4 * parts_count
    points = np.frombuffer(shp, dtype="<f8", count=2 * points_count, offset=start).reshape(-1, 2)
    inside = np.zeros((ROWS, COLUMNS), dtype=bool)
    for first, last in zip(parts[:-1], parts[1:]):
        ring = points[first:last]
        if ring[:, 0].max() < WEST or ring[:, 0].min() > EAST or ring[:, 1].max() < SOUTH or ring[:, 1].min() > NORTH:
            continue
        x1, y1 = ring[:-1, 0], ring[:-1, 1]
        x2, y2 = ring[1:, 0], ring[1:, 1]
        rows = np.nonzero((centres_y >= ring[:, 1].min()) & (centres_y <= ring[:, 1].max()))[0]
        for row in rows:
            y = centres_y[row]
            spans = ((y1 <= y) & (y2 > y)) | ((y2 <= y) & (y1 > y))
            if not spans.any():
                continue
            xs = np.sort(x1[spans] + (y - y1[spans]) * (x2[spans] - x1[spans]) / (y2[spans] - y1[spans]))
            # Even-odd rule: a centre is inside when an odd number of crossings lie west of it.
            inside[row] ^= (np.searchsorted(xs, centres_x) % 2).astype(bool)
    grid[inside] = ZONES.index(GROUP[name]) + 1

flat = grid.ravel()
rle = []
run_start = 0
for position in range(1, flat.size + 1):
    if position == flat.size or flat[position] != flat[run_start]:
        rle += [int(flat[run_start]), position - run_start]
        run_start = position
document = {
    "source": "RESOLVE Ecoregions 2017 (Dinerstein et al. 2017), CC-BY 4.0; grouped into natural zones",
    "south": SOUTH, "west": WEST, "cellDeg": CELL, "rows": ROWS, "columns": COLUMNS,
    "zones": ZONES,
    "rle": rle,
}
with open(OUT, "w", encoding="utf-8") as handle:
    json.dump(document, handle, separators=(",", ":"))
print("unmapped:", sorted(unmapped))
print("cells by zone:", {zone: int((grid == i + 1).sum()) for i, zone in enumerate(ZONES)}, "none:", int((grid == 0).sum()))


def zone_at(lat, lon):
    code = grid[int((lat - SOUTH) / CELL), int((lon - WEST) / CELL)]
    return ZONES[code - 1] if code else None


for label, lat, lon in [("Ulaanbaatar", 47.92, 106.92), ("Khatgal", 50.44, 100.16), ("Tsetserleg", 47.47, 101.45),
                        ("Otgontenger", 47.61, 97.55), ("Dalanzadgad", 43.57, 104.42), ("Choibalsan", 48.07, 114.53),
                        ("Khovd", 48.0, 91.64), ("Sukhbaatar aimag", 46.5, 113.5), ("Zamyn-Uud", 43.72, 111.9)]:
    print(label, zone_at(lat, lon))
