// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Talks to the language server the way an editor does, over two pipes.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { serve } from '@kitchen-suite/recipe-lsp';

type Rpc = typeof import('vscode-languageserver/node');
const rpc = createRequire(new URL('../package.json', import.meta.url))('vscode-languageserver/node') as Rpc;
const dir = mkdtempSync(join(tmpdir(), 'recipe-lsp-')), url = (f: string): string => pathToFileURL(join(dir, f)).href;
const up = new PassThrough(), down = new PassThrough(), client = rpc.createProtocolConnection(new rpc.StreamMessageReader(down), new rpc.StreamMessageWriter(up));
const problems = new Map<string, { code?: string | number; severity?: number }[]>();
let version = 1;
const settle = (): Promise<void> => new Promise((r) => { setTimeout(r, 60); });

before(async () => {
  mkdirSync(join(dir, 'items'));
  writeFileSync(join(dir, 'items', 'coin.recp'), 'script Coin\n\nevent scored(points: int)\n\non start\n    emit scored(1)\n');
  serve(rpc.createConnection(rpc.ProposedFeatures.all, new rpc.StreamMessageReader(up), new rpc.StreamMessageWriter(down)));
  client.listen();
  client.onNotification('textDocument/publishDiagnostics', (p: { uri: string; diagnostics: [] }) => { problems.set(p.uri, p.diagnostics); });
  await client.sendRequest('initialize', { processId: null, rootUri: null, capabilities: {}, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'x' }] });
  await client.sendNotification('initialized', {});
});
after(() => { client.dispose(); up.destroy(); down.destroy(); rmSync(dir, { recursive: true, force: true }); });

const open = async (f: string, text: string): Promise<void> => { await client.sendNotification('textDocument/didOpen', { textDocument: { uri: url(f), languageId: 'recipe', version: version++, text } }); await settle(); };
const change = async (f: string, text: string): Promise<void> => { await client.sendNotification('textDocument/didChange', { textDocument: { uri: url(f), version: version++ }, contentChanges: [{ text }] }); await settle(); };
const ask = <T>(what: string, f: string, line: number, character: number, more: object = {}): Promise<T> => client.sendRequest(`textDocument/${what}`, { textDocument: { uri: url(f) }, position: { line, character }, ...more });

test('mistakes appear while writing, also across scripts', async () => {
  await open('a.recp', 'script A\n\non Coin.scored(points)\n    log(points + nope)\n');
  assert.deepEqual(problems.get(url('a.recp'))!.map((d) => d.code), ['R2001']);
  await change('a.recp', 'script A\n\non Coin.scored(points)\n    log(points)\n');
  assert.deepEqual(problems.get(url('a.recp')), []);
  await open('items/coin.recp', 'script Coin\n\nevent found(points: int)\n');
  assert.deepEqual(problems.get(url('a.recp'))!.map((d) => d.code), ['R2017'], 'the event has another name now');
  await change('items/coin.recp', 'script Coin\n\nevent scored(points: int)\n');
  assert.deepEqual(problems.get(url('a.recp')), []);
});
test('suggestions, help and hover', async () => {
  await change('a.recp', 'script A\n\non Coin.scored(points)\n    log(points)\n    go_\n');
  const c = await ask<{ items: { label: string; textEdit: { newText: string } }[] }>('completion', 'a.recp', 4, 7);
  assert.equal(c.items.find((i) => i.label === 'go_to')?.textEdit.newText, 'go_to($1)$0');
  const h = await ask<{ contents: { value: string } }>('hover', 'a.recp', 2, 10);
  assert.match(h.contents.value, /event Coin\.scored\(points: int\)/);
  const d = await ask<{ uri: string; range: { start: { line: number } } }>('definition', 'a.recp', 2, 10);
  assert.deepEqual([d.uri, d.range.start.line], [url('items/coin.recp'), 2]);
  await change('a.recp', 'script A\n\non start\n    log(clamp(1, 2\n');
  const s = await ask<{ activeParameter: number; signatures: { label: string }[] }>('signatureHelp', 'a.recp', 3, 18);
  assert.equal(s.activeParameter, 1); assert.match(s.signatures[0]!.label, /^clamp\(/);
});
test('formatting, colours, outline and fixes', async () => {
  await change('a.recp', 'script   A\r\nvar a=1\r\non start\r\n  log( a )\r\n');
  const [f] = await ask<{ newText: string }[]>('formatting', 'a.recp', 0, 0, { options: { tabSize: 4, insertSpaces: true } });
  assert.equal(f!.newText, 'script A\r\nvar a = 1\r\non start\r\n    log(a)\r\n');
  const t = await ask<{ data: number[] }>('semanticTokens/full', 'a.recp', 0, 0);
  assert.equal(t.data.length % 5, 0); assert.deepEqual(t.data.slice(0, 5), [0, 0, 6, 6, 0]);
  const o = await ask<{ name: string }[]>('documentSymbol', 'a.recp', 0, 0);
  assert.deepEqual(o.map((x) => x.name), ['a', 'on start']);
  await change('a.recp', 'script A\n\nfunction jump()\n    log(1)\n');
  const x = await client.sendRequest<{ title: string; edit: { changes: Record<string, { newText: string }[]> } }[]>('textDocument/codeAction', { textDocument: { uri: url('a.recp') }, range: { start: { line: 2, character: 0 }, end: { line: 2, character: 8 } }, context: { diagnostics: [] } });
  assert.equal(x[0]?.edit.changes[url('a.recp')]![0]!.newText, 'func');
});
test('Enter goes to the right depth, else under its if', async () => {
  await change('a.recp', 'script A\n\non start\n');
  const e = await ask<{ newText: string }[]>('onTypeFormatting', 'a.recp', 3, 0, { ch: '\n', options: {} });
  assert.equal(e[0]!.newText, '    ');
  await change('a.recp', 'script A\non start\n    if 1 > 0\n        log(1)\n        else');
  const d = await ask<{ newText: string; range: { end: { character: number } } }[]>('onTypeFormatting', 'a.recp', 4, 12, { ch: 'e', options: {} });
  assert.deepEqual([d[0]!.newText, d[0]!.range.end.character], ['', 4]);
});
