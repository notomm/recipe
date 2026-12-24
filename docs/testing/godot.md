# Godot

You need Godot 4.4 or newer, [Node.js](https://nodejs.org) 22 or newer, and `recipe-godot-addon-<version>.zip`.

| | Do | You should see |
|---|---|---|
| 1 | Close Godot. Unzip into your project, so that `addons/recipe` is next to `project.godot`. Open the project | |
| 2 | *Project ▸ Project Settings ▸ Plugins*: switch on **Recipe** | A tab **Recipe** at the top, next to 2D, 3D and Script |
| 3 | In the tab: *New Script…*, or put a sample in the project | The script as text and as nodes |
| 4 | Type a few lines | Colours, indentation, suggestions, and the inputs of a call after `(` |
| 5 | Change a value on a node, Enter | The text changes too |
| 6 | Click empty space between the nodes, type `print`, Enter | A menu that says where the node goes, then a new node and a new line |
| 7 | Drag the white pin of an *else* to empty space, and a variable from the first node onto a field | The menu for inside *else*; the name in the field |
| 8 | Drag a node onto another **+** | It moves, in the text too |
| 9 | Ctrl+Z, a few times | One step back each time |
| 10 | Write a mistake, for example `x = = 1` | It is in the list below; a click goes there |
| 11 | Repair it, Ctrl+S | "Built", and a new file in `res://recipe` |
| 12 | In the *Scene* panel choose a 3D node, then *Add to Selected Node* | A child node with your script; its `prop` values are in the Inspector |
| 13 | Add `prop size = 2.0` at the top, save, select that child | `size` is in the Inspector |
| 14 | Play | The script works |
| 15 | Change the `.recp` file in another program, for example VS Code, and save | Godot builds it by itself |

For C#: *Project Settings ▸ Recipe ▸ Build ▸ Language* ▸ *C#*, save a script, then press the hammer.
