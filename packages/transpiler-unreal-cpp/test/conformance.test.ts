// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The generated C++, compiled and run, has to do exactly what the reference interpreter does: same log, same events, same
// problems on the same nodes. Unreal itself is replaced by stand-in headers; the compile check against the real engine is
// tools/unreal-compile-check.ps1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFunction, findMember, findMethod, FUNCTIONS, MEMBERS, METHODS, walk } from '../../../tests/support/core.ts';
import { sorted } from '../../../tests/support/compare.ts';
import { randomPlays } from '../../../tests/support/random-script.ts';
import { play } from '../../../tests/support/scenario.ts';
import { scenarios } from '../../../tests/support/scenarios.ts';
import { hasCompiler, playUnreal } from '../../../tests/support/unreal.ts';

const skip = hasCompiler ? false : 'needs g++ on Linux or macOS';

test('samples and conformance scripts: C++ does what the interpreter does', { skip }, () => {
  const all = scenarios(), got = playUnreal(all);
  all.forEach((s, i) => assert.equal(sorted(got[i]!), sorted(play(s)), s.scenario.name));
});

test('random scripts: C++ does what the interpreter does', { skip }, () => {
  const all = randomPlays(process.env['RECIPE_FUZZ_CPP'] ?? 30);
  const got = playUnreal(all, ['-Wno-tautological-compare']);
  all.forEach((s, i) => assert.equal(sorted(got[i]!), sorted(play(s)), s.source));
});

test('the conformance scripts use every built-in name', () => {
  const missing = new Set([...[...FUNCTIONS.keys()].map((n) => `${n}()`), ...Object.entries(MEMBERS).flatMap(([h, m]) => [...m.keys()].map((n) => `${h}.${n}`)), ...Object.entries(METHODS).flatMap(([h, m]) => [...m.keys()].map((n) => `${h}.${n}()`))]);
  for (const { doc } of scenarios()) walk(doc.script, (n) => {
    if (n.kind === 'call') missing.delete(`${findFunction(n.name)?.name}()`);
    // Which holder is not known here, so every holder with this name counts.
    if (n.kind === 'member') for (const h of Object.keys(MEMBERS) as (keyof typeof MEMBERS)[]) missing.delete(`${h}.${findMember(h, n.name)?.name}`);
    if (n.kind === 'method') for (const h of Object.keys(METHODS) as (keyof typeof METHODS)[]) missing.delete(`${h}.${findMethod(h, n.name)?.name}()`);
  });
  assert.deepEqual([...missing], []);
});
