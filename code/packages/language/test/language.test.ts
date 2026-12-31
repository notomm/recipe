// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as L from '@kitchen-suite/recipe-language';
import { check, outline, readRepo, seededRandom, walk, type Scripts } from '../../../tests/support/core.ts';

const SCRIPTS = ['samples/movement/mover.recp', 'samples/inventory/inventory.recp', 'samples/chase/chaser.recp', 'tests/conformance/numbers.recp', 'tests/conformance/text.recp', 'tests/conformance/space.recp', 'tests/conformance/ears.recp'].map(readRepo);
/** A text with | where the cursor is. */
const at = (text: string): [L.State, number] => { const pos = text.indexOf('|'), source = text.replace('|', ''); return [L.read(source), pos]; };
const all = (v: L.View): L.ViewNode[] => { const out: L.ViewNode[] = [], add = (n: L.ViewNode): void => { out.push(n); n.slots.forEach((s) => s.items.forEach(add)); }; v.roots.forEach(add); return out; };
const lines = (s: L.State): string[] => s.source.split('\n');

test('every step of a script is one node, on its own line', () => {
  for (const source of SCRIPTS) for (const blueprint of [false, true]) {
    const s = L.read(source), nodes = all(L.viewOf(s, { blueprint })), want: string[] = [];
    walk(s.doc.script, (n) => { if (['on', 'fn', 'var', 'assign', 'do', 'emit', 'if', 'match', 'each', 'range', 'repeat', 'while', 'return', 'stop', 'skip'].includes(n.kind)) want.push(n.id); });
    const ids = new Set(nodes.map((n) => n.id));
    for (const id of want) if (!ids.has(id)) { const n = L.nodeOf(s, id)!; assert.equal(n.kind, 'var', `${n.kind} ${L.textOf(s, n)}`); }
    for (const n of nodes) {
      assert.ok(n.line <= n.last, n.title);
      if (!blueprint && n.word) assert.match(lines(s)[n.line]!.trim(), new RegExp(`^${n.word}\\b`));
      for (const r of n.rows) for (const v of r.values ?? []) { assert.equal(v.pieces.map((p) => p.text).join(''), v.text); assert.ok(source.replace(/\n\s*/g, ' ').includes(v.text), v.text); }
    }
  }
});
test('values know the names in them, and where they come from', () => {
  const s = L.read('script A\nvar hp = 3\non tick(dt)\n    if hp < 2 + dt\n        log(hp)\n'), v = L.viewOf(s), [tick] = v.roots, branch = tick!.slots[0]!.items[0]!;
  const made = v.script.rows[0]!.gives!.pin.key, used = branch.rows[0]!.values![0]!.pieces;
  assert.deepEqual(used.map((p) => [p.text, p.colour]), [['hp', 'int'], [' < 2 + ', undefined], ['dt', 'num']]);
  assert.equal(used[0]!.use, made);
  assert.equal(used[2]!.use, tick!.rows[1]!.gives!.pin.key);
  assert.deepEqual(branch.more, ['elif', 'else']);
});
test('comments cover their paragraph', () => {
  const s = L.read('script A\non start\n    # First\n    log(1)\n    log(2)\n\n    log(3)  # end\n    log(4)\n'), items = L.viewOf(s).roots[0]!.slots[0]!.items;
  assert.deepEqual(items.map((i) => [i.comment?.text, i.covers]), [['First', 2], [undefined, undefined], ['end', 1], [undefined, undefined]]);
});

