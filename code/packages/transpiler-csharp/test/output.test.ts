// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventNames, generateCSharp, pascal, PRELUDE_VERSION } from '@kitchen-suite/recipe-transpiler-csharp';
import { check, readRepo } from '../../../tests/support/core.ts';
import { checkGolden, SAMPLES } from '../../../tests/support/golden.ts';

const make = (source: string): string => generateCSharp(check(source).doc, { file: 'x.recp' }).files!.source;

for (const sample of SAMPLES) test(`golden files: ${sample}`, () => checkGolden('csharp', sample, (doc, file) => { const f = generateCSharp(doc, { file }).files!; return [[f.fileName, f.source]]; }, (text) => text.replace(': Node', ': Node3D')));

test('names', () => {
  assert.deepEqual(['jump_speed', 'Speed', '_a', 'x2', '__'].map(pascal), ['JumpSpeed', 'Speed', 'A', 'X2', 'X']);
  assert.deepEqual([...eventNames(['ready', 'scored', 'Scored', 'tree_exited'])], [['ready', 'Ready2'], ['scored', 'Scored'], ['Scored', 'Scored2'], ['tree_exited', 'TreeExited2']]);
  const text = make('script T\nvar name = 1\nfunc get_tree(string: int) -> int\n    return string + name\non start\n    if get_tree(1) > 0\n        var a = 1\n        log(a)\n    var a = 2\n    log(a)\n');
  for (const n of ['private int _name', 'public int GetTree2(int string2)', 'int a = 1;', 'int a2 = 2;']) assert.ok(text.includes(n), n);
  assert.match(readRepo('packages/transpiler-csharp/prelude/RecipePrelude.cs'), new RegExp(`const int Version = ${PRELUDE_VERSION};`));
});
test('leaving a loop from inside a match is no switch', () => {
  const text = make('script T\non start\n    for i in 1 to 3\n        match i\n            1\n                stop\n            else\n                log(i)\n');
  assert.doesNotMatch(text, /switch/);
  assert.match(text, /if \(subject == 1\)/);
});
test('an event that Godot cannot carry is still an event in C#', () => {
  const text = make('script T\nevent found(grid: list of list of int)\non start\n    emit found(list(list(1)))\n');
  assert.doesNotMatch(text, /\[Signal\]|EmitSignal/);
  assert.match(text, /FoundAnywhere\?\.Invoke\(_me, grid\)/);
});
test('a script with mistakes makes no file', () => assert.equal(generateCSharp(check('script T\non start\n    log(nope)\n').doc, { file: 'x.recp' }).files, null));
