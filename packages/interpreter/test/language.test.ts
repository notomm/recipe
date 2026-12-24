// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// What each construct does. A target that gives another answer to one of these scripts is wrong.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { functions, listMethods, dictionaryMethods, Runner, show, vec, World, type RunnerOptions } from '@kitchen-suite/recipe-interpreter';
import { FUNCTIONS, METHODS, parse, renderDiagnostic, type IrDocument } from '../../../tests/support/core.ts';

const load = (source: string): IrDocument => { const r = parse(source); assert.deepEqual(r.diagnostics.map((d) => renderDiagnostic(d, { source })), []); return r.doc; };
function run(body: string, head = '', o: RunnerOptions = {}): Runner { return new Runner(load(`script T\n${head}\non start\n${body.trim().split('\n').map((l) => `    ${l}`).join('\n')}\n`), o).start(); }
/** Runs lines and compares what they log, one value per line. */
const logs = (body: string, want: string[], head = ''): void => assert.deepEqual(run(body, head).trace().split('\n'), want, body);

test('numbers', () => logs('log(7 / 2)\nlog(6 / 2)\nlog(-1 % 4)\nlog(7 % -4)\nlog(5.5 % 2)\nlog(2 + 3 * 4 - 1)\nlog(-(2 + 3))\nlog(1 / 3)\nlog(round(2.5))\nlog(round(-2.5))\nlog(floor(-1.5))\nlog(0.1 + 0.2)\nlog(-0.0001)', ['3.5', '3', '3', '-1', '1.5', '13', '-5', '0.333', '3', '-3', '-2', '0.3', '0']));
test('dividing by zero gives 0 and a message', () => { const r = run('var z = 0\nlog(5 / z)\nlog(5 % z)\nlog(vec2(1, 1) / z)'); assert.deepEqual(r.world.log, ['0', '0', '(0, 0)']); assert.deepEqual(r.errors.map((e) => e.id), ['R6002', 'R6002', 'R6002']); });
test('whole numbers that get too big are reported', () => assert.deepEqual(run('var a = 2147483647\na += 1\nlog(a)').errors.map((e) => e.id), ['R6005']));
test('text', () => logs('var n = 3\nlog("a{n}b{n + 1}")\nlog("x" + "y")\nlog("Hi".upper)\nlog("Hello".has("ell"))\nlog("\\{n\\} \\"q\\"")\nlog("{vec2(1, 2.5)} {true} {none == n} {list(1, 2)}")\nlog("日本🍳".length)', ['a3b4', 'xy', 'HI', 'true', '{n} "q"', '(1, 2.5) true false list(1, 2)', '3']));
test('and / or stop early, not binds loosely', () => { const r = run('log(false and shout())\nlog(true or shout())\nlog(not 1 == 2)', 'fn shout() -> bool\n    log("called")\n    return true\n'); assert.deepEqual(r.world.log, ['false', 'true', 'true']); });

test('ranges include both ends', () => logs('for i in 1 to 3\n    log(i)\nfor i in 3 to 1\n    log("never")\nfor i in 3 to 1 step -1\n    log(i)\nfor i in 0 to 1 step 0.25\n    log(i)', ['1', '2', '3', '3', '2', '1', '0', '0.25', '0.5', '0.75', '1']));
test('ranges do not drift', () => logs('var n = 0\nfor i in 0 to 1 step 0.1\n    n += 1\nlog(n)', ['11']));
test('stop and skip act on the inner loop', () => logs('for i in 1 to 3\n    for k in 1 to 3\n        if k == 2\n            skip\n        if i == 2\n            stop\n        log("{i}{k}")', ['11', '13', '31', '33']));
test('while, repeat, match', () => logs('var n = 0\nwhile n < 3\n    n += 1\nrepeat 2\n    n *= 2\nlog(n)\nmatch n\n    case 1, 12\n        log("hit")\n    else\n        log("miss")', ['12', 'hit']));
test('a loop without end is stopped', () => { const r = run('var n = 0\nwhile n >= 0\n    n = 1\nlog("after")', '', { maxLoops: 50 }); assert.deepEqual(r.world.log, ['after']); assert.deepEqual(r.errors.map((e) => e.id), ['R6003']); });
test('functions that call each other without end are stopped', () => assert.deepEqual(run('again()', 'fn again()\n    again()\n').errors.map((e) => e.id), ['R6004']));