test('edits on nodes are edits of the text', () => {
  const s = L.read('script A\nvar a = 1\n\non start\n    # Both\n    log(1)\n    log(2)\n\n    if a == 1\n        log(3)\n'), [start] = L.viewOf(s).roots, [one, two, branch] = start!.slots[0]!.items as [L.ViewNode, L.ViewNode, L.ViewNode], into = branch.slots[0]!.id;
  assert.equal(L.insert(s, { after: two.id }, 'log(9)').text.split('\n')[7], '    log(9)');
  assert.equal(L.insert(s, { into }, 'log(9)').text.split('\n')[9], '        log(9)');
  assert.ok(L.insert(s, { end: true }, 'on end').text.endsWith('\n\non end\n'));
  assert.ok(!L.remove(s, [two.id]).includes('log(2)'));
  assert.ok(L.remove(s, [one.id]).includes('# Both'), 'the comment is about the next step too');
  const moved = L.move(s, [one.id, two.id], { into })!;
  assert.ok(moved.includes('    if a == 1\n        # Both\n        log(1)\n        log(2)\n\n        log(3)'), moved);
  assert.equal(L.move(s, [branch.id], { into }), null, 'not into itself');
  assert.ok(L.grow(s, branch.id, 'else').endsWith('        log(3)\n    else\n'));
  assert.ok(L.setValue(s, branch.rows[0]!.values![0]!.id, 'a > 5').includes('if a > 5\n'));
  assert.ok(L.setComment(s, one.id, 'New\ntext').includes('    # New\n    # text\n    log(1)'));
  assert.ok(!L.setComment(s, one.id, '').includes('#'));
  assert.ok(L.addComment(s, [branch.id], 'Why').includes('\n\n    # Why\n    if a == 1'));
});
test('edits anywhere leave a script that can be read', () => {
  const random = seededRandom(11), pick = <X>(xs: X[]): X => xs[Math.floor(random() * xs.length)]!;
  for (let round = 0; round < 150; round++) {
    let s = L.read(pick(SCRIPTS));
    for (let i = 0; i < 6; i++) {
      const view = L.viewOf(s), nodes = all(view), steps = nodes.filter((n) => !view.roots.includes(n)), places: L.Place[] = [{ end: true }, ...nodes.flatMap((n) => [...n.slots.map((x) => ({ into: x.id })), ...(view.roots.includes(n) ? [] : [{ after: n.id }])])];
      if (!steps.length) break;
      const n = pick(steps), place = pick(places), what = Math.floor(random() * 4);
      const text = what === 0 ? L.insert(s, place, 'end' in place ? 'func extra()\n    log(1)' : 'log(1)').text : what === 1 ? L.move(s, [n.id], place) : what === 2 ? L.addComment(s, [n.id]) : L.grow(s, n.id, 'elif');
      if (text === null || text === s.source) continue;
      const next = L.read(text, { previous: s.doc });
      // A second else, or something behind a return: the editor refuses these, but nothing else may come out.
      if (!next.complete) { assert.ok(['R1019', 'R1020', 'R1021', 'R1022', 'R1023', 'R1008', 'R1014', 'R1015'].includes(next.diagnostics[0]!.id) || what === 0, `${JSON.stringify(next.diagnostics[0])} ${what}`); continue; }
      const size = (x: L.State): number => all(L.viewOf(x)).length;
      if (what === 1 || what === 2) assert.equal(size(next), size(s), text);
      s = next;
    }
  }
});

