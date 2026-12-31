# Gate report: Milestone 4, VS Code, Godot and Unreal

Result: **built.** VS Code and Godot run in the real editors. On 24 December 2026 the compile check with the plugin passed on a Windows PC with Unreal Engine 5.9.0. Below is the report from before that check. Written with AI, from the test runs of 24 December 2026 (Linux, Node 22.24, VS Code 1.151 in its browser edition, Godot 4.7.2 and Godot 4.7.2 .NET).

## Check it yourself

The Unreal compile check now covers the plugin too. In the Recipe folder:

```
npm.cmd ci
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1
```

Then the checklists, 5 to 10 minutes each: [VS Code](../testing/vscode.md), [Godot](../testing/godot.md), [Unreal](../testing/unreal.md).

`npm.cmd run package` makes the files to install, in `dist-release`.

## Built

- [VS Code extension](../../code/editors/vscode/README.md), with its [language server](../../code/packages/lsp/README.md)
- [Godot addon](../../code/plugins/godot/addons/recipe/README.md)
- [Unreal plugin](../../code/plugins/unreal/Recipe/README.md)
- [The node view](../../code/packages/node-view/README.md) as one component, and the [editor help](../../code/packages/language/README.md) all three share: colours, indentation, suggestions, call help
- `recipe serve`: the compiler in the background for Godot and Unreal, and the nodes in a web browser
- `npm run package`: extension, addon, plugin, command line and their checksums
- [Manual: installing](../manual/en.html#install)

## Checks

| Check | State |
|---|---|
| Lint and all automatic tests | 275 of 275 pass here |
| VS Code 1.151: colours, suggestions, call help, indentation, layout on save, nodes and text in both directions, *Build for Godot* | Done here by script, in the real editor (browser edition) |
| VS Code on Windows | **To do**: [checklist](../testing/vscode.md) |
| Godot 4.7.2: building on save, typing, node changes, dragging, comments, undo, mistakes, *Add to Selected Node*, new `prop` in the Inspector | Done here by script, in the real editor |
| Godot 4.7.2 .NET: the addon writes C# | Done here |
| Godot on Windows | **To do**: [checklist](../testing/godot.md) |
| Unreal: C++ from the scripts, 5.9.0 | Passed on a Windows PC, 24 December 2026 |
| Unreal: the plugin | **Not compiled yet.** `powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1`, then the [checklist](../testing/unreal.md) |
| The page inside Unreal | Runs in Chrome. If Unreal's own browser is too old for it, the tab says so and offers the normal web browser |
| Windows and Linux in GitHub Actions | Prepared, runs at the first push |

## Decisions

- **Godot draws the nodes itself.** Godot has no browser inside, so the tab is written in GDScript. It takes its nodes and edits from the same compiler, so it cannot disagree with the others.
- **The Godot view is a tab next to 2D, 3D and Script** instead of a dock, because a dock is too narrow for text and nodes together.
- **Node.js is needed for Godot and Unreal**, not for VS Code, which brings its own.
- **The background compiler** answers only this computer, wants a key that is new every time, stays inside the project folder, and ends with the editor.
- **Files changed by hand** are left alone in all three editors.

## Known limits

- Unreal: a project without C++ cannot use Recipe; the plugin says how to add it. If a new script or `prop` does not show up after Live Coding, restart Unreal.
- The Unreal plugin zip for a release has to be made on a PC with Unreal: `tools\unreal-plugin-build.ps1`. Until then there is a *source* zip, which Unreal compiles when the project opens.
- The command line zips need Node.js.
- Nodes arrange themselves; placing them by hand is still open.
- The Kitchen Suite Manager does not know Recipe yet; its data is in [`tools/suite/`](../../code/tools/suite/recipe-release.json).

## Next

Milestone 5: a small complete game, with everything it does written in Recipe, first in Godot and then in Unreal.
