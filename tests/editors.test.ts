// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The parts around the compiler: the VS Code extension's papers, and the Godot addon in the real editor.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readRepo } from './support/core.ts';
import { godot } from './support/godot.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

test('VS Code: every command and file that is announced exists', () => {
  const p = JSON.parse(readRepo('editors/vscode/package.json')), source = readRepo('editors/vscode/src/extension.ts');
  const targets = [...source.matchAll(/build(\w+): '/g)].map((m) => `recipe.build${m[1]}`);
  assert.deepEqual(p.contributes.commands.map((c: { command: string }) => c.command).sort(), ['recipe.showNodes', ...targets].sort());
  for (const f of [p.icon, p.contributes.languages[0].configuration, p.contributes.languages[0].icon.dark, p.contributes.grammars[0].path]) assert.ok(existsSync(join(root, 'editors/vscode', f)), f);
  const walk = (x: unknown): void => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (typeof v === 'string' && ['match', 'begin'].includes(k)) assert.doesNotThrow(() => new RegExp(v), v); walk(v); } };
  walk(JSON.parse(readRepo('editors/vscode/syntaxes/recipe.tmLanguage.json')));
});
test('versions agree everywhere', () => {
  const { version } = JSON.parse(readRepo('package.json'));
  assert.match(readRepo('plugins/godot/addons/recipe/plugin.cfg'), new RegExp(`version="${version}"`));
  assert.equal(JSON.parse(readRepo('plugins/unreal/Recipe/Recipe.uplugin')).VersionName, version);
  assert.equal(JSON.parse(readRepo('editors/vscode/package.json')).version, version);
});
test('Godot: the addon starts in the editor, builds the scripts, and cleans up', { skip: godot ? false : 'needs Godot 4: put it on the path or set GODOT', timeout: 120_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-addon-'));
  try {
    cpSync(join(root, 'plugins/godot/addons'), join(dir, 'addons'), { recursive: true });
    mkdirSync(join(dir, 'addons/recipe/bin'), { recursive: true }); cpSync(join(root, 'packages/cli/dist/recipe.mjs'), join(dir, 'addons/recipe/bin/recipe.mjs'));
    mkdirSync(join(dir, 'scripts')); cpSync(join(root, 'samples/movement/mover.recp'), join(dir, 'scripts/mover.recp'));
    writeFileSync(join(dir, 'project.godot'), 'config_version=5\n\n[application]\n\nconfig/name="Test"\n\n[editor_plugins]\n\nenabled=PackedStringArray("res://addons/recipe/plugin.cfg")\n');
    const text: string[] = [];
    // The first time, Godot is busy looking at the files; the second time everything is known.
    for (let i = 0; i < 2; i++) { const r = spawnSync(godot!, ['--headless', '--editor', '--quit-after', '600', '--path', dir], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${join(process.execPath, '..')}:${process.env['PATH']}` } }); text.push(r.stdout + r.stderr); }
    assert.doesNotMatch(text.join('\n'), /SCRIPT ERROR/);
    assert.match(readFileSync(join(dir, 'recipe/mover_recipe.gd'), 'utf8'), /class_name MoverRecipe/);
    assert.ok(!existsSync(join(dir, '.godot/recipe_service.json')), 'the compiler stopped');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
