"""Builds the Pewit app icon master (1024 px, transparent, macOS grid) and the menu bar template
from the chosen lapwing artwork. Usage: make_icons.py <source.png> <out_dir>
See README.md in this folder."""
import sys

import numpy as np
from PIL import Image, ImageFilter

src_path, out = sys.argv[1], sys.argv[2]
src = Image.open(src_path).convert("RGB")
W = 1024

# --- the bird region of the source tile (inside the tile, clear of its edges) -------------
BOX = (200, 150, 830, 850)  # left, top, right, bottom
crop = src.crop(BOX)
arr = np.asarray(crop).astype(float)
ring = np.concatenate([arr[:12].reshape(-1, 3), arr[-12:].reshape(-1, 3), arr[:, :12].reshape(-1, 3), arr[:, -12:].reshape(-1, 3)])
bg = np.median(ring, axis=0)  # the paper color of the tile
bg_rgb = tuple(int(v) for v in bg)

# --- macOS icon grid: an 824 tile in a 1024 canvas, superellipse corners ------------------
TILE = 824
SS = 4  # supersampling for a smooth edge
def squircle_mask(size, n=5.0):
    s = size * SS
    ys, xs = np.mgrid[0:s, 0:s]
    x = (xs + 0.5) / s * 2 - 1
    y = (ys + 0.5) / s * 2 - 1
    m = (np.abs(x) ** n + np.abs(y) ** n <= 1.0).astype(np.uint8) * 255
    return Image.fromarray(m, "L").resize((size, size), Image.LANCZOS)

mask = squircle_mask(TILE)
tile = Image.new("RGB", (TILE, TILE), bg_rgb)

# bird scaled to the tile (the source tile was about 775 wide), feathered at the crop edges
scale = TILE / 775.0
bird = crop.resize((int(crop.width * scale), int(crop.height * scale)), Image.LANCZOS)
feather = Image.new("L", bird.size, 0)
f = 46
inner = Image.new("L", (bird.width - 2 * f, bird.height - 2 * f), 255)
feather.paste(inner, (f, f))
feather = feather.filter(ImageFilter.GaussianBlur(f / 2.2))
cx = (TILE - bird.width) // 2
cy = (TILE - bird.height) // 2 + 6
tile.paste(bird, (cx, cy), feather)

# a very light top-to-bottom shade so the tile is not dead flat
shade = np.linspace(1.012, 0.988, TILE)[:, None, None]
t = np.clip(np.asarray(tile).astype(float) * shade, 0, 255).astype(np.uint8)
tile = Image.fromarray(t, "RGB")

canvas = Image.new("RGBA", (W, W), (0, 0, 0, 0))
# soft shadow
sh = Image.new("L", (W, W), 0)
sh.paste(mask, ((W - TILE) // 2, (W - TILE) // 2 + 10))
sh = sh.filter(ImageFilter.GaussianBlur(14)).point(lambda v: int(v * 0.28))
shadow = Image.new("RGBA", (W, W), (30, 24, 16, 0))
shadow.putalpha(sh)
canvas = Image.alpha_composite(canvas, shadow)
layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
layer.paste(tile.convert("RGBA"), ((W - TILE) // 2, (W - TILE) // 2), mask)
# hairline edge so a light tile does not melt into a light desktop
edge = Image.new("L", (TILE, TILE), 0)
edge.paste(mask.filter(ImageFilter.MinFilter(3)), (0, 0))
ring_alpha = Image.fromarray((np.asarray(mask).astype(int) - np.asarray(edge).astype(int)).clip(0, 255).astype(np.uint8), "L").point(lambda v: int(v * 0.10))
ring_layer = Image.new("RGBA", (TILE, TILE), (60, 48, 36, 0))
ring_layer.putalpha(ring_alpha)
layer.alpha_composite(ring_layer, ((W - TILE) // 2, (W - TILE) // 2))
canvas = Image.alpha_composite(canvas, layer)
canvas.save(f"{out}/icon-master.png")

# --- menu bar template: the bird as a black silhouette with alpha -------------------------
# Bold and without legs: at 18 pt thin legs and a thin crest turn into specks, so the legs are cut
# off, the gaps are closed and the shape is thickened. It then fills the width of the icon.
g = np.asarray(src.crop((200, 150, 830, 850))).astype(float)
lum = (g * np.array([0.299, 0.587, 0.114])).sum(axis=-1)
bgl = float((bg * np.array([0.299, 0.587, 0.114])).sum())
red = (g[..., 0] - g[..., 2]) > 60  # the clay crest
dark = lum < bgl - 70
sil = (dark | red).astype(np.uint8) * 255
sil[505:, :] = 0  # below this row of the crop are the legs
sil_img = Image.fromarray(sil, "L").filter(ImageFilter.MaxFilter(41)).filter(ImageFilter.MinFilter(41))
sil_img = sil_img.filter(ImageFilter.MaxFilter(11))
bbox = sil_img.getbbox()
sil_img = sil_img.crop(bbox)
side = max(sil_img.size)
square = Image.new("L", (side, side), 0)
square.paste(sil_img, ((side - sil_img.width) // 2, (side - sil_img.height) // 2))
px = 44
s = square.resize((px - 2, px - 2), Image.LANCZOS)
c = Image.new("L", (px, px), 0)
c.paste(s, (1, 1))
rgba = Image.new("RGBA", (px, px), (0, 0, 0, 255))
rgba.putalpha(c)
rgba.save(f"{out}/tray.png")
print("bg", bg_rgb, "bbox", bbox)
