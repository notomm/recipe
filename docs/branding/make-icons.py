#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT
"""Makes every icon of Recipe from the three masters in this folder, and puts each where it is used.
Run it after changing a master:  python3 docs/branding/make-icons.py
Needs rsvg-convert (librsvg) and Pillow."""
import io, pathlib, subprocess
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
WINDOWS = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]


def draw(name, size):
    png = subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), str(HERE / name)], check=True, capture_output=True).stdout
    return Image.open(io.BytesIO(png)).convert('RGBA')


for size in (256, 1024):
    draw('icon.svg', size).save(HERE / f'icon-{size}.png')
# Every size drawn from the SVG, not made smaller from the biggest, so that small ones are sharp.
pictures = [draw('icon.svg', s) for s in WINDOWS]
pictures[-1].save(HERE / 'icon.ico', sizes=[(s, s) for s in WINDOWS], append_images=pictures[:-1])

draw('icon.svg', 256).save(ROOT / 'editors/vscode/media/icon.png')
draw('icon.svg', 128).save(ROOT / 'plugins/unreal/Recipe/Resources/Icon128.png')
for to in ('editors/vscode/media/file.svg', 'plugins/godot/addons/recipe/icon.svg', 'plugins/unreal/Recipe/Resources/Mark.svg'):
    (ROOT / to).write_text((HERE / 'mark.svg').read_text(encoding='utf-8'), encoding='utf-8', newline='\n')
print('Icons made.')