test('lists count from 1', () => logs('var a = list(10, 20, 30)\nlog(a(1))\nlog(a(a.count))\nlog(a.first + a.last)\nlog(a.find(20))\nlog(a.find(99) == none)\na.insert(5 at 1)\na.remove_at(2)\na(3) = 9\nlog(a)\nfor i, v in a\n    log("{i}:{v}")', ['10', '30', '40', '2', 'true', 'list(5, 20, 9)', '1:5', '2:20', '3:9']));
test('arrays count from 0, and are otherwise the same', () => logs('var a = [10, 20, 30]\nlog(a[0])\nlog(a[a.count - 1])\nlog(a.find(20))\na.insert(5 at 0)\na.remove_at(1)\na[2] = 9\nfor v at i in a\n    log("{i}:{v}")\nvar l = list(1)\nl = a\nlog(l(1))\nlog(l.find(20))\nlog(a[9])', ['10', '30', '1', '0:5', '1:20', '2:9', '5', '2', '0', 'error R6001']));
test('joining words give the same as commas', () => logs('log(clamp(12 from 0 to 10))\nlog(lerp(0 to 10 at 25%))\nlog(dist(vec2(0, 0) to vec2(3, 4)))\nlog(move_to(0 to 10 by 3) == move_to(0, 10, 3))\nlog(20% of 50)\nlog(root(9))\nlog(sqrt(16))\nlog(angle_between(UP, RIGHT))\nlog("hp: " + 5 + ", at " + vec2(1, 2))', ['10', '2.5', '5', 'true', '10', '3', '4', '90', 'hp: 5, at (1, 2)']));
test('variables without var', () => {
  logs('repeat 3\n    n = 1\n    n += 1\n    log(n)\nif n > 5\n    late = 7\nlog(late)\nlog(give(3))\nlog(n)', ['2', '2', '2', '0', '6', '2'], 'func give(a: int) -> int\n    n = a * 2\n    return n\n');
});
test('commands without vectors', () => {
  for (const engine of ['godot', 'unreal'] as const) {
    const world = new World({ engine }), m = world.meter, place = (r: number, f: number, h = 0) => (engine === 'godot' ? vec(r, h, -f) : vec(f * m, r * m, h * m));
    world.spawn('Foe', place(3, 4, 2), 'foe');
    const r = new Runner(load('script T\non tick(dt)\n    foe = find("foe") else self\n    log(distance_to(foe))\n    log(is_near(foe within 5))\n    log(is_facing(foe))\n    look_at(foe)\n    go_toward(foe at 1)\n    log(distance_to(foe))\n    go_away_from(foe at 2)\n    log(distance_to(foe))\n    walk_with_keys("l", "r", "b", "f" at 5)\n    log(is_facing(foe))\n'), { world });
    world.held.add('r');
    r.tick(1);
    // Walking 5 m to the right leaves the enemy 53 degrees to the side: no longer in front.
    assert.deepEqual(world.log, ['5', 'true', 'true', '4', '6', 'false'], engine);
    assert.deepEqual(r.errors, []);
  }
});
test('directions', () => logs('log(same_way(RIGHT, RIGHT + UP))\nlog(same_way(RIGHT, UP))\nlog(opposite_way(UP, -UP))\nlog(vec2(0, 5).direction)\nlog(vec2(3, 4).length)\nlog(list(1, 2).how_many)\nlog("\\{curly\\}")', ['true', 'false', 'true', '(0, 1)', '5', '2', '{curly}']));
test('other ways to write loops', () => logs('for i in (1, 3)\n    log(i)\nfor i in range(0, 10, 5)\n    log(i)\nfor i in 3 to 1 by -2\n    log(i)\nrepeat 2 times\n    log("x")\nfor price at item in dictionary("map": 5)\n    log(item + price)', ['1', '2', '3', '0', '5', '10', '3', '1', 'x', 'x', 'map5']));
test('smooth_to and go_to know the frame time by themselves', () => {
  const at = (args: string): number => { const r = new Runner(load(`script T\nvar x = 0.0\non tick(dt)\n    x = smooth_to(x to 10 at 3${args})\n    log(dt)\n`)); for (let i = 0; i < 10; i++) r.tick(0.1); return r.get('x') as number; };
  assert.equal(at(''), at(', dt'));
});
test('a bad position is reported and the game goes on', () => { const r = run('var a = list(1)\nlog(a(2))\na(5) = 1\na.remove_at(9)\na.insert(1, 9)\nvar b: list of text\nlog(b.first)\nlog(a)'); assert.deepEqual(r.world.log, ['0', '', 'list(1)']); assert.deepEqual(r.errors.map((e) => e.id), Array(5).fill('R6001')); assert.deepEqual(r.errors[0]!.args, { index: 2, count: 1 }); });
test('list methods', () => logs('var a = list(3, 1, 2)\na.sort()\nlog(a)\na.reverse()\nlog(a)\na.remove(2)\nlog(a)\nlog(a.has(2))\nlog(list("a", "b").join("-"))\na.clear()\nlog(a.is_empty)', ['list(1, 2, 3)', 'list(3, 2, 1)', 'list(3, 1)', 'false', 'a-b', 'true']));
test('lists and maps are values: a copy is a copy', () => logs('var a = list(list(1))\nvar b = a\nb(1).add(2)\nlog(a)\nlog(b)\nvar m = dictionary("x": a)\na(1).add(9)\nlog(m)\nvar c = give()\nc.add(1)\nlog(give())', ['list(list(1))', 'list(list(1, 2))', 'dictionary(x: list(list(1)))', 'list()'], 'var kept: list of int\nfn give() -> list of int\n    return kept\n'));
test('changing a list inside its own loop is safe', () => logs('var a = list(1, 2, 3)\nfor v in a\n    a.add(v)\n    a.remove(1)\nlog(a)', ['list(2, 3, 2, 3)']));
test('maps', () => logs('var m = dictionary("a": 1)\nm["b"] += 5\nm["a"] = 2\nlog(m["a"] else 0)\nlog(m["zz"] else 7)\nlog(m.count)\nm.remove("a")\nlog(m.has("a"))\nfor k, v in m\n    log("{k}={v}")', ['2', '7', '2', 'false', 'b=5']));

