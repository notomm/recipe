# Contributing

```
npm install
npm run check        # lint, repository checks, build, all tests
```

In Windows PowerShell, write `npm.cmd` instead of `npm` if scripts are blocked.

| You changed | Also run |
|---|---|
| The shape of a node (`packages/core/src/spec.ts`) | `npm run schema`; after a release also a new IR version and a migration, see `codec.ts` |
| Built-ins, events or messages | `npm run manual` |
| A sample | `npm run recipe -- sync samples` |
| What a sample does, on purpose | `RECIPE_UPDATE_GOLDEN=1 npm test`, and look at the diff in `tests/golden` |

- Tests that try random input run longer with `RECIPE_FUZZ_RUNS=100000 npm test`.
- `packages/core` must run in a browser: nothing from Node in it.
- Message numbers (`R1042`) are never reused, and their meaning does not change.
- Every source file starts with the two SPDX lines.
- Say so when generative AI wrote a text or a translation.
