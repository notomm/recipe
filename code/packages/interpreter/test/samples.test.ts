// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The three samples, played by the reference interpreter. The traces are kept in tests/golden/traces: the engines have to
// produce the same ones from Milestone 2 on.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { Runner, show, vec, World, type EnumValue, type Vec } from '@kitchen-suite/recipe-interpreter';
import { check, print, parse, readRepo, sample } from '../../../tests/support/core.ts';

const load = (path: string) => { const r = check(sample(path)); assert.deepEqual(r.diagnostics, []); return r.doc; };
function golden(name: string, trace: string): void {
  const path = `tests/golden/traces/${name}.txt`, url = new URL(`../../../${path}`, import.meta.url);
  if (process.env['RECIPE_UPDATE_GOLDEN']) { mkdirSync(new URL('.', url), { recursive: true }); writeFileSync(url, `${trace}\n`); }
  assert.equal(`${trace}\n`, readRepo(path));
}

for (const engine of ['godot', 'unreal'] as const) test(`movement (${engine} axes)`, () => {
  const world = new World({ engine }), r = new Runner(load('movement/mover.recp'), { world }).start();
  const height = (): number => (engine === 'godot' ? r.self.pos.y : r.self.pos.z!) / world.meter;
  const lines: string[] = [], note = (what: string): void => { const p = r.self.pos; lines.push(`${what}: ${show(vec(p.x / world.meter, p.y / world.meter, p.z! / world.meter))}`); };
  world.held.add('right').add('forward');
  for (let i = 0; i < 60; i++) r.tick(1 / 60);
  note('after 1 s of walking');
  world.held.clear();
  for (let i = 0; i < 60; i++) r.tick(1 / 60);
  note('after letting go');
  r.press('jump').press('jump');
  let top = 0;
  for (let i = 0; i < 30; i++) { r.tick(1 / 60); top = Math.max(top, height()); }
  assert.ok(top > 1.3 && top < 1.5, `jumps about v²/2g = 1.45 m, got ${top}`);
  for (let i = 0; i < 60; i++) r.tick(1 / 60);
  note('after a jump');
  assert.equal(height(), 0, 'back on the floor exactly');
  assert.equal(r.emitted.filter((e) => e.event === 'landed').length, 1);
  assert.deepEqual(r.errors, []);
  // The landing must not hang on rounding: Godot stores vectors in 32 bits, the interpreter in 64.
  assert.ok(Math.abs((r.emitted[0]!.args[0] as number) / world.meter - (22 * 43 / 60 - 8)) < 1e-6, 'both engines land on the same frame');
  golden(`movement-${engine}`, [...lines, r.trace()].join('\n'));
});

test('inventory', () => {
  const r = new Runner(load('inventory/inventory.recp')).start();
  assert.equal(r.call('describe'), '1. apple x4 (Common), 2. sword x1 (Epic)');
  assert.equal(r.call('use', 'sword'), true);
  assert.equal(r.call('use', 'sword'), false);
  assert.equal(r.call('add', 'potion', 2), true);
  assert.equal(r.call('add', 'rock', 100), false);
  assert.deepEqual(r.errors, []);
  golden('inventory', `${r.trace()}\n${show(r.call('describe'))}\n${show(r.call('weight'))}`);
});

test('chase: patrols, goes around the walls, attacks, and gives up', () => {
  const world = new World(), player = world.spawn('Hero', vec(8, 0, -8), 'player'), enemy = world.spawn('Chaser', vec(2, 0, -2));
  const r = new Runner(load('chase/chaser.recp'), { world, self: enemy }).start();
  const state = (): string => (r.get('state') as EnumValue).item, lines: string[] = [];
  const walls = (r.get('walls') as Vec[]).map((v) => `${v.x},${v.y}`);
  const play = (seconds: number, what: string): void => {
    for (let i = 0; i < seconds * 30; i++) { r.tick(1 / 30); assert.ok(!walls.includes(`${Math.round(enemy.pos.x)},${Math.round(-enemy.pos.z!)}`), `inside a wall at ${show(enemy.pos)}`); }
    lines.push(`${what}: ${state()} at ${show(enemy.pos)}`);
  };
  play(2, 'player far away');
  assert.equal(state(), 'Patrol');
  player.pos = vec(8, 0, -3);
  play(1, 'player comes near');
  assert.equal(state(), 'Chase');
  play(4, 'four seconds later');
  assert.equal(state(), 'Attack');
  const hits = (): number => r.emitted.filter((e) => e.event === 'attacked').length, before = hits();
  play(3, 'still there');
  assert.equal(hits() - before, 3, 'one attack per second');
  player.alive = false;
  play(1, 'player gone');
  assert.equal(state(), 'Patrol');
  assert.deepEqual(r.errors, []);
  golden('chase', [...lines, r.trace()].join('\n'));
});

test('the samples mean the same after a trip through text', () => {
  for (const [path, call] of [['inventory/inventory.recp', 'describe']] as const) {
    const doc = load(path), again = parse(print(doc)).doc;
    assert.equal(new Runner(doc).start().call(call), new Runner(again).start().call(call));
  }
});
