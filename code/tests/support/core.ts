// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { decodeValue, messageOf, type IrDocument } from '@kitchen-suite/recipe-core';

export * from '@kitchen-suite/recipe-core';

const root = new URL('../../', import.meta.url);
export const samplePaths: string[] = readdirSync(new URL('samples/', root), { recursive: true, encoding: 'utf8' })
  .map((p) => p.replaceAll('\\', '/')).filter((p) => p.endsWith('.recp')).sort();
/** Files are read with \n line ends, whatever Git did on Windows. */
/** A file of the repository: docs/, schema/ and the README are next to the code's folder, everything else is in it. */
export const readRepo = (path: string): string => readFileSync(new URL(/^(docs|schema)\/|^README\.md$/.test(path) ? `../${path}` : path, root), 'utf8').replaceAll('\r\n', '\n');
export const sample = (path: string): string => readRepo(`samples/${path}`);

/** Loads a document the way a file is loaded, and fails the test if it is refused. */
export function loadable(raw: unknown): IrDocument {
  const { doc, diagnostics } = decodeValue(raw);
  assert.ok(doc, diagnostics.map((d) => messageOf(d).text).join('\n'));
  return doc;
}

/** The document without IDs and layout, to compare what the script says. */
export const meaning = (doc: IrDocument): unknown => JSON.parse(JSON.stringify(doc.script, (k, v: unknown) => (k === 'id' ? undefined : v)));
