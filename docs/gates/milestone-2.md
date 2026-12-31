# Gate report: Milestone 2, Unreal C++

Result: **done**. On 24 December 2026 the compile check passed on a Windows PC with Unreal Engine 5.9.0: 47 seconds, no warnings in Recipe's files. Below is the report from before that check. Written with AI, from the test runs of 23 December 2026 (Linux, Node 22.24, g++ 13.3).

## The one check left

On Windows, with Unreal Engine 5 and Visual Studio's "Desktop development with C++", in the Recipe folder:

```
npm.cmd ci
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1
```

It finds every installed Unreal Engine 5, writes C++ for the samples and the conformance scripts into a small project in the temporary folder, compiles it, and prints PASS or FAIL with the first errors for each version. The first run takes a few minutes for each version. If Unreal is not found: add `-Engine D:\UE_5.6` with your folder.

## Built

- [The C++ generator](../../code/packages/transpiler-unreal-cpp/README.md): one `UActorComponent` for each script. All of the language so far is covered
- [`RecipePrelude.h`](../../code/packages/transpiler-unreal-cpp/prelude/RecipePrelude.h), written by hand
- `recipe build --target=unreal`, with protection for files changed by hand
- [The fixture project](../../code/tests/unreal-fixture/README.md) and [the compile script](../../code/tools/unreal-compile-check.ps1)
- [Manual section](../manual/en.html#unreal)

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
  "target": {
    "id": "nfwlq8xcyv",
    "kind": "ref",
    "name": "rise"
  },
  "value": {
    "id": "nkzsd9o6wq",
    "kind": "call",
    "name": "meters",
    "args": [
      {
        "id": "n9lmzjrprr",
        "kind": "ref",
        "name": "jump_speed"
      }
    ]
  }
}
```

In [MoverRecipe.cpp](../../code/tests/golden/unreal/MoverRecipe.cpp):

```cpp
// @recipe-node: nafqx5au91
void UMoverRecipe::RecipePressJump()
{
	if (bOnFloor) // @recipe-node: nnrrwrtdg0
	{
		Rise = JumpSpeed * 100.0; // @recipe-node: nfs80q2jmm
		bOnFloor = false; // @recipe-node: nd1boiaprf
	}
}
```

All generated files: [tests/golden/unreal](../../code/tests/golden/unreal).

## Tested here

222 automatic tests, all passing.

| What | How |
|---|---|
| The C++ does what the script says | Compiled with g++ against stand-in Unreal headers, run, and compared with the reference interpreter: log, events, positions, and problems down to the node. The three samples, four scripts that use every built-in name, and 30 random scripts on every run; 600 more in the last long run |
| Clean C++ | Unused variables, hidden names and lossy whole-number conversions are errors in that build; undefined behaviour stops the program |
| Unreal's header rules | `*.generated.h` last, `GENERATED_BODY`, the `_API` macro, no templates in generated headers |
| Names | No clash with Unreal's members, C++ words, or names that differ only in capitals |
| Source map | Every node named in the C++ exists, and every declaration and statement is named |
| Changed files | Left alone with a warning; Windows line ends do not count as a change |
| The compile script | Run in PowerShell 7 on Linux with pretend engines, one that passes and one that fails |

Comparing the two runs paid off. It found C++ that worked out inputs in another order than the script, C++ that did not compile for `+=` on an `int?`, and mistakes in the reference interpreter, such as working out the position in `a(next()) += 1` twice. All are fixed.

## Not tested here

- **The real Unreal Engine:** neither compiling nor playing. Stand-in headers cannot show whether Unreal's header tool accepts the files.
- **The script on Windows**, in Windows PowerShell 5.1.
- **In the editor:** input, collision and `go_to` on a real navigation mesh. See the [checklist](../testing/unreal.md).

## Known gaps

- Input reads the older Action Mappings, not Enhanced Input.
- Names, dictionary keys and tags ignore capitals in Unreal. Recipe warns about names and written-out keys that differ only in capitals; it cannot check tags and keys made while the game runs.
- Whole numbers beyond about two thousand million wrap around without a message, and a function that calls itself without end crashes. The interpreter reports both.
- A script that was renamed or deleted leaves its old C++ files behind.
- Scripts still cannot listen to each other's events; that is part of Milestone 3.
