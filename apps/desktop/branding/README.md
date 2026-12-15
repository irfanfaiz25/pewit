# Branding

The Pewit app icon and menu bar icon. These files are **not** under the Apache-2.0 license of the
code; see [TRADEMARKS.md](../../../TRADEMARKS.md).

| File                 | What                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `lapwing-source.png` | The chosen artwork (a lapwing on a paper tile), as it was generated. The only hand-picked input. |
| `icon-master.png`    | The app icon on the macOS grid: 1024 px, transparent, an 824 px tile with room for the shadow.   |
| `make_icons.py`      | Makes `icon-master.png` and the menu bar icon from the source.                                   |

## Rebuild the icons

The script needs Pillow and NumPy; use a throwaway environment, they are not project dependencies.

```sh
python3 -m venv /tmp/iconenv && /tmp/iconenv/bin/pip install pillow numpy
mkdir -p /tmp/icons && /tmp/iconenv/bin/python apps/desktop/branding/make_icons.py \
  apps/desktop/branding/lapwing-source.png /tmp/icons
cp /tmp/icons/icon-master.png apps/desktop/branding/icon-master.png
cp /tmp/icons/tray.png apps/desktop/src-tauri/icons/tray.png

# the whole set (.icns, .ico, PNG sizes) from the master; delete the android and ios folders and 64x64.png it adds
pnpm --filter desktop tauri icon apps/desktop/branding/icon-master.png
```

The menu bar icon (`src-tauri/icons/tray.png`) is a black silhouette with transparency (a macOS
template image): the system colors it for light and dark menu bars.
