# Recipe: design proposal

Status: for review at the Milestone 1 gate. The language and sidecar parts are built and tested; so is the Unreal part, except for the compile check with the real engine. This page was drafted with AI.

## 1. The language on one page

```
script Turret

enum State = Idle, Firing

prop range = 12.0 in 1 to 50  # shown in the engine's editor
prop wait = 0.5
event fired(target: actor)

var state = State.Idle
var timer = 0

on tick(dt)
    timer = max(0, timer - dt)
    var foe = find("enemy")
    if foe = none or dist(foe.pos to self.pos) > meters(range)
        if state = State.Firing
            log("Lost it")
        state = State.Idle
        return
    state = State.Firing
    look_at(foe.pos)
    if timer <= 0
        emit fired(foe)
        timer = wait
```

The full grammar is in [grammar.ebnf](grammar.ebnf).

| Choice | Why |
|---|---|
| Blocks by indentation, no semicolons; a `:` at the end of the line is optional | The least to type |
| `var` is optional: the first `=` makes the variable | As in Python. A name that looks like a mistyped one gets a warning (R4009), and a variable made inside a function belongs to that function (R2015) |
| `list(…)`, `dictionary(k: v)`, `list of int`, `dictionary(text: int)` | Named in words, so nobody has to learn what each bracket means |
| `move_to(a to b by 2)`, `go_to(goal at speed)`, `clamp(hp from 0 to 100)` | Inputs of different kinds read as a sentence. Commas work too |
| `20%`, `20% of max_hp` | The way people say it |
| One main word, a few accepted others (`break`, `continue`, `print`, `leave`, `null`, `fn`, `recp`, `decimal`, `table`…) | Habits from other languages keep working, and a script keeps the words it was written with |
| `stop` and `skip` instead of `break` and `continue` | `continue` reads as "carry on here", which is the opposite of what it does |
| `none` (or `null`), and `x else y` as fallback | One way to say "nothing there" |
| `prop` / `var` / `const` | Set in the editor / private state / never changes |
| `on tick(dt)`, `event`, `emit` | Handlers, delegates and signals under one idea |
| `"Score: {score}"` | No joining of text and numbers by hand |
| Words of other languages (`nil`, `function`, `switch`, `&&`, `++`) are recognised | The message says the Recipe word and offers the fix |

### Traps that are gone

| Trap | In Recipe |
|---|---|
| Counting from 0 | Lists count from 1; arrays, for those who want them, from 0 (section 3) |
| `7 / 2` is 3 | `/` always gives a `float` |
| `-1 % 4` is -1 | It is 3, so counting backwards wraps around |
| Null references | `actor?` must be checked, or given a fallback, before use. The check is understood: after `if foe = none` + `return`, `foe` is safe. A destroyed actor counts as `none` |
| Two names for one list | Lists and maps are values: `b = a` is a copy. Function inputs cannot be changed |
| Changing a list while looping over it | The loop goes over the list as it was at the start |
| `if x = 5` | An error with a fix |
| `var timer = 0`, then `timer += dt` | `timer` becomes a `float` by itself |
| A variable that starts from a property misses the value set in the editor | Variables start after the properties are set, just before `on start` |
| Reading past the end of a list crashes | Reported with its node, gives the empty value, and the game goes on |

### Types

`float` (64-bit), `int` (32-bit), `bool`, `text`, `vec2`, `vec3`, `actor`, enums, `list of T`, `array of T`, `dictionary(K: V)`, `T?`. The only automatic changes are `int` to `float` and `T` to `T?`. Types of variables, functions and their inputs are worked out from use; a written type always wins.

## 2. Space and units

Unreal is Z-up in centimetres, Godot is Y-up in metres. Recipe does **not** convert `vec3` values behind your back, because then numbers in a script would not match the numbers in the editor. Scripts that should run in both engines use:

- `UP`, `RIGHT`, `FORWARD`: the directions of the engine
- `meters(3)`: 3 in Godot, 300 in Unreal
- `from_ground(vec2)` / `to_ground(vec3)`: between a position on the ground (right, forward) and the world

Most scripts need no vectors at all. `go_to`, `go_toward`, `go_away_from`, `walk_with_keys`, `distance_to`, `is_near` and `is_facing` take an actor or a point, and count in metres in every engine.

All three samples are written this way, and the tests play the movement sample with both sets of axes.

## 3. Lists count from 1, arrays from 0

They are one kind of value with two ways of counting, and the brackets always show which one you are looking at:

