<img src="docs/branding/icon-256.png" width="96" alt="">

# Recipe

**A scripting language for games, as text and as nodes.** Write a behaviour once and build it to Unreal C++, GDScript or C#.

[![VS Code](https://img.shields.io/badge/install-VS%20Code-0078d4?style=for-the-badge)](https://github.com/notomm/recipe/wiki#visual-studio-code)
[![Godot](https://img.shields.io/badge/install-Godot-478cbf?style=for-the-badge)](https://github.com/notomm/recipe/wiki#godot)
[![Unreal](https://img.shields.io/badge/install-Unreal-333333?style=for-the-badge)](https://github.com/notomm/recipe/wiki#unreal-engine)

https://github.com/user-attachments/assets/9bcb1bbf-85ea-487b-b59c-55853b18927e

**[Manual](https://github.com/notomm/recipe/wiki)** · **[Downloads](https://github.com/notomm/recipe/releases)**

<table>
<tr><th>As text</th><th>As nodes</th></tr>
<tr><td valign="top">

```
script Coin

event collected(by: actor)

on overlap(other)
    if other.has_tag("player")
        emit collected(other)
        destroy(self)
```

</td><td><img src="docs/images/node-view.png" width="520" alt="The same script as nodes"></td></tr>
</table>

Both are the same script: edit either one and the other follows. This works in VS Code, Godot and Unreal, each in its own window.

## Where it stands

| Milestone | State |
|---|---|
| 1. Language core, sidecar, command line | Done, see the [gate report](docs/gates/milestone-1.md) |
| 2. Unreal C++ | Done, compiles with Unreal Engine 5.9: see the [gate report](docs/gates/milestone-2.md) |
| 3. Godot: GDScript and C# | Done, run in Godot 4.7: see the [gate report](docs/gates/milestone-3.md) |
| 4. VS Code, Godot and Unreal integrations | Done: see the [gate report](docs/gates/milestone-4.md) |
| 5. A small game written in Recipe | Built, for review: see the [gate report](docs/gates/milestone-5.md) |

## Try it from source

Needs [Node.js](https://nodejs.org) 22.18 or newer.

```
cd code
npm install
npm test
npm run recipe -- check samples
```

In Windows PowerShell, write `npm.cmd` instead of `npm` if you see "running scripts is disabled on this system". The usual Command Prompt needs no change.

See your scripts as nodes in the browser: `npm run recipe -- serve --root=samples`.

`npm run package` makes the VS Code extension, the Godot addon and the Unreal plugin, in `dist-release`.

Build code for your game without them (more in the manual, for [Godot](https://github.com/notomm/recipe/wiki#building-for-godot) and [Unreal](https://github.com/notomm/recipe/wiki#building-for-unreal)):

```
npm run recipe -- build --target=godot  --out=path/to/MyGame/recipe path/to/scripts
npm run recipe -- build --target=csharp --out=path/to/MyGame/recipe path/to/scripts
npm run recipe -- build --target=unreal --out=path/to/MyGame/Source/MyGame/Recipe path/to/scripts
```

- [Manual](https://github.com/notomm/recipe/wiki), also as a page for [your own browser](docs/manual/en.html)
- **[Midnight Snack](code/samples/game/README.md)**, a small game for Godot and Unreal written in Recipe
- Samples: [movement](code/samples/movement/mover.recp), [inventory](code/samples/inventory/inventory.recp), [enemy chase](code/samples/chase/chaser.recp)
- [Checklists](docs/testing/README.md) for VS Code, Godot and Unreal
- [Design proposal](docs/design/proposal.md) and [grammar](docs/design/grammar.ebnf)
- [Builder API](code/packages/core/README.md), for programs that write Recipe scripts

## Part of the Kitchen Suite

Recipe belongs to the [Kitchen Suite](https://github.com/notomm/kitchen-suite), free and open tools for making games: Whisk, Pan, Spatula, Diffuser, Ladle and Colander. It has its own versions and works without them.

## Licence

[MIT](LICENSE). The code Recipe writes for you is yours: see [GENERATED-CODE.md](docs/GENERATED-CODE.md). The name Recipe and the quill logo are not part of the licence: a changed version needs a name and an icon of its own. See [TRADEMARKS.md](docs/TRADEMARKS.md).

Large parts of the code, the documentation and the tests were written with generative AI.
