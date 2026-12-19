"""Build the static elevation tiles for the missing-livestock estimate.

Source: AWS Open Data "Terrain Tiles" (Mapzen/Tilezen, Terrarium encoding),
zoom 8 (~400 m pixels at 48° N). For Mongolia they come from SRTM and
GMTED2010 (NASA/USGS, public domain); attribution is shown in the app.

Output: public/data/dem/{lat}_{lon}.bin for every 1°x1° cell in
40–53° N, 86–121° E. Each file holds 50x50 little-endian int16 metres,
rows south to north, columns west to east; value k sits at the centre of
its 0.02° cell (lat + (row + 0.5) * 0.02). Each value is the mean of the
source pixels in that cell, so narrow peaks do not alias.

Usage: python -I scripts/data/build-dem-tiles.py <cache dir> public/data/dem
Needs numpy and Pillow (build machine only; nothing ships to the browser).
"""
import io
import math
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

CACHE, OUT = sys.argv[1], sys.argv[2]
ZOOM = 8
LAT_MIN, LAT_MAX, LON_MIN, LON_MAX = 40, 54, 86, 122  # whole 1° cells
CELL = 0.02
PER_SIDE = 50
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
N = 2 ** ZOOM


def tile_x(lon):
    return (lon + 180) / 360 * N


def tile_y(lat):
    rad = math.radians(lat)
    return (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * N


x0, x1 = int(tile_x(LON_MIN)), int(tile_x(LON_MAX))
y0, y1 = int(tile_y(LAT_MAX)), int(tile_y(LAT_MIN))
os.makedirs(CACHE, exist_ok=True)
os.makedirs(OUT, exist_ok=True)


def fetch(xy):
    x, y = xy
    path = os.path.join(CACHE, f"{ZOOM}_{x}_{y}.png")
    if not os.path.exists(path):
        with urllib.request.urlopen(URL.format(z=ZOOM, x=x, y=y), timeout=60) as response:
            data = response.read()
        with open(path, "wb") as handle:
            handle.write(data)
    with open(path, "rb") as handle:
        rgb = np.asarray(Image.open(io.BytesIO(handle.read())).convert("RGB"), dtype=np.float64)
    return xy, rgb[:, :, 0] * 256 + rgb[:, :, 1] + rgb[:, :, 2] / 256 - 32768


tiles = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
mosaic = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
with ThreadPoolExecutor(max_workers=8) as pool:
    for (x, y), heights in pool.map(fetch, tiles):
        mosaic[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = heights
print("tiles", len(tiles), "mosaic", mosaic.shape)


def pixel_range(lo, hi, to_tile, origin):
    a, b = sorted((to_tile(lo), to_tile(hi)))
    start = int(math.floor((a - origin) * 256))
    end = max(start + 1, int(math.ceil((b - origin) * 256)))
    return start, end


written = 0
for lat0 in range(LAT_MIN, LAT_MAX):
    for lon0 in range(LON_MIN, LON_MAX):
        grid = np.zeros((PER_SIDE, PER_SIDE), dtype="<i2")
        for row in range(PER_SIDE):
            south = lat0 + row * CELL
            r0, r1 = pixel_range(south, south + CELL, tile_y, y0)
            for column in range(PER_SIDE):
                west = lon0 + column * CELL
                c0, c1 = pixel_range(west, west + CELL, tile_x, x0)
                grid[row, column] = int(round(float(mosaic[r0:r1, c0:c1].mean())))
        with open(os.path.join(OUT, f"{lat0}_{lon0}.bin"), "wb") as handle:
            handle.write(grid.tobytes())
        written += 1
print("written", written)
