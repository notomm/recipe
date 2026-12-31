// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { check, readRepo, renderDiagnostic } from './support/core.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const node = (...args: string[]) => { const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); };

test('suite files fit their schemas', () => {
  for (const [file, schema] of [['tools/suite/recipe-release.json', 'schema/recipe-release.v1.schema.json'], ['tools/suite/get-started.json', 'schema/get-started.v1.schema.json']] as const) {
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(JSON.parse(readRepo(schema)));
    assert.ok(validate(JSON.parse(readRepo(file))), `${file}: ${JSON.stringify(validate.errors)}`);
  }
});
test('the icon is the same everywhere', () => {
  const line = /d="(M97\.37[^"]+)"/.exec(readRepo('docs/branding/icon.svg'))![1]!;
  for (const f of ['docs/branding/mark.svg', 'docs/branding/recp.svg', 'editors/vscode/media/file.svg', 'plugins/godot/addons/recipe/icon.svg', 'plugins/unreal/Recipe/Resources/Mark.svg', 'packages/node-view/src/page.html', 'packages/cli/src/serve.ts', 'docs/manual/en.html']) assert.ok(readRepo(f).includes(line), f);
});
test('sample sidecars and layout are up to date', () => { node('packages/cli/dist/main.js', 'sync', '--check', 'samples'); node('packages/cli/dist/main.js', 'format', '--check', 'samples'); });
test('the sample game is what its scripts and its plan make', () => node('tools/build-game.mjs', '--check'));
test('the reference in the manual is up to date', () => node('tools/write-manual.mjs', '--check'));
test('whole scripts in the documentation are correct', () => {
  let n = 0;
  for (const f of ['README.md', 'docs/design/proposal.md', 'docs/manual/en.html']) {
    const text = readRepo(f).replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
    for (const m of text.matchAll(/(?:```\n|<pre><code>)(script [\s\S]*?)(?:```|<\/code>)/g)) {
      n++;
      assert.deepEqual(check(m[1]!).diagnostics.map((d) => renderDiagnostic(d, { file: f, source: m[1]! })), []);
    }
  }
  assert.equal(n, 5);
});
