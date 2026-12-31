"""原本データから public/assets/ の軽量な素材を作る。

使い方: python3 -I scripts/assets/build_textures.py <原本フォルダー> [earth|mars|moon|sky|base ...]

原本フォルダーに置くもの（入手元は docs/ASSETS.md）:
  viking.tif       USGS Mars_Viking_ClrMosaic_global_925m.tif
  mola.tif         USGS Mars_MGS_MOLA_DEM_mosaic_global_463m.tif
  moon.npy         USGS LROC WAC 100m モザイクを 2048x1024 に縮小した配列
  bluemarble.jpg   NASA world.topo.bathy.200407.3x5400x2700.jpg
  clouds.png, earth-night.jpg, earth-water.png   npm: three-globe
  stars.json       npm: d3-celestial の data/stars.8.json
"""
import json, os, sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SRC = sys.argv[1]
WHAT = sys.argv[2:] or ["earth", "mars", "moon", "sky", "base"]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets")
os.makedirs(OUT, exist_ok=True)
L = Image.LANCZOS
src = lambda f: os.path.join(SRC, f)


def save(img, name, q=86, sub=0, sizes=(1, 2)):
    """等倍と半分（スマートフォン用、名前に _s）を書き出す"""
    for k in sizes:
        im = img if k == 1 else img.resize((img.width // k, img.height // k), L)
        p = os.path.join(OUT, f"{name}{'' if k == 1 else '_s'}.jpg")
        im.save(p, quality=q, subsampling=sub, optimize=True, progressive=True)
        print(os.path.basename(p), im.size, os.path.getsize(p) // 1024, "KB")


def gray(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def earth():
    save(Image.open(src("bluemarble.jpg")).convert("RGB").resize((4096, 2048), L), "earth_day", 88, 2)
    n = np.asarray(Image.open(src("earth-night.jpg")).convert("RGB").resize((4096, 2048), L)).astype(np.float32)
    # 青い下地を除き、街明かりの暖色だけを残す
    lights = np.clip((n[..., 0] - 0.62 * n[..., 2] - 14) * 1.9, 0, 255)
    c = Image.open(src("clouds.png")).convert("RGBA")
    ca = np.asarray(c).astype(np.float32)
    clouds = ca[..., :3].mean(-1) * ca[..., 3] / 255
    water = np.asarray(Image.open(src("earth-water.png")).convert("L").resize((4096, 2048), L)).astype(np.float32)
    save(Image.merge("RGB", [gray(lights), gray(clouds), gray(water)]), "earth_mask", 86, 0)


def grade_mars(a):
    """バイキングの疑似カラーは暗部が青いので、実際の見た目に近い赤茶へ置き換える"""
    a = a.astype(np.float32) / 255
    lum = a @ np.array([0.5, 0.35, 0.15], np.float32)
    ice = smooth(a[..., 2], 0.62, 0.8) * smooth(lum, 0.6, 0.75)
    warm = np.clip((a[..., 0] - a[..., 2]) / 0.6, 0, 1)  # 0:暗い玄武岩 1:明るい砂塵
    t = np.clip(0.62 * warm + 0.55 * (lum - 0.25) / 0.45, 0, 1)
    stops = np.array([[62, 42, 35], [118, 74, 52], [172, 108, 70], [208, 146, 98], [226, 176, 132]], np.float32)
    x = t * 4
    i = np.clip(x.astype(int), 0, 3)
    f = (x - i)[..., None]
    col = stops[i] * (1 - f) + stops[i + 1] * f
    # 元画像の細かな明暗を残す
    k = np.clip(lum / np.maximum(blur(lum, 24), 0.05), 0.6, 1.5)[..., None]
    col = col * (1 + (k - 1) * 0.9)
    return np.clip(col * (1 - ice[..., None]) + np.array([236, 228, 220], np.float32) * ice[..., None], 0, 255).astype(np.uint8)


def blur(a, r):
    from PIL import ImageFilter
    return np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((max(1, a.shape[1] // r), max(1, a.shape[0] // r)), Image.BOX).resize((a.shape[1], a.shape[0]), Image.BICUBIC))


def raster(path, lon0, lon1, lat0, lat1, w, h, bands=None):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.windows import Window
    with rasterio.open(path) as d:
        px, py = d.width / 360, d.height / 180
        win = Window((lon0 + 180) * px, (90 - lat1) * py, (lon1 - lon0) * px, (lat1 - lat0) * py)
        return d.read(bands, window=win, out_shape=(h, w) if isinstance(bands, int) else (3, h, w), resampling=Resampling.average)


def relief(z, lon0, lon1, lat0, lat1, scale):
    """R=東向きの傾き G=北向きの傾き B=標高。地形の陰影付けに使う"""
    h, w = z.shape
    lat = np.radians(np.linspace(lat1, lat0, h))[:, None]
    R = 3389500.0
    dx = np.radians((lon1 - lon0) / w) * R * np.maximum(np.cos(lat), 0.05)
    dy = np.radians((lat1 - lat0) / h) * R
    e = np.gradient(z, axis=1) / dx
    n = -np.gradient(z, axis=0) / dy
    enc = lambda s: gray(127.5 + 127.5 * np.clip(s * scale, -1, 1))
    return Image.merge("RGB", [enc(e), enc(n), gray((z + 8300) / 29600 * 255)])


VALLES = (-100, -30, -19.25, 7)


def mars():
    g = raster(src("viking.tif"), -180, 180, -90, 90, 4096, 2048)
    save(Image.fromarray(grade_mars(g.transpose(1, 2, 0))), "mars_color", 86, 0)
    z = raster(src("mola.tif"), -180, 180, -90, 90, 4096, 2048, 1).astype(np.float32)
    save(relief(z, -180, 180, -90, 90, 6), "mars_relief", 84, 0)
    v = raster(src("viking.tif"), *VALLES, 4096, 1536)
    save(Image.fromarray(grade_mars(v.transpose(1, 2, 0))), "valles_color", 84, 0)
    z = raster(src("mola.tif"), *VALLES, 4096, 1536, 1).astype(np.float32)
    save(relief(z, *VALLES, 2.2), "valles_relief", 84, 0)
    # 立体地形のメッシュ用（int16、m）
    raster(src("mola.tif"), *VALLES, 1025, 385, 1).astype("<i2").tofile(os.path.join(OUT, "valles_height.bin"))


def moon():
    m = np.load(src("moon.npy"))
    save(gray(m * 1.75), "moon", 84, 2)


def sky():
    fs = json.load(open(src("stars.json")))["features"]
    rows = []
    for f in fs:
        m = f["properties"]["mag"]
        if m > 7.0:
            continue
        ra, de = np.radians(f["geometry"]["coordinates"])
        try:
            bv = float(f["properties"]["bv"])
        except (ValueError, TypeError):
            bv = 0.6
        rows.append((np.cos(de) * np.cos(ra), np.cos(de) * np.sin(ra), np.sin(de), m, bv))
    rows.sort(key=lambda r: r[3])
    a = np.array(rows)
    out = np.zeros(len(a), dtype=[("d", "<i2", 3), ("m", "u1"), ("c", "u1")])
    out["d"] = np.round(a[:, :3] * 32767)
    out["m"] = np.clip((a[:, 3] + 1.6) / 8.6 * 255, 0, 255)
    out["c"] = np.clip((a[:, 4] + 0.4) / 2.4 * 255, 0, 255)
    out.tofile(os.path.join(OUT, "stars.bin"))
    print("stars", len(a), out.nbytes // 1024, "KB")
    milkyway()


def noise3(p, seed):
    r = np.random.default_rng(seed)
    g = r.random((64, 64, 64)).astype(np.float32)
    i = np.floor(p).astype(int)
    f = p - i
    f = f * f * (3 - 2 * f)
    v = 0
    for c in range(8):
        o = [(c >> k) & 1 for k in range(3)]
        w = 1
        for k in range(3):
            w = w * (f[..., k] if o[k] else 1 - f[..., k])
        v = v + w * g[(i[..., 0] + o[0]) % 64, (i[..., 1] + o[1]) % 64, (i[..., 2] + o[2]) % 64]
    return v


def fbm(p, seed, octaves=6):
    v, a, t = 0, 1, 0
    for o in range(octaves):
        v = v + a * noise3(p * 2**o + 17.3 * o, seed + o)
        t += a
        a *= 0.55
    return v / t


def milkyway():
    """銀河面に沿った天の川を合成する（自作の手続き生成、赤道座標の正距円筒図）"""
    w, h = 2048, 1024
    lon = (np.arange(w) + 0.5) / w * 2 * np.pi - np.pi
    lat = np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi
    lo, la = np.meshgrid(lon, lat)
    d = np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1).astype(np.float32)
    # 赤道座標から銀河座標への変換行列（J2000）
    M = np.array([[-0.0548756, -0.8734371, -0.4838350], [0.4941094, -0.4448296, 0.7469822], [-0.8676661, -0.1980764, 0.4559838]], np.float32)
    g = d @ M.T
    b = np.degrees(np.arcsin(np.clip(g[..., 2], -1, 1)))
    l = np.degrees(np.arctan2(g[..., 1], g[..., 0]))
    warp = (fbm(g * 5, 1, 4) - 0.5) * 9
    bb = b + warp * 0.6
    centre = np.exp(-(l / 55) ** 2)
    band = np.exp(-np.abs(bb / (5.5 + 5 * centre)) ** 1.3) * (0.32 + 0.68 * centre + 0.12 * np.exp(-((np.abs(l) - 80) / 25) ** 2))
    bulge = np.exp(-(l / 13) ** 2 - (b / 8) ** 2)
    cloudy = fbm(g * 11, 20, 6)
    dust = fbm(g * np.array([7, 7, 16], np.float32), 40, 6)
    lane = np.exp(-((bb + 0.8) / (2.6 + 1.5 * centre)) ** 2) * smooth(dust, 0.42, 0.62)
    v = (band * (0.35 + 1.3 * cloudy) + bulge * 0.7) * (1 - 0.88 * lane)
    v = np.clip(v, 0, None)
    warmth = np.clip(centre * 0.8 + bulge, 0, 1)[..., None]
    col = v[..., None] * (np.array([0.80, 0.88, 1.0]) * (1 - warmth) + np.array([1.0, 0.86, 0.70]) * warmth)
    neb = smooth(fbm(g * 23, 60, 4), 0.62, 0.78) * band
    col = col + neb[..., None] * np.array([0.35, 0.10, 0.14])
    img = np.clip(col, 0, 1) ** (1 / 1.6) * 235
    img = img + np.random.default_rng(0).random(img.shape) - 0.5
    save(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)), "milkyway", 82, 2)


# 基地の候補地: アルカディア平原の東、エレバス山地のふもと
BASE = tuple(float(x) for x in os.environ.get("BASE", "-170.73,38.25").split(","))


def base():
    lon, lat = BASE
    n = 257
    half = 59.0  # km
    dl = half / 59.16 / 1.0
    z = raster(src("mola.tif"), lon - dl / np.cos(np.radians(lat)), lon + dl / np.cos(np.radians(lat)), lat - dl, lat + dl, n, n, 1)
    z = z.astype("<i2")
    z.tofile(os.path.join(OUT, "base_height.bin"))
    print("base", z.min(), z.max(), z[n // 2, n // 2])


for w in WHAT:
    globals()[w]()
