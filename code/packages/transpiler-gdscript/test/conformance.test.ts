// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The generated GDScript, run by the real Godot without a window, has to do exactly what the reference interpreter does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { difference } from '../../../tests/support/compare.ts';
import { checkWorld, godot, playGodot } from '../../../tests/support/godot.ts';
import { randomPlays } from '../../../tests/support/random-script.ts';
import { play } from '../../../tests/support/scenario.ts';
import { scenarios } from '../../../tests/support/scenarios.ts';

const skip = godot ? false : 'needs Godot 4: put it on the path or set GODOT';

test('samples and conformance scripts: GDScript does what the interpreter does', { skip }, () => {
  const all = scenarios(), got = playGodot(all);
  all.forEach((s, i) => assert.equal(difference(got[i]!, play(s, 'godot')), null, s.scenario.name));
});

test('random scripts: GDScript does what the interpreter does', { skip }, () => {
  const all = randomPlays(process.env['RECIPE_FUZZ_GODOT'] ?? 60), got = playGodot(all);
  all.forEach((s, i) => assert.equal(difference(got[i]!, play(s, 'godot')), null, s.source));
});

test('walls, touching, keys and path finding in the real engine', { skip }, () => checkWorld('gdscript'));
