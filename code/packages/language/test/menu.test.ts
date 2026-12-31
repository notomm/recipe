// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The menu for new nodes: what it offers, in which order, and that everything it offers works where it is offered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as L from '../src/index.ts';
import { messageOf, readRepo } from '../../../tests/support/core.ts';

const SCRIPTS = ['samples/movement/mover.recp', 'samples/inventory/inventory.recp', 'samples/chase/chaser.recp', 'samples/game/scripts/cat.recp', 'samples/game/scripts/game.recp'].map((f) => [f, readRepo(f)] as const);
const errors = (s: L.State): string[] => s.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.id} ${messageOf(d).text}`);
const all = (s: L.State): L.ViewNode[] => { const out: L.ViewNode[] = [], go = (n: L.ViewNode): void => { out.push(n); n.slots.forEach((x) => x.items.forEach(go)); }; L.viewOf(s).roots.forEach(go); return out; };
const places = (s: L.State): L.Place[] => [{ end: true }, { top: true }, ...all(s).flatMap((n): L.Place[] => [...n.slots.map((x) => ({ into: x.id })), ...(['on', 'fn'].includes(n.kind) && L.viewOf(s).roots.some((r) => r.id === n.id) ? [] : [{ after: n.id }])])];
const titles = (s: L.State, at: L.Place, q = '', o: L.MenuOptions = {}): string[] => L.nodeChoices(s, at, q, o).map((c) => c.title);
/** The place behind the step that starts with this text, or inside the block that does. */
const at = (s: L.State, line: string, how: 'after' | 'into' = 'after'): L.Place => { const l = s.source.split('\n').findIndex((x) => x.trim().startsWith(line)), n = all(s).find((x) => x.line === l)!; return how === 'after' ? { after: n.id } : { into: n.slots[0]!.id }; };

test('every node that is offered can be added where it is offered, without a new mistake', () => {
  let tried = 0;
  const wrong = new Set<string>();
  for (const [file, source] of SCRIPTS) {
    const s = L.read(source), before = errors(s).length;
    for (const place of places(s).filter((_, i) => i < 3 || i % 7 === 0)) for (const c of L.nodeChoices(s, place)) {
      if (c.text.endsWith(' = none')) continue; // forgets what was checked above, and says so further down
      const r = L.insert(s, c.at, c.text), next = L.read(r.text), told = `${file} ${JSON.stringify(place)} ${c.title}\n${c.text}`;
      assert.ok(next.complete, `${told}\n${JSON.stringify(next.diagnostics[0])}`);
      for (const e of errors(next).slice(before)) wrong.add(`${told}: ${e}`);
      assert.equal(next.source.split('\n')[r.line]?.trim(), c.text.split('\n')[0], told);
      if (!['else', 'elif'].includes(c.title)) { const l = L.landed(next, r.line); assert.ok(l.node ?? l.field ?? 'top' in c.at, told); }
      if (c.name) assert.match(c.text.slice(...c.name), /^\w+$/, told);
      tried++;
    }
  }
  assert.deepEqual([...wrong].slice(0, 10), []);
  assert.ok(tried > 1000, String(tried));
});
test('a value dragged from a pin is used by every node it offers', () => {
  for (const [file, source] of SCRIPTS) {
    const s = L.read(source), before = errors(s).length;
    for (const place of places(s).filter((_, i) => i % 20 === 2)) for (const n of L.namesAt(s, place)) for (const c of L.nodeChoices(s, place, '', { from: n.name })) {
      assert.match(c.text, new RegExp(`\\b${n.name}\\b`), `${file} ${c.title}`);
      const next = L.read(L.insert(s, c.at, c.text).text);
      assert.ok(next.complete, c.text);
      assert.deepEqual(errors(next).slice(before), [], `${file} ${n.name} ${JSON.stringify(n.type)} ${c.title}: ${c.text}`);
    }
  }
});

const GUARD = 'script Guard\nprop speed = 3.0\nenum State = Idle, Chase\nevent seen()\nvar state = State.Idle\nvar foe = none\n\non start\n    foe = find("player")\n    log("a")\n\non tick(dt)\n    if foe = none\n        return\n    look_at(foe)\n    if speed > 1\n        log("b")\n    else\n        log("c")\n\non overlap(other)\n    log("d")\n\nfunc twice(n: int) -> int\n    return n * 2\n';
test('what comes next is on top', () => {
  const s = L.read(GUARD); assert.deepEqual(errors(s), []);
  assert.equal(titles(s, at(s, 'if foe'))[0], 'else');
  assert.ok(!titles(s, at(s, 'if speed')).includes('else'), 'it has one');
  assert.equal(titles(s, at(s, 'on overlap', 'into'))[0], 'if has tag');
  assert.ok(titles(s, at(s, 'on overlap', 'into')).slice(0, 7).includes('destroy'));
  assert.equal(titles(s, at(s, 'foe = find'))[0], 'if not none');
  const go = L.nodeChoices(s, at(s, 'look_at'), 'go_to')[0]!; assert.equal(go.text, 'go_to(foe at speed 4)', 'foe was checked above, so it can be used');
  assert.ok(!titles(s, at(s, 'look_at')).includes('if not none'), 'it was checked');
  assert.ok(!titles(s, { end: true }).includes('on tick'), 'it is there already');
  assert.ok(!titles(s, at(s, 'look_at')).some((t) => t === 'stop'), 'no loop around it');
  assert.match(L.nodeChoices(s, at(s, 'look_at'), 'match')[0]!.text, /^match state\n {4}State\.Idle\n {4}State\.Chase$/);
});
test('nodes are found by part of a name, by two words and by their Blueprint name', () => {
  const s = L.read(GUARD), here = at(s, 'look_at'), first = (q: string, o = {}): string => titles(s, here, q, o)[0] ?? '';
  assert.deepEqual(['pri', 'branch', 'if', 'Print String', 'delay else', 'set state', 'AI Move', 'begin', 'destroy', 'while', 'tag'].map((q) => first(q)).slice(0, 4), ['print', 'if', 'if', 'print']);
  assert.equal(first('set state'), 'set state'); assert.equal(first('ai move'), 'go_to'); assert.equal(first('for each'), 'for each'); assert.equal(first('seen'), 'emit seen');
  assert.equal(first('branch', { blueprint: true }), 'Branch');
  assert.deepEqual(titles(s, here, 'zzz'), []);
});
test('a whole line can be typed as well', () => {
  const s = L.read(GUARD), here = at(s, 'look_at'), first = (q: string): L.NodeChoice => L.nodeChoices(s, here, q)[0]!;
  for (const line of ['if speed = 3', 'state = State.Chase', 'log("x")', 'for i in 1 to 3', 'return']) assert.equal(first(line).text, line);
  assert.deepEqual(first('on release "a"').at, { end: true });
  assert.deepEqual(first('prop size = 2').at, { top: true });
  assert.notEqual(first('look').group, 'As typed');
  const r = L.insert(s, { top: true }, 'prop size = 2'); assert.deepEqual(errors(L.read(r.text)), []); assert.match(r.text, /var foe = none\nprop size = 2\n\non start/);
  assert.equal(L.insert(L.read('script A\n'), { top: true }, 'var a = 1').text, 'script A\n\nvar a = 1\n');
  assert.equal(L.insert(L.read('script A\n\non start\n    log(1)\n'), { top: true }, 'var a = 1').text.replace(/\n{3,}/g, '\n\n'), 'script A\n\nvar a = 1\n\non start\n    log(1)\n');
});
test('steps can be copied', () => {
  const s = L.read(GUARD), n = all(s).find((x) => x.line === s.source.split('\n').indexOf('    if speed > 1'))!, text = L.copy(s, [n.id]);
  assert.equal(text, 'if speed > 1\n    log("b")\nelse\n    log("c")');
  assert.deepEqual(errors(L.read(L.insert(s, { after: n.id }, text).text)), []);
});