test('vectors', () => logs('var v = vec3(3, 4, 0)\nlog(v.length)\nlog(v.direction)\nv.x = 0\nlog(v)\nlog(2 * v - vec3(0, 1, 0))\nlog(vec2(0, 0).direction)\nlog(dist(vec2(0, 0), vec2(3, 4)))\nlog(cross(vec3(1, 0, 0), vec3(0, 1, 0)))\nlog(lerp(0, 10, 0.25))\nlog(move_to(vec2(0, 0), vec2(10, 0), 3))\nlog(move_to(5, 4, 3))\nlog(move_to(5, 9, -1))', ['5', '(0.6, 0.8, 0)', '(0, 4, 0)', '(0, 7, 0)', '(0, 0)', '5', '(0, 0, 1)', '2.5', '(3, 0)', '4', '5']));
test('a vector in a variable is a copy', () => logs('var a = self.pos\na.x = 5\nlog(self.pos)\nself.pos.x += 2\nlog(self.pos)\nvar l = list(vec2(1, 1))\nl(1).y = 9\nlog(l)', ['(0, 0, 0)', '(2, 0, 0)', 'list((1, 9))']));
test('ground axes follow the engine', () => {
  for (const [engine, want] of [['godot', '(2, 0, -3)'], ['unreal', '(3, 2, 0)']] as const) {
    const r = run('log(from_ground(vec2(2, 3)))\nlog(to_ground(from_ground(vec2(2, 3))))\nlog(flat(vec3(1, 1, 1)) + UP)\nlog(meters(2))', '', { world: new World({ engine }) });
    assert.deepEqual(r.world.log, [want, '(2, 3)', '(1, 1, 1)', engine === 'godot' ? '2' : '200']);
  }
});
test('smooth_to gives the same result at any frame rate', () => {
  const at = (n: number): number => { const r = new Runner(load('script T\nvar x = 0.0\non tick(dt)\n    x = smooth_to(x, 10, 3, dt)\n')); for (let i = 0; i < n; i++) r.tick(1 / n); return r.get('x') as number; };
  assert.ok(Math.abs(at(10) - at(240)) < 1e-9);
});

