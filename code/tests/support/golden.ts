// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Generated code for the samples, kept in tests/golden, so a change of the generator shows up in a review.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { decode, inspectGenerated, readRepo, walk, type IrDocument } from './core.ts';

const SHOWN = ['const', 'prop', 'var', 'event', 'enum', 'fn', 'on', 'assign', 'do', 'emit', 'return', 'if', 'match', 'each', 'range', 'while', 'repeat', 'stop', 'skip'];

export const SAMPLES = ['movement/mover', 'inventory/inventory', 'chase/chaser'] as const;
/** `files`: name and text. `breakIt`: a small change by hand, which has to be noticed. */
export function checkGolden(folder: string, sample: string, generate: (doc: IrDocument, file: string) => [string, string][], breakIt: (text: string) => string): void {
  const doc = decode(readRepo(`samples/${sample}.recp.ir.json`)).doc!, files = generate(doc, `${sample.split('/')[1]}.recp`);
  for (const [name, text] of files) {
    const at = `tests/golden/${folder}/${name}`, url = new URL(`../../${at}`, import.meta.url);
    if (process.env['RECIPE_UPDATE_GOLDEN']) { mkdirSync(new URL('.', url), { recursive: true }); writeFileSync(url, text); }
    assert.equal(text, readRepo(at));
    assert.equal(inspectGenerated(text), 'ours');
    assert.notEqual(breakIt(text), text);
    assert.equal(inspectGenerated(breakIt(text)), 'edited');
  }
  // Every node the code mentions exists, and every declaration and statement is mentioned.
  const ids = new Set<string>(), wanted = new Set<string>();
  walk(doc.script, (n) => { ids.add(n.id); if (SHOWN.includes(n.kind)) wanted.add(n.id); });
  const named = new Set([...files.map((f) => f[1]).join('\n').matchAll(/@recipe-node: (\w+)/g)].map((m) => m[1]!));
  for (const n of named) assert.ok(ids.has(n), n);
  for (const n of wanted) assert.ok(named.has(n), n);
}
