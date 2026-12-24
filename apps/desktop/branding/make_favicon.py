"""Builds the icons of the shared page from the app icon: the lapwing's head, because the whole bird is a smudge in a
browser tab. Usage: make_favicon.py <icon-master.png> <out_dir>. See README.md in this folder."""
import sys

import numpy as np
from PIL import Image

master_path, out = sys.argv[1], sys.argv[2]
master = Image.open(master_path).convert("RGBA")

HEAD = (500, 150, 830, 480)  # left, top, right, bottom: crest, eye and beak, inside the tile
head = master.crop(HEAD)
paper = master.getpixel((160, 512))[:3]
tile = Image.alpha_composite(Image.new("RGBA", head.size, paper + (255,)), head)


def squircle(size, n=5.0, ss=8):
    """The corner shape of the app icon (make_icons.py)."""
    ys, xs = np.mgrid[0 : size * ss, 0 : size * ss]
    x = (xs + 0.5) / (size * ss) * 2 - 1
    y = (ys + 0.5) / (size * ss) * 2 - 1
    mask = (np.abs(x) ** n + np.abs(y) ** n <= 1.0).astype(np.uint8) * 255
    return Image.fromarray(mask).resize((size, size), Image.LANCZOS)


# The browser tab: 16 pt, so 32 px on a Retina screen.
icon = tile.resize((32, 32), Image.LANCZOS)
icon.putalpha(squircle(32))
icon.save(f"{out}/icon.png", optimize=True)

# The home screen of an iPhone or iPad: a full square, iOS rounds it.
tile.convert("RGB").resize((180, 180), Image.LANCZOS).save(f"{out}/touch-icon.png", optimize=True)
