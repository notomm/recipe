# Recipe for Unreal Engine 5

Write game scripts as text or as nodes inside Unreal. Every `.recp` file becomes a C++ component that you add to an actor or Blueprint.

Needs a C++ project, the C++ tools of Visual Studio, and [Node.js](https://nodejs.org) 22 or newer. How to install and use it: [manual](../../../../docs/manual/en.html#install-unreal).

| In the *Recipe* menu of the toolbar | |
|---|---|
| Open Scripts and Nodes | A tab with every script, as text and as nodes |
| Build Scripts | Turns all scripts into C++, then compiles with Live Coding |
| Rebuild on Save | The same every time a `.recp` file is saved, also from VS Code |
| Show Mistakes | A click opens the script on that line |

The compiler is `Resources/recipe.mjs`, made by `npm run build` in the Recipe repository and put here by `npm run package`. The plugin talks to it over the computer's own network address, with a key that changes every time. The node view is the page this compiler serves, in Unreal's built-in browser.