const offered = (text: string, scripts?: Scripts): string[] => { const [s, pos] = at(text); return L.choicesAt(s, s.source, pos, { asked: true, ...(scripts ? { scripts } : {}) }).map((c) => c.text); };
test('suggestions', () => {
  assert.ok(offered('script A\non start\n    go_|').includes('go_to('));
  assert.ok(offered('script A\nenum S = Up, Down\non start\n    log(S.|)').join() === 'Up,Down');
  assert.ok(offered('script A\nvar target: actor\non start\n    target.|').includes('pos'));
  assert.ok(offered('script A\non t|').includes('on tick(dt)'));
  assert.ok(offered('script A\nvar x: |').includes('float'));
  assert.deepEqual(offered('script A\non start\n    log("a |")'), []);
  assert.deepEqual(offered('script A\nvar na|'), []);
  const scripts = new Map([['Coin', outline(check('script Coin\nevent scored(points: int)\n').doc.script)]]);
  assert.ok(offered('script A\non C|', scripts).includes('on Coin.'));
  assert.deepEqual(offered('script A\non Coin.|', scripts), ['scored(points)']);
});
test('suggestions stay out of the way while typing', () => {
  const quiet = (text: string): string[] => { const [s, pos] = at(text); return L.choicesAt(s, s.source, pos).map((c) => c.text); };
  assert.deepEqual(quiet('script A\non start\n    g|'), [], 'one letter fits too much');
  assert.ok(quiet('script A\non start\n    go|').includes('go_to(')); assert.ok(quiet('script A\non start\n    lo|').length <= 8);
  for (const whole of ['if|', 'log|', 'return|', 'x = speed|', 'x = self|']) assert.deepEqual(quiet(`script A\nvar speed = 1\nvar speed_max = 2\non start\n    ${whole}`), [], whole);
  assert.ok(quiet('script A\non start\n    self.|').includes('pos')); assert.ok(quiet('script A\non t|').includes('on tick(dt)'));
});
test('the inputs of a call', () => {
  const help = (line: string): string | undefined => { const h = L.callHelp(L.read('script A\nfunc jump(high: float, far: int)\n    log(high + far)\n'), line); return h ? `${h.name} ${h.at} ${h.inputs.join('|')}` : undefined; };
  assert.equal(help('jump(1, '), 'jump 1 high: float|far: int');
  assert.match(help('go_to(foe at ')!, /^go_to 1 /);
  assert.equal(help('log(1)'), undefined);
});
const hover = (text: string): string | undefined => { const [s, pos] = at(text); const h = L.hoverAt(s, pos); return h ? `${h.code} — ${h.about}` : undefined; };
test('hover', () => {
  assert.equal(hover('script A\n# Lives left\nvar hp = 3\non start\n    log(h|p)\n'), 'var hp: int — Lives left');
  assert.equal(hover('script A\nvar h|p = 3  # Lives\non start\n    log(hp)\n'), 'var hp: int — Lives');
  assert.match(hover('script A\non start\n    clam|p(1, 0, 2)\n')!, /^clamp\(/);
  assert.match(hover('script A\non start\n    log(self.po|s)\n')!, /^\.pos: vec3/);
  assert.match(hover('script A\non ti|ck(dt)\n    log(dt)\n')!, /^on tick\(dt: float\)/);
  assert.match(hover('script A\non start\n    log(d|t)\non tick(dt)\n    log(d|t)\n'.replace('d|t', 'dt'))!, /^input dt: float/);
  assert.equal(hover('script A\n# Up\nfunc ju|mp(high: float) -> bool\n    return high > 1\n'), 'func jump(high: float) -> bool — Up');
  assert.equal(hover('script A\non start\n    log("se|lf")\n'), undefined);
});
test('go to definition', () => {
  const goes = (text: string): unknown => { const [s, pos] = at(text), d = L.definitionAt(s, pos); return d && 'line' in d ? `${d.line}:${s.source.slice(d.start, d.end)}` : d; };
  assert.equal(goes('script A\nvar hp = 3\non start\n    log(h|p)\n'), '2:hp');
  assert.equal(goes('script A\non tick(delta)\n    log(del|ta)\n'), '2:delta');
  assert.equal(goes('script A\non start\n    for a, b in dictionary(1: 2)\n        log(|b)\n'), '3:b');
  assert.equal(goes('script A\non start\n    ju|mp()\nfunc jump()\n    log(1)\n'), '4:jump');
  assert.equal(goes('script A\nenum S = Up\nvar s = |S.Up\n'), '2:S');
  assert.equal(goes('script A\non start\n    cla|mp(1, 2, 3)\n'), null);
  assert.deepEqual(goes('script A\non Coin.sco|red\n    log(1)\n'), { script: 'Coin', event: 'scored' });
});
test('nothing here breaks on half a script', () => {
  const random = seededRandom(3);
  for (let i = 0; i < 400; i++) {
    const t = SCRIPTS[i % SCRIPTS.length]!, cut = Math.floor(random() * t.length), s = L.read(t.slice(0, cut) + t.slice(cut + Math.floor(random() * 30))), pos = Math.min(cut, s.source.length);
    L.viewOf(s); L.hoverAt(s, pos); L.definitionAt(s, pos); L.choicesAt(s, s.source, pos, { asked: true }); L.callHelp(s, s.source.slice(s.source.lastIndexOf('\n', pos - 1) + 1, pos));
  }
});
