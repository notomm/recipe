// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'recipe-serve-')), main = fileURLToPath(new URL('../dist/main.js', import.meta.url)), ready = join(dir, 'ready.json');
const TEXT = 'script A\n\nvar hp = 3\n\non start\n    log(hp)\n';
let port = 0, token = '', child: ReturnType<typeof spawn>;
const get = (path: string, body?: object, headers: Record<string, string> = {}): Promise<{ code: number; text: string }> => new Promise((done, fail) => {
  const r = request({ host: '127.0.0.1', port, path, method: body ? 'POST' : 'GET', headers }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => done({ code: res.statusCode!, text })); });
  r.on('error', fail); r.end(body ? JSON.stringify(body) : undefined);
});
const ask = async <T>(body: object): Promise<T> => { const r = await get('/api', body, { 'x-recipe-token': token }); return JSON.parse(r.text) as T; };

before(async () => {
  writeFileSync(join(dir, 'project.godot'), ''); mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts', 'a.recp'), TEXT); writeFileSync(join(dir, 'secret.txt'), 'x');
  child = spawn(process.execPath, [main, 'serve', `--root=${dir}`, `--ready=${ready}`, `--parent=${process.pid}`], { stdio: 'inherit' });
  for (let i = 0; i < 100 && !existsSync(ready); i++) await new Promise((r) => { setTimeout(r, 50); });
  ({ port, token } = JSON.parse(readFileSync(ready, 'utf8')) as { port: number; token: string });
});
// Windows keeps the folder locked until the program has really closed
after(async () => {
  if (child.exitCode === null && child.signalCode === null) await new Promise<void>((done) => { child.once('exit', () => done()); child.kill(); });
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('only for those who have the key, and only from this computer', async () => {
  assert.equal((await get('/')).code, 403);
  assert.equal((await get('/api', { do: 'list' })).code, 403);
  assert.equal((await get('/api', { do: 'list' }, { 'x-recipe-token': token, host: 'evil.example' })).code, 403);
  assert.equal((await get(`/?token=${token}`)).code, 200);
  for (const path of ['../x.recp', 'secret.txt', '/etc/passwd', 'scripts/../../x.recp']) assert.equal((await get('/api', { do: 'open', path }, { 'x-recipe-token': token })).code, 400, path);
});
test('open, look, edit, save', async () => {
  assert.deepEqual(await ask({ do: 'list' }), { scripts: ['scripts/a.recp'] });
  const path = 'scripts/a.recp', { text } = await ask<{ text: string }>({ do: 'open', path });
  const look = await ask<{ complete: boolean; problems: []; tints: [number, string][][]; view: { roots: { id: string; slots: { id: string; items: { id: string }[] }[] }[] } }>({ do: 'look', path, text, view: true, tints: true });
  assert.deepEqual([look.complete, look.problems, look.tints[2]![0]], [true, [], [0, 'dec']]);
  const step = look.view.roots[0]!.slots[0]!.items[0]!.id;
  const edited = await ask<{ text: string }>({ do: 'edit', path, text, what: 'insert', at: { after: step }, value: 'hp = 2' });
  assert.equal(edited.text, `${TEXT}    hp = 2\n`);
  const next = await ask<typeof look>({ do: 'look', path, text: edited.text, view: true });
  assert.equal(next.view.roots[0]!.slots[0]!.items[0]!.id, step, 'nodes keep their IDs');
  assert.match((await ask<{ problem: string }>({ do: 'edit', path, text, what: 'insert', at: { after: step }, value: 'if (' })).problem, /\w/);
  await ask({ do: 'save', path, text: edited.text });
  assert.equal(readFileSync(join(dir, path), 'utf8'), edited.text);
  writeFileSync(join(dir, path), TEXT);
});
test('suggestions, Enter and building', async () => {
  const text = 'script A\non start\n    go_', c = await ask<{ choices: { text: string }[] }>({ do: 'choices', path: '', text, pos: text.length });
  assert.ok(c.choices.some((x) => x.text === 'go_to('));
  assert.deepEqual(await ask({ do: 'enter', text: 'script A\non start', pos: 17 }), { text: '\n    ', back: 0 });
  const b = await ask<{ ok: boolean; changed: string[] }>({ do: 'build', target: 'godot' });
  assert.equal(b.ok, true); assert.ok(b.changed.includes('recipe/a_recipe.gd'), b.changed.join()); assert.ok(existsSync(join(dir, 'recipe', 'recipe_prelude.gd')));
  writeFileSync(join(dir, 'scripts', 'b.recp'), 'script B\non start\n    log(nope)\n');
  const bad = await ask<{ files: { path: string; problems: { line: number; id: string }[] }[] }>({ do: 'check' });
  assert.deepEqual(bad.files.map((f) => [f.path, f.problems[0]!.id, f.problems[0]!.line]), [['scripts/b.recp', 'R2001', 2]]);
  assert.equal((await ask<{ ok: boolean }>({ do: 'build', target: 'godot' })).ok, false);
  rmSync(join(dir, 'scripts', 'b.recp'));
});
test('the menu for a new node', async () => {
  const path = 'scripts/a.recp', look = await ask<{ view: { roots: { slots: { id: string; items: { id: string }[] }[] }[] } }>({ do: 'look', path, text: TEXT, view: true }), step = look.view.roots[0]!.slots[0]!.items[0]!.id;
  const found = await ask<{ choices: { title: string; text: string; at: object }[] }>({ do: 'nodes', path, text: TEXT, at: { after: step }, query: 'print' });
  assert.deepEqual([found.choices[0]!.title, found.choices[0]!.at], ['print', { after: step }]);
  const made = await ask<{ text: string; node: string; field: string }>({ do: 'edit', path, text: TEXT, what: 'insert', at: { after: step }, value: found.choices[0]!.text });
  assert.ok(made.text.endsWith('    print("Hello")\n')); assert.ok(made.node && made.field);
  assert.ok((await ask<{ names: string[] }>({ do: 'names', path, text: TEXT, at: { after: step } })).names.includes('hp'));
  assert.match((await ask<{ text: string }>({ do: 'copy', path, text: TEXT, ids: [step] })).text, /^\S/);
});
