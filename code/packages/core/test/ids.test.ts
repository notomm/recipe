// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, print, sample, walk, type IrDocument, type Node } from '../../../tests/support/core.ts';

const BASE = `script Demo

var speed = 1.0
var hits = 0

fn hurt(amount: int)
    hits += amount
    log("hits {hits}")

on tick(dt)
    move(UP * speed * dt)
    if hits > 3
        destroy(self)
`;
const before = parse(BASE).doc;
const all = (d: IrDocument): Node[] => { const out: Node[] = []; walk(d.script, (n) => out.push(n)); return out; };
/** Edits the text and says which IDs were lost and which are new. */
function edit(from: string, to: string): { doc: IrDocument; lost: Node[]; added: Node[] } {
  assert.ok(BASE.includes(from));
  const doc = parse(BASE.replace(from, to), { previous: before }).doc;
  const old = new Set(all(before).map((n) => n.id)), now = new Set(all(doc).map((n) => n.id));
  assert.equal(now.size, all(doc).length, 'IDs are unique');
  return { doc, lost: all(before).filter((n) => !now.has(n.id)), added: all(doc).filter((n) => !old.has(n.id)) };
}
const kinds = (ns: Node[]): string[] => ns.map((n) => n.kind);
const find = (d: IrDocument, test: (n: Node) => boolean): string => all(d).find(test)!.id;

test('the same text keeps every ID', () => assert.deepEqual(parse(print(before), { previous: before }).doc, before));
test('comments and layout do not touch IDs', () => { const r = edit('    hits += amount', '    # why\n\n    hits   +=  amount # x'); assert.deepEqual([r.lost, r.added], [[], []]); });
test('a new line only adds its own nodes', () => {
  const r = edit('    hits += amount\n', '    log(1)\n    hits += amount\n    log(1)\n');
  assert.deepEqual(kinds(r.lost), []);
  assert.deepEqual(kinds(r.added), ['do', 'call', 'int', 'do', 'call', 'int']);
});
test('a deleted line only removes its own nodes', () => { const r = edit('    hits += amount\n', ''); assert.deepEqual(kinds(r.lost), ['assign', 'ref', 'ref']); assert.deepEqual(r.added, []); });
test('changing a value keeps its node, also from 3 to 3.5', () => {
  const r = edit('hits > 3', 'hits > 3.5');
  assert.deepEqual([r.lost, r.added], [[], []]);
  assert.equal(find(r.doc, (n) => n.kind === 'float' && n.value === '3.5'), find(before, (n) => n.kind === 'int' && n.value === '3'));
});
test('renaming a function keeps its node and its lines', () => { const r = edit('fn hurt(amount', 'fn damage(amount'); assert.deepEqual([r.lost, r.added], [[], []]); });
test('swapping functions keeps both', () => {
  const [fn, on] = [BASE.slice(BASE.indexOf('fn hurt'), BASE.indexOf('on tick')), BASE.slice(BASE.indexOf('on tick'))];
  const doc = parse(BASE.slice(0, BASE.indexOf('fn hurt')) + on + '\n' + fn.trimEnd() + '\n', { previous: before }).doc;
  assert.deepEqual(all(doc).map((n) => n.id).sort(), all(before).map((n) => n.id).sort());
});
test('wrapping lines in an if keeps the lines', () => {
  const r = edit('    move(UP * speed * dt)\n', '    if dt > 0\n        move(UP * speed * dt)\n');
  assert.deepEqual(r.lost, []);
  assert.equal(find(r.doc, (n) => n.kind === 'call' && n.name === 'move'), find(before, (n) => n.kind === 'call' && n.name === 'move'));
});
test('x that becomes x + 1 keeps x', () => { const r = edit('log("hits {hits}")', 'log("hits {hits + 1}")'); assert.deepEqual(r.lost, []); assert.deepEqual(kinds(r.added), ['binary', 'int']); });
test('positions follow their node, and go when it goes', () => {
  const move = find(before, (n) => n.kind === 'call' && n.name === 'move'), hurt = find(before, (n) => n.kind === 'fn');
  const placed = { ...before, layout: { ...before.layout, nodes: { [move]: { x: 5, y: 6 }, [hurt]: { x: 1, y: 2, note: 'hi' } } } };
  const doc = parse(BASE.replace('    move(UP * speed * dt)\n', ''), { previous: placed }).doc;
  assert.deepEqual(doc.layout.nodes, { [hurt]: { x: 1, y: 2, note: 'hi' } });
});
test('IDs do not depend on position or content', () => {
  const a = all(parse(BASE).doc).map((n) => n.id), b = all(parse(BASE).doc).map((n) => n.id);
  assert.equal(a.filter((id) => b.includes(id)).length, 0);
});
test('an unrelated sidecar does no harm', () => {
  const other = parse(sample('chase/chaser.recp')).doc, doc = parse(BASE, { previous: other }).doc;
  assert.equal(print(doc), BASE);
  assert.equal(new Set(all(doc).map((n) => n.id)).size, all(doc).length);
});
