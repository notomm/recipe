// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callAround, insideText, newLine, pieces, tooDeep, wantsType } from '@kitchen-suite/recipe-language';
import { check, format, lex, readRepo, seededRandom } from '../../../tests/support/core.ts';

const SCRIPTS = ['samples/movement/mover.recp', 'samples/inventory/inventory.recp', 'samples/chase/chaser.recp', 'tests/conformance/numbers.recp', 'tests/conformance/text.recp', 'tests/conformance/space.recp'].map(readRepo);
const classes = (line: string): string => pieces(line, new Set(['State'])).filter(([c]: string[]) => c).map(([c, t]: string[]) => `${c}:${t}`).join(' ');

test('colours never change the text', () => {
  for (const s of SCRIPTS) for (const l of s.split('\n')) assert.equal(pieces(l).map(([, t]: string[]) => t).join(''), l);
  const random = seededRandom(5), bits = ['"', '{', '}', '\\', '#', ' ', 'a', 'if', '(', ')', '.', '1.5', '20%', 'é', '🍳', '[', 'to', ':', '->'];
  for (let i = 0; i < 20000; i++) { const l = Array.from({ length: 1 + Math.floor(random() * 14) }, () => bits[Math.floor(random() * bits.length)]).join(''); assert.equal(pieces(l).map(([, t]: string[]) => t).join(''), l); }
});
test('colours', () => {
  assert.equal(classes('recp jump(high: float) -> bool  # up'), 'dec:recp fun:jump typ:float typ:bool com:# up');
  assert.equal(classes('if state == State.Idle and not on_floor'), 'ctl:if typ:State num:Idle ctl:and ctl:not');
  assert.equal(classes('log("hi {names("a")} # no {n + 1}!")'), 'fun:log str:"hi { fun:names str:"a" str:} # no { num:1 str:}!"');
  assert.equal(classes('move_to(a to b by 20%)'), 'fun:move_to ctl:to ctl:by num:20%');
  assert.equal(classes('step = speed.length + at'), 'mem:length');
  assert.equal(classes('var on = event'), 'dec:var');
});
test('Enter goes where the script goes', () => {
  // Every line of the samples, typed after the one before it, has to be reachable: same depth, or further out with Backspace.
  for (const s of SCRIPTS) {
    const { text } = format(s), ls = text.split('\n');
    ls.forEach((l, i) => {
      if (!i || !l.trim() || !ls[i - 1]!.trim()) return;
      const n = newLine(ls.slice(0, i).join('\n'), ''), offered = n.text.split('\n')[1]!.length, want = /^ */.exec(l)![0].length;
      assert.ok(offered >= want, `line ${i + 1} "${l}" needs ${want} spaces, Enter gives ${offered}`);
    });
  }
  const after = (before: string, rest = ''): string => newLine(before, rest).text;
  assert.equal(after('on tick(dt)'), '\n    ');
  assert.equal(after('    if a:  # why'), '\n        ');
  assert.equal(after('        return 5'), '\n    ');
  assert.equal(after('    log("if (")'), '\n    ');
  assert.equal(after('match s\n    1, 2'), '\n        ');
  assert.equal(after('on = 5'), '\n');
  assert.deepEqual(newLine('var a = list(', ')'), { text: '\n    \n', back: 1 });
  assert.equal(after('var a = list(\n    1,\n    2)'), '\n');
});
test('else finds its if', () => {
  assert.equal(tooDeep(['if a', '    log(1)', '    else']), 4);
  assert.equal(tooDeep(['if a', '    if b', '        log(1)', '    else']), 0);
  assert.equal(tooDeep(['match a', '    1', '        log(1)', '    else']), 0);
});
test('inside texts and calls', () => {
  assert.equal(insideText('log("a'), true);
  assert.equal(insideText('log("a {b'), false);
  assert.equal(insideText('log("a"'), false);
  assert.equal(insideText('a = 1 # x'), true);
  assert.deepEqual(callAround('go_to(foe at speed '), { name: 'go_to', arg: 1 });
  assert.deepEqual(callAround('log(clamp(1, 2, '), { name: 'clamp', arg: 2 });
  assert.equal(callAround('log(1)'), null);
});
test('every word of the language has a colour', () => {
  for (const s of SCRIPTS) { assert.ok(check(s).complete); for (const t of lex(s).tokens) if (t.kind === 'word' && !['of', 'to', 'by', 'step', 'range'].includes(t.value)) { const l = s.split('\n').find((x) => new RegExp(`^\\s*${t.value}\\b`).test(x)); if (l) assert.notEqual(pieces(l).find(([, x]: string[]) => x === t.value)?.[0], '', `${t.value} in "${l}"`); } }
});
test('listening to another script has colours', () => {
  const kind = (line: string, word: string): string => pieces(line).find(([, x]: string[]) => x === word)?.[0];
  const l = 'on Coin.scored(points, who)';
  assert.deepEqual([kind(l, 'on'), kind(l, 'Coin'), kind(l, 'scored')], ['dec', 'typ', 'fun']);
  assert.notEqual(kind('on start', 'start'), 'typ');
});
test('types are only suggested where a type can go', () => {
  for (const l of ['recp jump():', 'recp jump(high: float):', 'func a() -> int:', 'on tick(dt):', 'on start:', 'if a:', 'if a == 1: ', 'elif b:', 'else:', 'while a:', 'for i in 1 to 3:', 'repeat 3:', 'match s:', '    1:', '    "a", "b":', '    State.Idle:', 'case 1:', 'var a = dictionary("a": ', 'log("a: ', 'x:']) assert.equal(wantsType(l), false, l);
  for (const l of ['var a: ', 'prop hp:', '    var a: li', 'x: in', 'recp jump(high: ', 'recp jump(high: float, far:', 'func a() -> ', 'event hit(who: ac', 'var a: list of ', 'fn a(b: list of in']) assert.equal(wantsType(l), true, l);
});
