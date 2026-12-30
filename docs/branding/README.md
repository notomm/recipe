# Icons and colours

Recipe follows the [style guide of the Kitchen Suite](https://github.com/notomm/kitchen-suite/blob/main/docs/KITCHEN_SUITE_GUIDE.md): an accent colour, a dark backdrop of the same hue, and a one-line mark.

The mark is an R that is also a quill: people wrote recipes with one, and scripts. The stem is the shaft, the two rounds are the feather, and the notch between them is where it splits.

| | |
|---|---|
| Accent | `#bf5670` |
| Accent for text on dark grey | `#dc8a9d` |
| Backdrop | `#300a15` |

| File | What it is | Where it goes |
|---|---|---|
| `icon.svg`, `icon-256.png`, `icon-1024.png`, `icon.ico` | The icon, on its dark square | Shops, download pages, the Manager, the cover of the manual, the tab of a web browser |
| `mark.svg` | The bare mark | Inside programs, and wherever an icon is only 16 pixels: tabs, menus, lists of files |
| `recp.svg`, `recp.ico`, `recp.icns` | The icon of a `.recp` file, like those of `.wsk` and `.pan` | Windows, macOS and Linux, once a program opens these files |

`python3 docs/branding/make-icons.py` makes the others from the three SVG files and copies them into the VS Code extension and the two plugins. `recp.*` comes from `make-file-icons.py` of the suite.

The accent marks what is chosen or switched on. It is a neighbour of the red of mistakes, so it is never used for a wire, a frame or a place to drop something on; those are white in the Kitchen style.

The pictures here are the logo. They are not under the MIT licence: see [TRADEMARKS.md](../TRADEMARKS.md). `make-icons.py` is.
