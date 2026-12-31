# Recipe to Unreal C++

Turns a checked script into one `UActorComponent` for Unreal Engine 5.

```ts
import { check } from '@kitchen-suite/recipe-core';
import { generateUnreal } from '@kitchen-suite/recipe-transpiler-unreal-cpp';

const { files, diagnostics } = generateUnreal(check(source).doc, { module: 'MyGame', file: 'mover.recp' });
// files: { className: 'UMoverRecipe', baseName: 'MoverRecipe', header, source }, or null when there are errors
```

Most people use [`recipe build`](../../../docs/manual/en.html#unreal) instead.

- `prelude/RecipePrelude.h` is written by hand and copied next to the generated files. When generated code needs something new from it, raise `RECIPE_PRELUDE_VERSION` there and `PRELUDE_VERSION` in `src/generate.ts`.
- [Golden files](../../tests/golden/unreal) show the output for the samples. After a change on purpose: `RECIPE_UPDATE_GOLDEN=1 npm test`, then read the difference.
- The tests compile the output with `g++` and [stand-ins for Unreal's headers](../../tests/unreal-mock/include/CoreMinimal.h), run it, and compare every log line, event and problem with the reference interpreter. `RECIPE_FUZZ_CPP=250` tries more random scripts.
- [`tools/unreal-compile-check.ps1`](../../tools/unreal-compile-check.ps1) compiles it with the real engine.
