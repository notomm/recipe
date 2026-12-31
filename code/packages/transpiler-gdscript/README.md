# Recipe to GDScript

Turns a checked script into one typed GDScript file for Godot 4.4 and newer: a `Node` that acts on the 3D node it is on or under.

```ts
import { check } from '@kitchen-suite/recipe-core';
import { generateGodot } from '@kitchen-suite/recipe-transpiler-gdscript';

const { files, diagnostics } = generateGodot(check(source).doc, { file: 'mover.recp' });
// files: { className: 'MoverRecipe', fileName: 'mover_recipe.gd', source }, or null when there are errors
```

Most people use [`recipe build`](../../../docs/manual/en.html#godot) instead.

- `prelude/recipe_prelude.gd` is written by hand and copied next to the generated files. When generated code needs something new from it, raise `VERSION` there and `PRELUDE_VERSION` in `src/generate.ts`.
- [Golden files](../../tests/golden/godot) show the output for the samples. After a change on purpose: `RECIPE_UPDATE_GOLDEN=1 npm test`, then read the difference.
- The tests run the output in the real Godot, without a window, and compare every log line, event and problem with the reference interpreter. They need `godot` or `godot4` on the path, or `GODOT` set to the program, and are skipped otherwise. `RECIPE_FUZZ_GODOT=500` tries more random scripts.
- `src/taken.ts` lists the names Godot 4.7.2 already uses. A script that uses one gets a `_` behind it.

Two things about GDScript shape the output. It looks at a variable when it gets to the operator, not when it passes the name, so `points + double_points()` needs `R.now(points)`. And lists are shared, while Recipe copies them, so a `.duplicate(true)` stands wherever somebody could notice.