| | `list` | `array` |
|---|---|---|
| Make one | `list("sword", "key")` | `["sword", "key"]` or `array("sword", "key")` |
| The first item | `bag(1)`, round | `row[0]`, square |
| `for item at i in …` | i is 1, 2, 3… | i is 0, 1, 2… |
| `.find`, `.insert(x at i)`, `.remove_at(i)` | from 1 | from 0 |

- Either can be given where the other is asked for. A copy is made, as always, and it counts the way its new place says.
- The wrong brackets are an error with a fix (R3036, R3037), so a script never looks as if it counts one way and does the other.
- A loop position from one used in the other gives a warning (R4008). A position that travels through a variable is not noticed.
- Dictionaries use round brackets: `prices("apple")`.

| Recipe | Unreal C++ | GDScript | C# |
|---|---|---|---|
| `bag(1)`, `row[0]` | `Bag[0]`, `Row[0]` | `bag[0]`, `row[0]` | `Bag[0]`, `Row[0]` |
| `bag(i)` | `Bag[I - 1]` | `bag[i - 1]` | `Bag[I - 1]` |
| `row[i]` | `Row[I]` | `row[i]` | `Row[I]` |
| `for i in 1 to 10` | `for (int32 I = 1; I <= 10; ++I)` | `for i in range(1, 11)` | `for (int I = 1; I <= 10; I++)` |

Both become the engine's own array. The `- 1` is worked out in advance for fixed numbers. Where a position cannot be proven to be inside the list, the generated code goes through a checked helper. Ranges include both ends in every form, `range(1, 10)` too: GDScript and Python stop at 9 there, which the manual points out.

## 4. The sidecar

```
Turret.recp           the script, as text                        (you edit this)
Turret.recp.ir.json   the same tree + node IDs + node positions   (kept by the tools)
```

- **Schema:** [`schema/recipe-ir.v1.schema.json`](../../schema/recipe-ir.v1.schema.json), made from the same node table that drives the validator, the graph view and the random tests.
- **IDs** are random and never come from position or content. Text has no IDs in it, so when a script was edited as text, the parser matches the new tree with the sidecar: equal lines first, then lines alike, then lines that moved. Renaming, reordering and wrapping lines in an `if` keep the IDs.
- **Comments and blank lines** belong to the node they stand above (`lead`), end (`trail`) or close (`tail`).
- **Who wins:** the tools always write both files together. If only the text changed (another editor, a Git merge), the text decides what the script says, and the sidecar keeps the IDs and positions. If the sidecar is lost, only positions are lost.
- **Lossless means:** IR → text → IR gives an identical document, IDs and positions included, when the sidecar is there. Without it, everything but IDs and positions. The first formatting of hand-typed text tidies spaces and collapses several blank lines into one.
- **Versions:** a change of shape adds 1 to `version`, adds one step to `migrations` in `codec.ts`, keeps the old schema file, and adds a file of the old version to the tests. Newer files are refused with a clear message.

A piece of a real one (from [`mover.recp.ir.json`](../../code/samples/movement/mover.recp.ir.json)), for `rise = 0`:

```json
{
  "id": "n9y3gs0eeq",
  "kind": "assign",
  "op": "=",
  "target": { "id": "n5aghnhtul", "kind": "ref", "name": "rise" },
  "value": { "id": "noj8wemwm2", "kind": "int", "value": "0" }
}
```

The **node view** gets a third form, a flat list of nodes and wires (`toGraph` / `fromGraph`). Lines that run one after the other are joined by `flow` wires, values by `value` wires. It holds exactly what the IR holds.

## 5. Unreal: component and prelude (built in Milestone 2)

One script becomes one `UActorComponent` subclass: `script Mover` becomes `UMoverRecipe` in `MoverRecipe.h` and `MoverRecipe.cpp`. The ending keeps it apart from classes you or Unreal already have. See the real output for the samples in [tests/golden/unreal](../../code/tests/golden/unreal).

| Recipe | C++ |
|---|---|
| `float`, `int`, `bool`, `text` | `double`, `int32`, `bool`, `FString` |
| `vec2`, `vec3` | `FVector2D`, `FVector` |
| `list of T`, `array of T`, `dictionary(K: V)` | `TArray<T>`, `TArray<T>`, `TMap<K, V>` |
| `actor?` as a member | `UPROPERTY() TObjectPtr<AActor>`, checked with `IsValid` |
| `float?` and the like | `TOptional<double>` |
| `enum State` | `UENUM(BlueprintType) enum class E<Script>Recipe_State : uint8` |
| `event` / `emit` | Dynamic multicast delegate / `Broadcast` |

