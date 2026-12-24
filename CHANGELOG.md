# Changelog

## 0.6.0 (not released)

### Added
- Click empty space between the nodes for a menu: type any part of a name, Recipe's or Blueprint's, or a whole line. What most likely comes next is on top, filled in with names that fit, and the menu shows where the node will be connected
- Wires can be pulled out of every pin, `else` included: to empty space for a new node, onto a node to move it there
- Values can be pulled as well: onto a field to use them, to empty space for a node that takes them
- On the nodes: new variables, settings, constants, enums and events, and deleting them; Ctrl+C, X, V and D; Space for the menu; F and *Fit* to see everything

### Changed
- Recipe has its own icon and accent colour, `#bf5670`, in the style of the Kitchen Suite: in VS Code, Godot, Unreal, the browser and the manual
- The name and the logo have a rule of their own, `TRADEMARKS.md`, as in the rest of the Kitchen Suite. The code stays under the MIT licence
- **`=` compares**, wherever there is nothing to store: `if lives = 0`. `==` is still read and becomes `=` when the script is saved. To store a comparison, use brackets: `won = (score = 10)`. The files next to the scripts (`.recp.ir.json`) and the code for Godot and Unreal are the same as before
- Suggestions wait for two letters, go away once a word is whole, and never take Enter: Tab takes one, Ctrl+Space shows everything
- Nodes can be dragged by any part, not only by the header
- After Delete, the next node is chosen

### Fixed
- *Fit* shows the whole script; before, it only went back to the top
- The keyboard works again on the nodes after a value was typed
- The inputs of a call no longer cover the lines below

## 0.5.0 (not released)

### Added
- Sample game *Midnight Snack*, for Godot and Unreal, with everything it does in Recipe
- `set_text`, `set_visible` and `restart_level`, in all three targets
- `npm run package` also makes the sample game, with the addon and the plugin in it

### Changed
- The Unreal style of the nodes in Godot now looks like the one in VS Code and Unreal
- The Unreal compile check also compiles the sample game, and says if the plugin was left out

### Fixed
- Loading the page in Unreal's tab again keeps the style and the names
- The names of an `enum` no longer print over each other in a narrow node

## 0.4.0 (not released)

### Added
- VS Code extension: colours, mistakes with fixes, suggestions, call help, layout on save, nodes next to the text, and building for Godot and Unreal
- Godot addon: a Recipe tab with text and nodes, building on save, a list of mistakes, *Add to Selected Node*
- Unreal plugin: a Recipe menu, building on save with Live Coding, a list of mistakes, a tab with text and nodes
- The node view as a web component, `<recipe-node-view>`
- `recipe serve`: the scripts of a folder in the web browser
- `recipe build` finds the folder for the code by itself in Godot and Unreal projects
- `npm run package`: all files of a release

### Changed
- Movement sample: jumping works on uneven floors

## 0.3.0 (not released)

### Added
- `recipe build --target=godot`: typed GDScript for Godot 4.4 and newer
- `recipe build --target=csharp`: C# for Godot 4 .NET
- Scripts can listen to each other: `on Coin.scored(points)`, with the sender as an optional last name
- `recipe check` and `recipe build` know the events of all scripts in a project, also when only one file is named

### Changed
- Unreal: `move` slides along walls instead of stopping dead
- Unreal: every event also exists as `<Event>Anywhere`, which other scripts use to listen

## 0.2.0 (not released)

### Added
- `recipe build --target=unreal`: one `UActorComponent` for each script, readable C++ for Unreal Engine 5, and the helper header `RecipePrelude.h`
- Files changed by hand are noticed and left alone; `--force` overwrites them
- Generated code names the node every line came from
- `tools/unreal-compile-check.ps1`: compiles the samples with every Unreal Engine 5 on a Windows PC
- `at speed 4`, `x: int = 5` without `var`
- Prototype of the node view: comment boxes, choosing several nodes, and a text panel with colours, indentation, pairs and suggestions
- Warnings for names and dictionary keys that differ only in capitals, because Unreal treats them as the same

### Changed
- `a(next()) += 1` works out `next()` once
- A destroyed actor is written as `none`
- `go_to` measures along the ground, like the other commands
- When a list changes, the new value is worked out before the place it goes to

## 0.1.0 (not released)

### Added
- The Recipe language: parser, checker with numbered messages and fixes, formatter
- The sidecar `*.recp.ir.json` with lasting node IDs, its JSON Schema, and the node graph form
- Builder API 1.0.0 for programs that write Recipe scripts
- Command line: `recipe check`, `recipe format`, `recipe sync`
- Three samples: movement, inventory, enemy chase
- Arrays that count from 0 and use square brackets, next to lists that count from 1 and use round ones
- Small words inside brackets: `move_to(a to b by 2)`, `go_to(goal at speed)`
- Percentages, and `of`: `20% of max_hp`
- Second accepted spellings, kept as written: `break`, `continue`, `leave`, `print`, `fn`, `recp`, `decimal`, `whole` and others
- `var` and the `:` at the end of a line are optional; answers in a `match` need no `case`
- `dictionary` (or `table`), `null` next to `none`
- Commands without vectors: `go_to`, `go_toward`, `go_away_from`, `walk_with_keys`, `distance_to`, `is_near`, `is_facing`
