// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { irSchema } from '../../../tools/ir-schema.mjs';
import { decode, decodeValue, encode, fromGraph, IR_VERSION, migrations, parse, readRepo, sample, samplePaths, seededRandom, toGraph, type Graph } from '../../../tests/support/core.ts';
import { RandomIr } from '../../../tests/support/random-ir.ts';

const doc = parse('script A\n\nvar a = 1\n\non start\n    log(a)\n    log("x {a}")\n').doc;
const raw = (): Record<string, never> & { script: { id: string; body: Record<string, unknown>[] } } => JSON.parse(encode(doc));
const why = (v: unknown): string => { const r = decodeValue(v); assert.equal(r.doc, null); return r.diagnostics.map((d) => `${d.id} ${Object.values(d.args).join(' ')}`).join('; '); };

test('the schema file matches the node table', () => assert.deepEqual(JSON.parse(readRepo('schema/recipe-ir.v1.schema.json')), JSON.parse(JSON.stringify(irSchema())), 'run: npm run schema'));

const validate = new Ajv2020({ allErrors: false, strict: true, allowUnionTypes: true }).compile(irSchema());
test('samples and random documents fit the schema', () => {
  for (const p of samplePaths) assert.ok(validate(JSON.parse(encode(parse(sample(p)).doc))), JSON.stringify(validate.errors?.[0]));
  for (let s = 1; s <= 400; s++) assert.ok(validate(JSON.parse(encode(new RandomIr(seededRandom(s)).document()))), JSON.stringify(validate.errors?.[0]));
});
test('what the schema refuses, the reader refuses too', () => {
  const break1 = (f: (r: ReturnType<typeof raw>) => void): unknown => { const r = raw(); f(r); return r; };
  for (const v of [
    break1((r) => { delete r.script.body[0]!['name']; }), break1((r) => { r.script.body[0]!['name'] = 'if'; }), break1((r) => { r.script.body[0]!['name'] = 'a b'; }), break1((r) => { r.script.body[0]!['kind'] = 'nope'; }),
    break1((r) => { r.script.body[0]!['kind'] = 'toString'; }), break1((r) => { r.script.body[0]!['lead'] = ['not a comment']; }), break1((r) => { r.script.body[0]!['trail'] = '# a\nvar evil = 1'; }), break1((r) => { r.script.id = '__proto__'; }),
    break1((r) => { (r.script.body[0]!['value'] as { value: string }).value = '1 + 1'; }), break1((r) => { r.script.body = [r.script] as never; }), break1((r) => { r.script.body[0]!['type'] = { t: 'list' }; }),
  ]) { assert.equal(validate(v), false); assert.match(why(v), /^R5005/); }
});

test('damaged files give a message', () => {
  assert.equal(decode('{').diagnostics[0]!.id, 'R5002');
  assert.equal(decode('').diagnostics[0]!.id, 'R5002');
  for (const v of [null, 1, [], {}, { format: 'x' }]) assert.match(why(v), /^R5001/);
  assert.match(why({ ...raw(), version: 'one' }), /^R5002/);
  assert.match(why({ ...raw(), version: IR_VERSION + 1 }), /^R5003 2 1/);
  const twice = raw(); twice.script.body[1]!['id'] = twice.script.body[0]!['id'];
  assert.match(why(twice), /used twice/);
  assert.match(why({ ...raw(), script: { ...raw().script, id: 7 } }), /no valid id/);
});
test('shapes without a spelling are refused', () => {
  const interp = raw(); ((interp.script.body[1]!['body'] as { call: { args: { parts: unknown[] }[] } }[])[1]!.call.args[0]!.parts).push({ id: 'q1', kind: 'text', value: 'a' }, { id: 'q2', kind: 'text', value: 'b' });
  assert.match(why(interp), /joined/);
  const call = raw(); (call.script.body[1]!['body'] as { call: unknown }[])[0]!.call = { id: 'q', kind: 'int', value: '1' };
  assert.match(why(call), /needs a call/);
});
test('a file nested without end is refused, not a crash', () => {
  let e: unknown = { id: 'z', kind: 'int', value: '1' };
  for (let i = 0; i < 5000; i++) e = { id: `d${i}`, kind: 'unary', op: '-', value: e };
  const r = raw(); r.script.body[0]!['value'] = e;
  assert.match(why(r), /too deep/);
});
test('unknown fields do not come through', () => { const r = raw(); r.script.body[0]!['extra'] = 1; assert.deepEqual(decodeValue(r).doc, doc); });
test('every old version has a migration', () => { for (let v = 1; v < IR_VERSION; v++) assert.equal(typeof migrations[v], 'function', `version ${v}`); });

test('graph: shape', () => {
  const g = toGraph(doc);
  const on = g.nodes.find((n) => n.kind === 'on')!, flow = g.wires.filter((x) => x.type === 'flow');
  assert.deepEqual(flow.map((x) => x.slot), ['body', 'next']);
  assert.equal(flow[0]!.from, on.id);
  assert.equal(flow[1]!.from, flow[0]!.to);
});
test('graph: rewiring changes the script', () => {
  const g = toGraph(doc), value = g.nodes.find((n) => n.kind === 'int')!;
  value.data['value'] = '42';
  const r = fromGraph(g);
  assert.equal((r.doc!.script.body[0] as { value: { value: string } }).value.value, '42');
});
test('graph: damage gives a message', () => {
  const bad = (f: (g: Graph) => void): string => { const g = toGraph(doc); f(g); const r = fromGraph(g); assert.equal(r.doc, null); return `${r.diagnostics[0]!.id} ${String(r.diagnostics[0]!.args['why'])}`; };
  assert.match(bad((g) => { g.wires.pop(); }), /not connected/);
  assert.match(bad((g) => { g.wires[0]!.to = 'nowhere'; }), /does not exist/);
  assert.match(bad((g) => { g.wires.push({ ...g.wires[0]! }); }), /same node/);
  assert.match(bad((g) => { g.nodes.push({ ...g.nodes[0]! }); }), /two nodes/);
  assert.match(bad((g) => { g.root = 'x'; }), /starting node/);
  assert.match(bad((g) => { const f = g.wires.filter((x) => x.type === 'flow'); f[0]!.from = f[1]!.to; f[0]!.slot = 'next'; }), /not connected/, 'a loop of lines');
  assert.match(bad((g) => { (g as { version: number }).version = 9; }), /R5004/);
});