`RecipePrelude.h` is written by hand, small and versioned (`RECIPE_PRELUDE_VERSION`). It holds only what is awkward to write in place: checked list access, division and `%` with Recipe's rules, `move_to` / `smooth_to`, `move` with collision, `go_to` and `nav_path` on the navigation mesh, `grid_path`, number formatting, and finding actors by tag. Everything else is plain C++. Generated files carry a hash of their content: if someone edited one, `recipe build` says so and leaves it alone.

### Godot: a node and a prelude (built in Milestone 3)

One script becomes one `Node`: `script Mover` becomes `MoverRecipe`, in `mover_recipe.gd` or `MoverRecipe.cs`. It acts on the 3D node above it, so a character can have several. See the real output in [tests/golden/godot](../../code/tests/golden/godot) and [tests/golden/csharp](../../code/tests/golden/csharp).

| Recipe | GDScript | C# |
|---|---|---|
| Names | As written | `JumpSpeed`, and `_jumpSpeed` for variables |
| `float`, `int`, `bool`, `text` | `float`, `int`, `bool`, `String` | `double`, `int`, `bool`, `string` |
| `list of T`, `dictionary(K: V)` | `Array[T]`, `Dictionary[K, V]` | `List<T>`, `Dictionary<K, V>` |
| `actor` | `Node3D`, checked with `is_instance_valid` | `Node3D?`, the same check |
| `float?` and the like | `Variant` | `double?` |
| `prop` | `@export` | `[Export]` |
| `event` / `emit` | `signal` / `.emit()` | `[Signal]` / `EmitSignal` |

### Listening to other scripts

`on Coin.scored(points)` hears the event `scored` of **every** actor with the script `Coin`, now or later. One more name at the end, as in `on Coin.scored(points, who)`, is the actor that sent it. Everyone hears an event before the next line of the sender runs. In Godot a script finds the others through a group, in C# and Unreal through an event that belongs to the class.

## 6. Licence: recommendation

**Recommended: (a) MIT for the whole Recipe repository**, plus a plain statement in the licence folder that generated code belongs to the user. The repository is set up this way now; it can still change, because nothing has been published.

| | (a) MIT everywhere | (a) Apache-2.0 everywhere | (b) GPL compiler + exception, MIT prelude |
|---|---|---|---|
| Generated code is the user's | Yes, simply | Yes, simply | Yes, but only through an exception everyone has to read and trust |
| Kitchen Suite (GPL-3.0-or-later) can include it | Yes | Yes | Yes |
| Unreal plugin | Fine | Fine | **Problem:** Epic's EULA has long forbidden combining the engine with GPL code. The plugin would need its own licence and could not share code with the compiler |
| Godot addon, VS Code extension | What people expect | Fine | Puts some studios off |
| Patent grant | No | Yes | Yes |
| Someone can make a closed fork | Yes | Yes | No |

The price of MIT is the last row: a company could sell a closed version. For a language whose value is that everyone can use it in every engine, adoption matters more. Epic published a rewritten EULA with Unreal 5.9 on 10 December 2026; its full text could not be opened from the build environment, so the GPL row rests on the earlier text. MIT is fine under both.

This is a technical recommendation, not legal advice.

## 7. Repository tree

```
packages/core                   parser, checker, formatter, IR codec, graph, builder API (no Node-only code)
packages/interpreter            reference interpreter, for tests only
packages/cli                    recipe check | format | sync | build
packages/node-view              the visual view, one web component
packages/transpiler-*           Unreal C++, GDScript, C#                      (Milestones 2 and 3)
editors/vscode                  VS Code extension notomm.recipe
plugins/godot/addons/recipe     Godot addon
plugins/unreal/Recipe           Recipe.uplugin
schema/                         JSON Schemas of every file format
tools/suite/recipe-release.json what a release contains, for suite-manifest.json
tools/suite/get-started.json    the Manager's "Get started with Recipe" page
docs/manual/en.html             the manual and installer guide
docs/design, docs/testing, docs/gates
samples/                        movement, inventory, chase; the game in Milestone 5
tests/golden, tests/support     expected output; random trees
tools/                          schema, manual and repository checks
```

## 8. Decided with the maintainer

- MIT for the whole repository.
- Lists from 1 and arrays from 0, side by side.
- Unreal Engine 5 first. Epic has announced that Unreal Engine 6 drops Blueprints and the Actor framework for Verse; a Verse target comes when UE6 can be tried.
- Scripts can listen to each other from Milestone 3 on.
