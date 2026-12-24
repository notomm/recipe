# VS Code

You need `recipe-vscode-<version>.vsix`.

| | Do | You should see |
|---|---|---|
| 1 | *Extensions* (Ctrl+Shift+X) ▸ **⋯** at the top ▸ *Install from VSIX…* ▸ the file | "Completed installing" |
| 2 | *File ▸ Open Folder…*: the `samples` folder of Recipe, or a Godot or Unreal project with `.recp` files. Open `mover.recp` | Coloured text, and a Recipe picture on the file |
| 3 | At the end, type `on ti`, Tab, Enter, `if on_`, Tab, Enter | Suggestions from the second letter on, and each new line one step further in. Enter never takes a suggestion |
| 4 | Type `destroy(` | The inputs of the call above the text |
| 5 | Type `ris = 1`, wait a second | A red line under it. *Quick Fix* (Ctrl+.) offers `rise` |
| 6 | Ctrl+Z until it is as before. Point at `move` | An explanation |
| 7 | Ctrl+click on a variable | The place where it is made |
| 8 | Ctrl+Alt+N, or the graph button at the top right | Nodes next to the text |
| 9 | Change a number on a node, Enter | The text changes too |
| 10 | Change the text | The node changes too |
| 11 | On the nodes: drag a frame around two steps, press C, type a title | A titled box, and a `#` line in the text |
| 12 | On the nodes: click empty space, type `print`, Enter | A menu that says where the node goes, then the new node with its value open |
| 13 | Press **+ else** on an `if`, Escape, then drag the white pin of *else* to empty space | The same menu; the node lands inside *else* |
| 14 | Drag a variable from the first node onto a field | Its name is in the field |
| 15 | Write `if on_floor == true`, Ctrl+S | It becomes `if on_floor = true` |
| 16 | Put spaces around something, Ctrl+S | The layout is tidy again |
| 17 | In a Godot or Unreal project: Ctrl+Shift+P ▸ *Recipe: Build for …* | A message with the folder, and the code in it |
