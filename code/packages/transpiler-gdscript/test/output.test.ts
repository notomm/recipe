// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateGodot, PRELUDE_VERSION } from '@kitchen-suite/recipe-transpiler-gdscript';
import { check, readRepo } from '../../../tests/support/core.ts';
import { checkGolden, SAMPLES } from '../../../tests/support/golden.ts';

const make = (source: string): string => generateGodot(check(source).doc, { file: 'x.recp' }).files!.source;

for (const sample of SAMPLES) test(`golden files: ${sample}`, () => checkGolden('godot', sample, (doc, file) => { const f = generateGodot(doc, { file }).files!; return [[f.fileName, f.source]]; }, (text) => text.replace('extends Node', 'extends Node3D')));

test('everything has a type', () => {
  for (const s of ['mover', 'inventory', 'chaser']) {
    const text = readRepo(`tests/golden/godot/${s}_recipe.gd`);
    for (const line of text.split('\n')) {
      if (/^\s*(static )?var (?!_walk)/.test(line)) assert.match(line, /var \w+: /, line);
      if (/^func /.test(line)) assert.match(line, /\) -> [\w[\], ]+:/, line);
    }
  }
  assert.match(readRepo('packages/transpiler-gdscript/prelude/recipe_prelude.gd'), new RegExp(`const VERSION := ${PRELUDE_VERSION}\\b`));
});
test('names stay as they are, unless Godot has them already', () => {
  const text = make('script T\nvar jump_speed = 1\nvar name = 2\nvar name_ = 3\nvar Sprite2D = 4\nenum Side = Left, pass\non start\n    log(jump_speed + name + name_ + Sprite2D)\n    log(Side.pass)\n');
  for (const n of ['var jump_speed:', 'var name_:', 'var name__:', 'var Sprite2D_:', 'enum TSide { Left, pass_ }']) assert.ok(text.includes(n), n);
});
test('a script with mistakes makes no file', () => assert.equal(generateGodot(check('script T\non start\n    log(nope)\n').doc, { file: 'x.recp' }).files, null));
