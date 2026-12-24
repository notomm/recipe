# Unreal

You need Unreal Engine 5.4 or newer, the C++ tools of Visual Studio, [Node.js](https://nodejs.org) 22 or newer, and a project **with C++**. A Blueprint project becomes one with *Tools ▸ New C++ Class…* (any class).

First, does it compile? In the Recipe folder:

```
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1
```

| | Do | You should see |
|---|---|---|
| 1 | Close Unreal. Unzip the plugin into the folder `Plugins` of your project (make the folder if needed), so that you get `Plugins/Recipe/Recipe.uplugin` | |
| 2 | Open the project. With the *source* zip, Unreal asks to rebuild the missing modules: *Yes* | After a few minutes, a **Recipe** button in the toolbar |
| 3 | *Recipe ▸ New Script* | A tab with the text and the nodes |
| 4 | Type a few lines | Colours, indentation, suggestions |
| 5 | Change a value on a node, Enter. Click empty space, type `print`, Enter | The text changes too; a menu, then a new node |
| 6 | Ctrl+S in the tab | "Recipe: built. Live Coding compiles it now.", then Live Coding's own message |
| 7 | *Recipe ▸ Show Mistakes* | A list. If it says that a module is missing in your `.Build.cs`, add it, close Unreal and open the project again |
| 8 | Choose an actor, *Add* in the Details panel, search for the name of your script | It is there, under *Recipe*, with its `prop` values |
| 9 | Play | The script works |
| 10 | Write a mistake and save | "Some scripts have mistakes". *Show* opens the list; a click goes to the line |
| 11 | Change the `.recp` file in VS Code and save | Unreal builds it by itself |
| 12 | *Recipe ▸ Rebuild on Save* off, save again | Nothing happens until *Build Scripts* |

If the tab says that the browser inside Unreal is too old, press *Open in Your Web Browser*. It is the same page, and Unreal builds what you save there.
