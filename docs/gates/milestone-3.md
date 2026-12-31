# Gate report: Milestone 3, Godot and C#

Result: **built, and run in the real Godot**. Written with AI, from the test runs of 23 and 24 December 2026 (Linux, Node 22.24, Godot 4.7.2 and Godot 4.7.2 .NET without a window, .NET SDK 8.0).

## Check it yourself

In the Recipe folder, with your own game's folder in the third line:

```
npm.cmd ci
npm.cmd run build
npm.cmd run recipe -- build --target=godot --out=path\to\MyGame\recipe samples
```

Then, in Godot: a `CharacterBody3D` with a collision shape and something visible, a child node `MoverRecipe`, a camera, Play. Walk with WASD or the arrow keys, jump with Space. More in the [manual](../manual/en.html#godot).

**The compile check with the real Unreal Engine passed** on 24 December 2026 with 5.9.0, with the new events between scripts:

```
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1
```

## Built

- [The GDScript generator](../../code/packages/transpiler-gdscript/README.md) and [its prelude](../../code/packages/transpiler-gdscript/prelude/recipe_prelude.gd): typed code, Godot 4.4 and newer
- [The C# generator](../../code/packages/transpiler-csharp/README.md) and [its prelude](../../code/packages/transpiler-csharp/prelude/RecipePrelude.cs), for Godot 4 .NET
- `recipe build --target=godot` and `--target=csharp`, with the same protection for files changed by hand
- Scripts that listen to each other, in all three targets and in the node view: `on Coin.scored(points, who)`
- Start, tick, end, press, release and overlap work in all three targets
- [Manual: listening](../manual/en.html#listening), [building for Godot](../manual/en.html#godot)

## What it looks like

From [mover.recp](../../code/samples/movement/mover.recp):

```
on press "jump"
    if on_floor
        rise = meters(jump_speed)
        on_floor = false
```

The first line inside it, in [mover.recp.ir.json](../../code/samples/movement/mover.recp.ir.json), without its position in the node view:

```json
{
  "id": "nfs80q2jmm",
  "kind": "assign",
  "op": "=",
  "target": { "id": "nfwlq8xcyv", "kind": "ref", "name": "rise" },
  "value": {
    "id": "nkzsd9o6wq",
    "kind": "call",
    "name": "meters",
    "args": [{ "id": "n9lmzjrprr", "kind": "ref", "name": "jump_speed" }]
  }
}
```

GDScript:

```gdscript
func _on_press_jump() -> void: # @recipe-node: nafqx5au91
	if on_floor: # @recipe-node: nnrrwrtdg0
		rise = jump_speed # @recipe-node: nfs80q2jmm
		on_floor = false # @recipe-node: nd1boiaprf
```

C#:

```csharp
private void OnPressJump() // @recipe-node: nafqx5au91
{
    if (_onFloor) // @recipe-node: nnrrwrtdg0
    {
        _rise = JumpSpeed; // @recipe-node: nfs80q2jmm
        _onFloor = false; // @recipe-node: nd1boiaprf
    }
}
```

Unreal C++:

```cpp
void UMoverRecipe::RecipePressJump()
{
	if (bOnFloor) // @recipe-node: nnrrwrtdg0
	{
		Rise = JumpSpeed * 100.0; // @recipe-node: nfs80q2jmm
		bOnFloor = false; // @recipe-node: nd1boiaprf
	}
}
```

All three samples in full:

| Sample | GDScript | C# | Unreal C++ |
|---|---|---|---|
| [Movement](../../code/samples/movement/mover.recp) | [mover_recipe.gd](../../code/tests/golden/godot/mover_recipe.gd) | [MoverRecipe.cs](../../code/tests/golden/csharp/MoverRecipe.cs) | [.h](../../code/tests/golden/unreal/MoverRecipe.h) [.cpp](../../code/tests/golden/unreal/MoverRecipe.cpp) |
| [Inventory](../../code/samples/inventory/inventory.recp) | [inventory_recipe.gd](../../code/tests/golden/godot/inventory_recipe.gd) | [InventoryRecipe.cs](../../code/tests/golden/csharp/InventoryRecipe.cs) | [.h](../../code/tests/golden/unreal/InventoryRecipe.h) [.cpp](../../code/tests/golden/unreal/InventoryRecipe.cpp) |
| [Enemy chase](../../code/samples/chase/chaser.recp) | [chaser_recipe.gd](../../code/tests/golden/godot/chaser_recipe.gd) | [ChaserRecipe.cs](../../code/tests/golden/csharp/ChaserRecipe.cs) | [.h](../../code/tests/golden/unreal/ChaserRecipe.h) [.cpp](../../code/tests/golden/unreal/ChaserRecipe.cpp) |

## Tested here

255 automatic tests, all passing.

| What | How |
|---|---|
| GDScript and C# do what the script says | Run in Godot 4.7.2 and compared with the reference interpreter: log, events, positions, and problems down to the node. The three samples, seven more scripts, and 60 random scripts for each language on every run. In the last long runs: 1,000 random scripts in GDScript and 1,000 in C#, no difference |
| Unreal C++ still does | The same comparison with stand-in headers: 250 random scripts |
| Real physics | Sliding along a wall, touching and letting go of an `Area3D`, walking with real key presses, and going around a hole on a navigation mesh, in both languages |
| Godot accepts the files | Every file through `--check-only`, and the project opened in the Godot editor: no errors or warnings. C# compiles without warnings |
| Names | A script full of names that Godot, C# and Unreal already use |

Positions may differ by about 0.002: vectors in Godot have fewer digits than the numbers of the interpreter.

The comparison found real mistakes, all fixed. Most were about order: in `points + double_points()` GDScript looks at `points` only after the function has changed it, and C# does the same with a vector whose own method is called.

## Not tested here

- **The real Unreal Engine**, as in Milestone 2.
- **Playing in a window, and Windows:** Godot ran without a window on Linux. To run the Godot tests on Windows too: `$env:GODOT = "path\to\Godot_console.exe"`, then `npm.cmd test`.
- **Godot 4.4 to 4.6:** the code is written for 4.4 and newer, but only 4.7.2 was tried.

## Known gaps

- Godot is 3D only for now. A script on a 2D node says so in the output and does nothing.
- In C#, a script has to be a child of the 3D node. In GDScript it can also sit on the node itself.
- `on Coin.scored` hears every coin. For a single one, compare the sender inside.
- An event that carries lists of lists, or an `int?`, is no signal in C#, because Godot cannot hold it there. Other scripts still hear it.
- The build does not look for the `.recp` files itself when you save. That is Milestone 4.
