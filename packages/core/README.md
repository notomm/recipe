# Recipe core and builder API

Everything about the language, without any Node-only code.

```ts
import { check, print, encode, script, x } from '@kitchen-suite/recipe-core';
```

## Builder API 1.0.0

For programs that write Recipe scripts from code. It follows semantic versioning on its own (`BUILDER_VERSION`): existing calls keep working within 1.x.

```ts
const result = script('CapeSway')
  .header('Made by Diffuser.')
  .prop('stiffness', 8.5, { range: [0, 50] })
  .var('sway', x.vec3(0, 0, 0))
  .on('tick', (b) => b
    .set('sway', 'smooth_to(sway, vec3(0, 0, 0), stiffness, dt)')
    .if('sway.length < 0.01', (t) => t.do('log', x.text('settled'))), { args: ['dt'] })
  .build();

result.recp;         // text for CapeSway.recp
result.ir;           // text for CapeSway.recp.ir.json
result.diagnostics;  // empty when the script is fine
```

- **Strings are Recipe code** wherever a value is expected: `'speed * dt'`. For a text, use `x.text('…')`. Never build code from text a user typed; pass it through `x.text`.
- **Script:** `header`, `comment`, `const`, `prop`, `var`, `enum`, `event`, `fn`, `on`, `build`.
- **Block:** `var`, `set`, `do`, `if`, `ifs`, `each`, `range`, `repeat`, `while`, `match`, `stop`, `skip`, `return`, `emit`, `comment`, `gap`.
- **Values:** `x.code`, `int`, `float`, `text`, `bool`, `none`, `self`, `ref`, `call`, `method`, `member`, `item`, `at`, `not`, `op`, `vec2`, `vec3`, `list`, `array`, `dictionary`.
- **Exporting again:** pass the document of the last export, `build({ previous })`, and nodes keep their IDs and positions.
- A name or value that cannot exist in Recipe throws `RecipeBuildError` at once. Wrong types come back in `diagnostics`.

## Reading and checking

| Function | Use |
|---|---|
| `check(text, { previous })` | Reads and checks. `diagnostics` have a number, a place and a node; `messageOf(d)` gives the words |
| `format(text)` | The standard layout |
| `print(doc)`, `encode(doc)`, `decode(json)` | To text, to the sidecar, from the sidecar |
| `toGraph(doc)`, `fromGraph(graph)` | To and from the visual form |
| `analyze(script)` | Types, names and functions, for the transpilers and editors |

When `complete` is false, the text has mistakes that hide lines: show the diagnostics and do not save the tree.
