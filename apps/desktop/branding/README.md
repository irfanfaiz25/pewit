# Branding

The Pewit app icon and menu bar icon. These files are **not** under the Apache-2.0 license of the
code; see [TRADEMARKS.md](../../../TRADEMARKS.md).

| File                 | What                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `lapwing-source.png` | The chosen artwork (a lapwing on a paper tile), as it was generated. The only hand-picked input. |
| `icon-master.png`    | The app icon on the macOS grid: 1024 px, transparent, an 824 px tile with room for the shadow.   |
| `make_icons.py`      | Makes `icon-master.png` from the source.                                                         |
| `make_favicon.py`    | Makes the two icons of the shared page from `icon-master.png`.                                   |
| `tray.svg`           | The menu bar icon: the lapwing of the notch, facing you, as a one-colour template (D-134).       |

## Rebuild the icons

The script needs Pillow and NumPy; use a throwaway environment, they are not project dependencies.

```sh
python3 -m venv /tmp/iconenv && /tmp/iconenv/bin/pip install pillow numpy
mkdir -p /tmp/icons && /tmp/iconenv/bin/python apps/desktop/branding/make_icons.py \
  apps/desktop/branding/lapwing-source.png /tmp/icons
cp /tmp/icons/icon-master.png apps/desktop/branding/icon-master.png

# the whole set (.icns, .ico, PNG sizes) from the master; delete the android and ios folders and 64x64.png it adds
pnpm --filter desktop tauri icon apps/desktop/branding/icon-master.png
```

## The icons of the shared page

The tab and home screen icons of share.pewit.my.id show the head only: at 16 px the whole bird is a smudge. In the same
throwaway environment:

```sh
/tmp/iconenv/bin/python apps/desktop/branding/make_favicon.py apps/desktop/branding/icon-master.png services/share/viewer
```

## The menu bar icon

`src-tauri/icons/tray.png` is made from `tray.svg` (needs only `rsvg-convert`, from `brew install librsvg`):

```sh
rsvg-convert -w 44 -h 44 apps/desktop/branding/tray.svg -o apps/desktop/src-tauri/icons/tray.png
```

It is black with transparency (a macOS template image): the system colors it for light and dark menu bars. The two
tones of the bird (solid back, head and crest; light face and belly; solid eyes and beak) are made with the alpha
channel, so the light parts are cut out of the solid shapes with a mask, not drawn over them. It is the same lapwing as
the one in the notch (`features/mascot/Lapwing.tsx`); change one and look at the other.
