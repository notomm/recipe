// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Puts together what a release needs, in dist-release: npm run package
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'dist-release'), { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
rmSync(out, { recursive: true, force: true }); mkdirSync(out);

/** The rule for the name and the logo goes along with them. Outside the repository its links need their full address. */
const policy = readFileSync(join(root, '../docs/TRADEMARKS.md'), 'utf8').replace(/\]\((?!https?:)([^)]+)\)/g, (_, to) => `](${new URL(to, 'https://github.com/notomm/recipe/blob/main/docs/').href})`);

// ---- VS Code
const code = join(root, 'editors/vscode');
for (const [f, from] of [['LICENSE', '../LICENSE'], ['CHANGELOG.md', '../docs/CHANGELOG.md']]) copyFileSync(join(root, from), join(code, f));
writeFileSync(join(code, 'TRADEMARKS.md'), policy);
const r = spawnSync(process.execPath, [join(root, 'node_modules/@vscode/vsce/vsce'), 'package', '--no-dependencies', '--out', join(out, `recipe-vscode-${version}.vsix`)], { cwd: code, stdio: 'inherit' });
if (r.status !== 0) process.exit(1);

// ---- The command, the Godot addon and the Unreal plugin, all with the compiler in one file
const stage = join(out, 'stage'), cli = join(root, 'packages/cli/dist/recipe.mjs'), licence = join(root, '../LICENSE');
/** Zips folders of the stage under the names they have there. */
function zip(name, folders) {
  const files = {};
  const add = (dir, at) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name), to = `${at}/${e.name}`; if (e.isDirectory()) add(p, to); else files[to] = [readFileSync(p), { mtime: new Date('2026-01-01T12:00:00Z'), os: 3, attrs: (e.name === 'recipe' ? 0o755 : 0o644) << 16 }]; } };
  for (const f of folders) add(join(stage, f), f);
  writeFileSync(join(out, name), zipSync(files, { level: 9 }));
}
const rule = (to) => writeFileSync(join(stage, to, 'TRADEMARKS.md'), policy);
const put = (from, to) => { mkdirSync(dirname(join(stage, to)), { recursive: true }); cpSync(from, join(stage, to), { recursive: true }); };

put(join(root, 'plugins/godot/addons/recipe'), 'addons/recipe'); put(cli, 'addons/recipe/bin/recipe.mjs'); put(licence, 'addons/recipe/LICENSE'); rule('addons/recipe');
zip(`recipe-godot-addon-${version}.zip`, ['addons']);

put(join(root, 'plugins/unreal/Recipe'), 'Recipe'); put(cli, 'Recipe/Resources/recipe.mjs'); put(licence, 'Recipe/LICENSE'); rule('Recipe');
zip(`recipe-unreal-plugin-${version}-source.zip`, ['Recipe']);

// The sample game with the addon and the plugin in place, ready to change.
put(join(root, 'samples/game/README.md'), 'MidnightSnack/README.md'); put(join(root, 'samples/game/CREDITS.md'), 'MidnightSnack/CREDITS.md'); put(licence, 'MidnightSnack/LICENSE');
put(join(root, '../docs/images/game.png'), 'MidnightSnack/game.png');
const readme = join(stage, 'MidnightSnack/README.md');
writeFileSync(readme, readFileSync(readme, 'utf8').replace('../../../docs/images/', '').replace(/\]\(scripts\//g, '](godot/scripts/').replace(/- \*\*In this repository:.*\n/, ''));
writeFileSync(join(stage, 'MidnightSnack/CREDITS.md'), readFileSync(join(stage, 'MidnightSnack/CREDITS.md'), 'utf8').replace('[`tools/build-game.mjs`](../../tools/build-game.mjs)', 'a program in the Recipe repository'));
const own = (p) => !/[\\/](\.godot|Binaries|Intermediate|Saved|DerivedDataCache|\.vs)([\\/]|$)|\.(uid|import|sln)$/.test(p);
for (const engine of ['godot', 'unreal']) cpSync(join(root, 'samples/game', engine), join(stage, 'MidnightSnack', engine), { recursive: true, filter: own });
cpSync(join(stage, 'addons'), join(stage, 'MidnightSnack/godot/addons'), { recursive: true });
cpSync(join(stage, 'Recipe'), join(stage, 'MidnightSnack/unreal/Plugins/Recipe'), { recursive: true });
appendFileSync(join(stage, 'MidnightSnack/godot/project.godot'), '\n[editor_plugins]\n\nenabled=PackedStringArray("res://addons/recipe/plugin.cfg")\n');
zip(`recipe-sample-game-${version}.zip`, ['MidnightSnack']);

// The command needs Node on the computer for now, so these differ only in how they are started.
for (const system of ['windows-x64', 'macos-arm64', 'linux-x64']) {
  rmSync(join(stage, 'recipe-cli'), { recursive: true, force: true });
  put(cli, 'recipe-cli/recipe.mjs'); put(licence, 'recipe-cli/LICENSE'); rule('recipe-cli');
  if (system.startsWith('windows')) writeFileSync(join(stage, 'recipe-cli/recipe.cmd'), '@node "%~dp0recipe.mjs" %*\r\n');
  else writeFileSync(join(stage, 'recipe-cli/recipe'), '#!/bin/sh\nexec node "$(dirname "$0")/recipe.mjs" "$@"\n');
  zip(`recipe-cli-${version}-${system}.zip`, ['recipe-cli']);
}
rmSync(stage, { recursive: true });

const made = readdirSync(out).filter((f) => f !== 'SHA256SUMS.txt').sort();
writeFileSync(join(out, 'SHA256SUMS.txt'), made.map((f) => `${createHash('sha256').update(readFileSync(join(out, f))).digest('hex')}  ${f}\n`).join(''));
console.log(`\nMade in dist-release:\n${made.map((f) => `  ${f}`).join('\n')}`);
