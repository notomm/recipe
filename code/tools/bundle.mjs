// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Puts the parts that run without npm into single files: the node view for a browser, and the recipe command.
import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url)), licence = '/* Recipe. SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors. SPDX-License-Identifier: MIT */';
const common = { absWorkingDir: root, bundle: true, logLevel: 'warning', banner: { js: licence }, legalComments: 'none' };
await build({ ...common, entryPoints: ['packages/node-view/src/index.js'], outfile: 'packages/node-view/dist/recipe-node-view.js', format: 'esm', platform: 'browser', target: 'es2022', loader: { '.html': 'text', '.css': 'text' } });

const text = (path) => readFileSync(new URL(`../packages/${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const files = {
  'RecipePrelude.h': text('transpiler-unreal-cpp/prelude/RecipePrelude.h'), 'recipe_prelude.gd': text('transpiler-gdscript/prelude/recipe_prelude.gd'), 'RecipePrelude.cs': text('transpiler-csharp/prelude/RecipePrelude.cs'),
  'recipe-node-view.js': text('node-view/dist/recipe-node-view.js'),
};
await build({ ...common, entryPoints: ['packages/cli/dist/main.js'], outfile: 'packages/cli/dist/recipe.mjs', format: 'esm', platform: 'node', target: 'node20', define: { RECIPE_FILES: JSON.stringify(files) } });

const vscode = { ...common, minify: true, target: 'node20', platform: 'node', format: 'cjs' }, out = (f) => `editors/vscode/dist/${f}`;
await build({ ...vscode, entryPoints: ['editors/vscode/src/extension.ts'], outfile: out('extension.cjs'), external: ['vscode'] });
await build({ ...vscode, entryPoints: ['editors/vscode/src/server.ts'], outfile: out('server.cjs') });
await build({ ...common, minify: true, entryPoints: ['editors/vscode/src/webview.ts'], outfile: out('webview.js'), format: 'iife', platform: 'browser', target: 'es2022' });
copyFileSync(new URL('../packages/cli/dist/recipe.mjs', import.meta.url), new URL(`../${out('recipe.mjs')}`, import.meta.url));
