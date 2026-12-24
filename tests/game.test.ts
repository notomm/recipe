// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Plays the sample game in the real Godot: loses, starts again, and wins. See tests/game-fixture/bot.gd.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { godot } from './support/godot.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

test('the sample game can be lost, started again and won', { skip: godot ? false : 'needs Godot 4: put it on the path or set GODOT', timeout: 240_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-game-'));
  try {
    cpSync(join(root, 'samples/game/godot'), dir, { recursive: true, filter: (p) => !/[\\/]\.godot$/.test(p) });
    cpSync(join(root, 'tests/game-fixture/bot.gd'), join(dir, 'bot.gd'));
    const run = (...args: string[]) => { const r = spawnSync(godot!, ['--headless', '--path', dir, ...args], { encoding: 'utf8', timeout: 120_000, env: { ...process.env, BOT_SEED: '3' } }); return r.stdout + r.stderr; };
    run('--import');
    const text = run('--fixed-fps', '60', '-s', 'res://bot.gd'), said = text.split('\n').filter((l) => l.startsWith('BOT ')).map((l) => l.slice(4));
    assert.doesNotMatch(text, /SCRIPT ERROR/);
    assert.match(said[0] ?? text, /^title \| MIDNIGHT SNACK \| Cheese 0 of 11 {4}Lives 3 {4}Score 0 \| message true/);
    assert.match(said[1]!, /^started .* message false/);
    assert.match(said[2]!, /^waited \| CAUGHT! \| .*Lives 0 .* message true/);
    assert.match(said[3]!, /^again \| MIDNIGHT SNACK \| Cheese 0 of 11 {4}Lives 3/);
    assert.match(said[4]!, /^played \| HOME SAFE! \| Cheese 11 of 11 .* message true \| cheese 0/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
