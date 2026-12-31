// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const main = fileURLToPath(new URL('../dist/main.js', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'recipe-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
function folder(files: Record<string, string>): string { const d = join(dir, String(++n)); mkdirSync(d); for (const [f, text] of Object.entries(files)) writeFileSync(join(d, f), text); return d; }
const recipe = (cwd: string, ...args: string[]) => { const r = spawnSync(process.execPath, [main, ...args], { cwd, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const GOOD = 'script A\n\nvar a = 1\n\non start\n    log(a)\n', BAD = 'script A\nvar a = nope\non start\n    log(a)\n', UGLY = 'script   A\nvar a=1\non start\n  log( a )\n', BROKEN = 'script A\nvar   a = = 1\n';

test('check', () => {
  const d = folder({ 'good.recp': GOOD });
  assert.deepEqual(recipe(d, 'check'), { code: 0, out: '1 script, 0 errors, 0 warnings\n', err: '' });
  const b = recipe(folder({ 'bad.recp': BAD }), 'check', 'bad.recp');
  assert.equal(b.code, 1);
  assert.match(b.err, /^bad\.recp:2:9 error R2001: There is no variable called nope\. \[n\w+\]\n {4}var a = nope\n {12}\^\^\^\^/);
});
test('check --json', () => { const r = recipe(folder({ 'bad.recp': BAD }), 'check', '--json'); assert.equal(r.code, 1); const [p] = JSON.parse(r.out); assert.deepEqual([p.file, p.id, p.span.line, p.message.text], ['bad.recp', 'R2001', 2, 'There is no variable called nope.']); });
test('format', () => {
  const d = folder({ 'ugly.recp': UGLY });
  assert.equal(recipe(d, 'format', '--check').code, 1);
  assert.equal(readFileSync(join(d, 'ugly.recp'), 'utf8'), UGLY, '--check writes nothing');
  assert.equal(recipe(d, 'format').code, 0);
  assert.equal(readFileSync(join(d, 'ugly.recp'), 'utf8'), 'script A\nvar a = 1\non start\n    log(a)\n');
  assert.equal(recipe(d, 'format', '--check').code, 0);
});
test('sync writes the sidecar once and keeps IDs after an edit', () => {
  const d = folder({ 'a.recp': GOOD }), ir = join(d, 'a.recp.ir.json');
  assert.equal(recipe(d, 'sync').code, 0);
  const first = JSON.parse(readFileSync(ir, 'utf8'));
  assert.equal(recipe(d, 'sync', '--check').code, 0);
  writeFileSync(join(d, 'a.recp'), GOOD.replace('var a = 1', 'var b = 2\nvar a = 1').replace('log(a)', 'log(a + b)'));
  assert.equal(recipe(d, 'sync', '--check').code, 1);
  recipe(d, 'sync');
  const second = JSON.parse(readFileSync(ir, 'utf8'));
  assert.equal(second.script.body[1].id, first.script.body[0].id);
});
test('broken scripts and sidecars are left alone', () => {
  const d = folder({ 'x.recp': BROKEN, 'y.recp': GOOD, 'y.recp.ir.json': '{ "format": "recipe-ir", "version": 99 }' });
  assert.equal(recipe(d, 'format').code, 1);
  assert.equal(recipe(d, 'sync').code, 1);
  assert.equal(readFileSync(join(d, 'x.recp'), 'utf8'), BROKEN);
  assert.equal(existsSync(join(d, 'x.recp.ir.json')), false);
  assert.match(readFileSync(join(d, 'y.recp.ir.json'), 'utf8'), /99/);
});
test('wrong commands say what to do', () => {
  const d = folder({ 'a.recp': GOOD });
  for (const args of [['nope'], [], ['check', 'missing.recp'], ['check', '--odd'], ['build'], ['build', '--target=godot'], ['build', '--target=toString']]) { const r = recipe(d, ...args); assert.equal(r.code, 2, args.join(' ')); assert.ok(r.err.length > 10); }
  assert.equal(recipe(d, '--version').out.trim(), JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  assert.equal(recipe(d, '--help').code, 0);
});

test('build writes C++, leaves edited files alone, and touches nothing without a reason', () => {
  const d = folder({ 'a.recp': GOOD, 'Shop.Build.cs': '' }), args = ['build', '--target=unreal', '--out=Recipe'], file = join(d, 'Recipe', 'ARecipe.cpp');
  const first = recipe(d, ...args);
  assert.equal(first.err, '');
  assert.equal(first.code, 0);
  assert.match(first.out, /a\.recp\.ir\.json: made\n.*RecipePrelude\.h: made\n.*ARecipe\.h: made\n.*ARecipe\.cpp: made\n1 script, 0 errors/);
  assert.match(readFileSync(join(d, 'Recipe', 'ARecipe.h'), 'utf8'), /class SHOP_API UARecipe/, 'the module comes from the .Build.cs');
  assert.equal(recipe(d, ...args).out, '1 script, 0 errors\n', 'a second build changes nothing');
  assert.equal(recipe(d, ...args, '--check').code, 0);

  const mine = `${readFileSync(file, 'utf8')}// mine\n`;
  writeFileSync(file, mine);
  const again = recipe(d, ...args);
  assert.equal(again.code, 1);
  assert.match(again.err, /ARecipe\.cpp: warning: was changed by hand, so it was left alone/);
  assert.equal(readFileSync(file, 'utf8'), mine);
  assert.equal(recipe(d, ...args, '--force').code, 0);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /mine/);
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('\n', '\r\n'));
  assert.equal(recipe(d, ...args).code, 0, 'Windows line ends are no edit');

  writeFileSync(file, 'int x;\n');
  assert.match(recipe(d, ...args).err, /was not made by Recipe/);
  assert.equal(readFileSync(file, 'utf8'), 'int x;\n');
});
test('build says what is wrong', () => {
  const d = folder({ 'bad.recp': BAD, 'list.recp': 'script L\nvar x: list of list of actor\n', 'a.recp': GOOD, 'b.recp': GOOD }), out = ['build', '--target=unreal', '--out=o'];
  assert.match(recipe(d, ...out).err, /There is no \.Build\.cs in or above o/);
  assert.match(recipe(d, 'build', '--target=unreal').err, /--out=/);
  const r = recipe(d, ...out, '--module=Shop', 'bad.recp');
  assert.equal(r.code, 1);
  assert.match(r.err, /R2001/);
  assert.equal(existsSync(join(d, 'o')), false);
  assert.match(recipe(d, ...out, '--module=Shop', 'list.recp').err, /^list\.recp:2:\d+ error R7001/);
  const twin = recipe(d, ...out, '--module=Shop', 'a.recp', 'b.recp');
  assert.equal(twin.code, 1);
  assert.match(twin.err, /b\.recp: error: has the same script name as a\.recp/);
});
for (const [target, file, helpers] of [['godot', 'a_recipe.gd', 'recipe_prelude.gd'], ['csharp', 'ARecipe.cs', 'RecipePrelude.cs']] as const) test(`build --target=${target}`, () => {
  const d = folder({ 'a.recp': GOOD }), args = ['build', `--target=${target}`, '--out=made'], path = join(d, 'made', file);
  const first = recipe(d, ...args);
  assert.deepEqual([first.code, first.err], [0, '']);
  assert.ok(existsSync(join(d, 'made', helpers)));
  assert.equal(recipe(d, ...args).out, '1 script, 0 errors\n', 'a second build changes nothing');
  writeFileSync(path, readFileSync(path, 'utf8').replace(' 1', ' 2'));
  assert.match(recipe(d, ...args).err, /was changed by hand, so it was left alone/);
  assert.equal(recipe(d, ...args, '--force').code, 0);
  assert.equal(recipe(d, ...args, '--module=X').code, 2, '--module is for Unreal');
});
test('scripts of a project know the events of each other', () => {
  const ears = (event: string, args: string): string => `script Ears\n\non Coin.${event}(${args})\n    log("coin")\n`;
  const d = folder({ 'project.godot': '', 'ears.recp': ears('scored', 'points, who') });
  assert.match(recipe(d, 'check').err, /R2016/, 'there is no Coin yet');
  mkdirSync(join(d, 'items'));
  writeFileSync(join(d, 'items', 'coin.recp'), 'script Coin\n\nevent scored(points: int)\n\non start\n    emit scored(1)\n');
  assert.doesNotMatch(recipe(d, 'check', 'ears.recp').err, /error/, 'found, although only one file was named');
  for (const target of ['godot', 'csharp']) assert.equal(recipe(d, 'build', `--target=${target}`, `--out=${target}`).code, 0);
  assert.match(readFileSync(join(d, 'godot', 'ears_recipe.gd'), 'utf8'), /R\.hear\(self, "Coin", "scored", _on_coin_scored\)/);
  assert.match(readFileSync(join(d, 'csharp', 'EarsRecipe.cs'), 'utf8'), /CoinRecipe\.ScoredAnywhere \+= OnCoinScored;/);
  writeFileSync(join(d, 'ears.recp'), ears('lost', ''));
  assert.match(recipe(d, 'check').err, /R2017/);
});
