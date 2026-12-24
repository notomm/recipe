# Recipe for VS Code

**A scripting language for games, as text and as nodes.** Write a behaviour once and build it to GDScript, C# or Unreal C++.

- Colours, mistakes underlined while you type, with a fix where there is one
- Suggestions after two letters: Tab takes one, Enter is always a new line, Ctrl+Space shows everything. The inputs of a call, and explanations when you point at a name, *Go to Definition*, also into other scripts
- Indentation as you type, and a tidy layout when you save
- **Nodes next to the text:** press the graph button at the top right of a `.recp` file, or Ctrl+Alt+N. Both sides are the same script. Click empty space to add a node, or drag a wire out of a pin
- Ctrl+Shift+P, then *Recipe: Build for Godot (GDScript)*, *Godot (C#)* or *Unreal (C++)*

You do not need Node.js or anything else.

| Setting | |
|---|---|
| `recipe.buildOnSave` | Build every time you save: `godot`, `csharp` or `unreal` |
| `recipe.output` | Where the code goes. Without it: `recipe` in a Godot project, `Source/<Module>/Recipe` in an Unreal project |

Recipe is part of the [Kitchen Suite](https://github.com/notomm/kitchen-suite). [Manual and source](https://github.com/notomm/recipe). MIT licence; the code Recipe writes for you is yours. The name and the logo [are not part of the licence](https://github.com/notomm/recipe/blob/main/TRADEMARKS.md). Large parts were written with generative AI.
