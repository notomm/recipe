# Recipe for Godot

Write game scripts as text or as nodes inside Godot. Every `.recp` file becomes GDScript (or C#) the moment you save it.

Needs Godot 4.4 or newer and [Node.js](https://nodejs.org) 22 or newer. Copy this folder to `addons/recipe` in your project and switch it on under *Project ▸ Project Settings ▸ Plugins*. A tab **Recipe** appears at the top, next to 2D, 3D and Script. How to use it: [manual](https://github.com/notomm/recipe).

- Colours, suggestions, indentation and the inputs of a call while you type
- Nodes next to the text: click a value to change it, + to add a step, drag a node onto a +, C for a comment
- *Add to Selected Node* puts the script on the 3D node you chose
- All mistakes of the project in one list; a click goes there

| Project Settings ▸ Recipe | |
|---|---|
| Build ▸ Language | GDScript or C# |
| Build ▸ Folder | Where the built scripts go: `res://recipe` |

The compiler is `bin/recipe.mjs`. It runs in the background while Godot is open, only answers this computer, and only touches `.recp` files and their builds. Part of the Kitchen Suite, MIT licence; the code Recipe writes for you is yours. Large parts were written with generative AI.
