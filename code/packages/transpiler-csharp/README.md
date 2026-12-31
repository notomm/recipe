# Recipe to C#

Turns a checked script into one C# class for Godot 4 .NET: a `Node` that acts on the 3D node above it.

```ts
import { check } from '@kitchen-suite/recipe-core';
import { generateCSharp } from '@kitchen-suite/recipe-transpiler-csharp';

const { files, diagnostics } = generateCSharp(check(source).doc, { file: 'mover.recp' });
// files: { className: 'MoverRecipe', fileName: 'MoverRecipe.cs', source }, or null when there are errors
```

Most people use [`recipe build`](../../../docs/manual/en.html#godot) instead.

- `prelude/RecipePrelude.cs` is written by hand and copied next to the generated files. When generated code needs something new from it, raise `Version` there and `PRELUDE_VERSION` in `src/generate.ts`.
- [Golden files](../../tests/golden/csharp) show the output for the samples. After a change on purpose: `RECIPE_UPDATE_GOLDEN=1 npm test`, then read the difference.
- The tests compile the output with `dotnet`, run it in the real Godot .NET without a window, and compare every log line, event and problem with the reference interpreter. They need the .NET SDK, and `godot-mono` on the path or `GODOT_MONO` set to the program, and are skipped otherwise. `RECIPE_FUZZ_CSHARP=500` tries more random scripts.
- `src/taken.ts` lists what a `Node` of Godot 4.7.2 already has. A script that uses one of those names gets a number behind it.