test('grid_path', () => logs('var walls = list(vec2(2, 1), vec2(2, 2))\nlog(grid_path(vec2(1, 1), vec2(3, 1), vec2(3, 3), walls))\nlog(grid_path(vec2(1, 1), vec2(3, 1), vec2(3, 2), walls).empty)\nlog(grid_path(vec2(1, 1), vec2(1, 1), vec2(3, 3), walls).empty)\nlog(grid_path(vec2(1, 1), vec2(2, 1), vec2(3, 3), walls).empty)\nlog(grid_path(vec2(0, 1), vec2(1, 1), vec2(3, 3), walls).empty)', ['list((1, 2), (1, 3), (2, 3), (3, 3), (3, 2), (3, 1))', 'true', 'true', 'true', 'true']));

test('actors: find, tags, destroyed counts as none', () => {
  const world = new World(), foe = world.spawn('Foe', vec(1, 0, 0), 'enemy');
  const r = run('var f = find("enemy")\nlog(f != none)\nif f != none\n    log(f.name)\n    log(f.has_tag("enemy"))\n    destroy(f)\n    log(f == none)\n    log(f.pos)\nlog(find("enemy") == none)\nlog(find_all("enemy").count)', '', { world });
  assert.equal(foe.alive, false);
  assert.deepEqual(world.log, ['true', 'Foe', 'true', 'true', '(0, 0, 0)', 'true', '0']);
  assert.deepEqual(r.errors.map((e) => e.id), ['R6006']);
});
test('order at the start: constants, properties as set in the editor, variables, then on start', () => logs('log(hp)', ['140'], 'var hp = max_hp + EXTRA\nprop max_hp = 100\nconst EXTRA = 40\n'));
test('values set in the editor are there when variables start', () => assert.deepEqual(run('log(hp)', 'var hp = max_hp\nprop max_hp = 100\n', { props: { max_hp: 250 } }).world.log, ['250']));
test('variables without a value start empty', () => logs('log("{a} {b} [{c}] {d} {e} {f} {g == none} {s}")', ['0 false [] (0, 0) list() dictionary() true One'], 'enum S = One, Two\nvar a: float\nvar b: bool\nvar c: text\nvar d: vec2\nvar e: list of float\nvar f: dictionary of text to float\nvar g: actor?\nvar s: S\n'));
test('events, defaults and input', () => {
  const r = new Runner(load('script T\nevent hit(a: float, b: text)\non press "fire"\n    shoot()\n    shoot(5)\non overlap(who)\n    log(who.name)\nfn shoot(n = 2)\n    emit hit(n, "x")\n    log(held("fire"))\n')).press('fire').press('other');
  r.fire('overlap', undefined, r.self);
  assert.equal(r.trace(), 'true\ntrue\nT\nemit hit(2, x)\nemit hit(5, x)');
});
test('random is repeatable with a seed and stays in range', () => {
  const go = (seed: number): string => run('repeat 200\n    var n = rand_int(1, 6)\n    if n < 1 or n > 6\n        log("bad")\nlog(rand(0, 1))\nlog(list(1, 2, 3).pick())\nlog(chance(0))\nlog(chance(1))', '', { world: new World({ seed }) }).trace();
  assert.equal(go(1), go(1));
  assert.notEqual(go(1), go(2));
  assert.match(go(3), /^0\.\d+\n[123]\nfalse\ntrue$/);
});
test('a script with mistakes does not run', () => assert.throws(() => new Runner(parse('script A\nvar a = nope\n').doc), /R2001/));
test('show', () => assert.deepEqual([1, 1.5, 1.23456, 100, 1200, -0, null, vec(1, 2)].map(show), ['1', '1.5', '1.235', '100', '1200', '0', 'none', '(1, 2)']));
test('every built-in is there', () => {
  assert.deepEqual(Object.keys(functions).sort(), [...FUNCTIONS.keys()].sort());
  assert.deepEqual([...Object.keys(listMethods), 'insert', 'remove_at', 'pick_random', 'find'].sort(), [...METHODS.list.keys()].sort());
  assert.deepEqual(Object.keys(dictionaryMethods).sort(), [...METHODS.dictionary.keys()].sort());
});
