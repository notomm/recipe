# Reference interpreter

Defines what a Recipe script does. Only the tests use it: each target has to behave the same. `World` stands in for the engine, with Godot or Unreal axes and units.

```ts
const world = new World({ engine: "unreal", seed: 1 });
const run = new Runner(doc, { world, props: { speed: 4 } }).start();
run.press("jump").tick(1 / 60);
run.trace(); // what was logged, emitted and went wrong
```
