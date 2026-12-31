# Gate report: Milestone 1, language core and sidecar

Result: **passed**. Written with AI, from the test runs of 23 December 2026 (Linux, Node 22.24). Updated after two rounds of naming feedback; the maintainer ran the first version on Windows.

## Built

- The language: parser, type inference, checker, formatter ([grammar](../design/grammar.ebnf), [manual](../manual/en.html))
- 99 numbered messages in a table that can be translated, with a place, a node and often a fix
- The sidecar `*.recp.ir.json`: [JSON Schema](../../schema/recipe-ir.v1.schema.json), strict reader, IDs that survive text edits, migration rule
- The node graph as data (`toGraph` / `fromGraph`); the visual editor itself is Milestone 4
- [Builder API 1.0.0](../../code/packages/core/README.md)
- The reference interpreter, with Godot and Unreal axes
- `recipe check`, `recipe format`, `recipe sync`
- Three samples: [movement](../../code/samples/movement/mover.recp), [inventory](../../code/samples/inventory/inventory.recp), [chase](../../code/samples/chase/chaser.recp), each with its `.recp.ir.json`
- Repository layout, suite files with schemas, CI, and the [design proposal](../design/proposal.md)

## Tested

208 automatic tests, all passing.

| What | How |
|---|---|
| Nothing is lost between text, IR and graph | The samples and 2,000 random trees on every run; 60,000 in one long run. A mistake planted in the bracket rules was caught |
| The parser never crashes | 6,600 random, damaged or nonsense scripts on every run; 132,000 in one long run. Every problem gives a message |
| Every message about a script | At least one wrong script each, with the exact place checked. The offered fixes are applied and checked |
| IDs stay the same | After adding, deleting, renaming, moving and wrapping lines |
| Damaged or hostile sidecars | Refused with a message |
| What every construct does | One test or more in the reference interpreter |
| The samples | Played in the interpreter. The recorded results in `tests/golden/traces` are what the engines must match |
| No Node-only code in the core | Loaded in Chrome: read, checked and wrote all three samples |
| A clean start | Unzipped into an empty folder, then `npm ci` and `npm run check` |

## Not tested here

- **Windows:** the maintainer's checks passed there before the naming rounds; this version ran on Linux only. CI is set up for Windows and Linux, and runs on the first push.
- **CI itself:** the workflow has not run on GitHub yet.
- **Engines:** nothing to run before Milestone 2.

## Known gaps

- One script cannot listen to another's events yet. The sample game needs this (question 3 of the proposal).
- No data type with several fields yet (question 4).
- No timers or "wait 2 seconds"; use a variable, as `chaser.recp` does.
- A call written over several lines without a line break right after its opening bracket is joined into one line by the formatter.
- `recipe build` only says which milestone brings each target.
- Supported engine versions and the minimum suite version in `tools/suite/recipe-release.json` are placeholders until they have been tried.

## Look at it yourself

```
npm ci
npm run check
npm run recipe -- check samples
```

In Windows PowerShell, write `npm.cmd` instead of `npm` if scripts are blocked.

Then make a mistake in `samples/movement/mover.recp` (write `sped` instead of `speed`) and run the last line again.
