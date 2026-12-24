// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDER_VERSION, check, decode, parse, randomIds, RecipeBuildError, script, seededRandom, x } from '../../../tests/support/core.ts';

const cape = () => script('CapeSway')
  .header('Made by Diffuser. Edit it as you like.')
  .prop('stiffness', 8.5, { range: [0, 50] })
  .prop('wind', x.vec3(0.5, 0, 0), { type: 'vec3' })
  .const('POINTS', x.list([x.vec2(1, 2), x.vec2(3, 4)], { rows: true }))
  .comment('How far the cape is from hanging straight.')
  .var('sway', x.vec3(0, 0, 0))
  .event('settled', { amount: 'float' })
  .fn('push', { by: 'vec3', scale: { value: 1.5 } }, (b) => b.set('sway', 'by * scale', '+='))
  .on('tick', (b) => b
    .comment('Follow the wind.')
    .set('sway', 'smooth_to(sway, wind, stiffness, dt)')
    .if('sway.length < 0.01', (t) => t.emit('settled', 'sway.length'), (e) => e.do('push', 'wind * dt'))
    .gap()
    .each(['i', 'p'], 'POINTS', (l) => l.do('log', x.text('literal {text} "quoted"')).do('log', '"{i}: {p}"')), { args: ['dt'] });

test('writes a script the way a person would', () => {
  const r = cape().build();
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.recp, `# Made by Diffuser. Edit it as you like.
script CapeSway

prop stiffness = 8.5 in 0 to 50
prop wind: vec3 = vec3(0.5, 0, 0)
const POINTS = list(
    vec2(1, 2),
    vec2(3, 4),
)
# How far the cape is from hanging straight.
var sway = vec3(0, 0, 0)
event settled(amount: float)

func push(by: vec3, scale = 1.5)
    sway += by * scale

on tick(dt)
    # Follow the wind.
    sway = smooth_to(sway, wind, stiffness, dt)
    if sway.length < 0.01
        emit settled(sway.length)
    else
        push(wind * dt)

    for p at i in POINTS
        log("literal \\{text\\} \\"quoted\\"")
        log("{i}: {p}")
`);
});
test('the text and the sidecar are the same document', () => {
  const r = cape().build();
  assert.deepEqual(decode(r.ir).doc, r.doc);
  assert.deepEqual(parse(r.recp, { previous: r.doc }).doc, r.doc);
  assert.deepEqual(check(r.recp).diagnostics, []);
});
test('exporting again keeps IDs and positions', () => {
  const first = cape().build(), id = first.doc.script.body[0]!.id;
  first.doc.layout.nodes[id] = { x: 1, y: 2 };
  const second = cape().var('extra', 1).fn('use_it', {}, (b) => b.do('log', 'extra')).build({ previous: first.doc });
  assert.equal(second.doc.script.body[0]!.id, id);
  assert.deepEqual(second.doc.layout.nodes, { [id]: { x: 1, y: 2 } });
});
test('repeatable with a fixed ID source; building twice does not change the builder', () => {
  const b = cape(), ids = (): (() => string) => randomIds(seededRandom(5));
  assert.equal(b.build({ ids: ids() }).ir, b.build({ ids: ids() }).ir);
});
test('every kind of line', () => {
  const r = script('All').enum('S', 'One', 'Two').var('s', 'S.One').on('press', (b) => b
    .match('s', [[['S.One'], (c) => c.set('s', 'S.Two')]], (e) => e.set('s', 'S.One'))
    .ifs([['s == S.One', (c) => c.return()], ['s == S.Two', (c) => c.do(x.method('list(1)', 'has', 1))]])
    .range('i', 10, 1, (c) => c.do('log', 'i').skip(), -1)
    .repeat(2, (c) => c.stop())
    .while(false, (c) => c.var('n', null, 'actor?').do('log', x.op('n', '==', null)))
    .comment('done'), { filter: 'jump' }).build();
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.recp, /on press "jump"\n {4}match s\n {8}S\.One\n[\s\S]+for i in 10 to 1 step -1\n[\s\S]+var n: actor\? = none\n {8}log\(n = none\)\n {4}# done\n$/);
});
test('numbers keep their value and never use e-notation', () => {
  for (const v of [0.1, -2.5, 1e-7, 1.5e-9, 1e21, 123456789.125, 5e-324, 1.7976931348623157e308]) {
    const e = x.float(v), s = e.kind === 'unary' ? `-${(e.value as { value: string }).value}` : (e as { value: string }).value;
    assert.match(s, /^-?\d+\.\d+$/);
    assert.equal(Number(s), v);
  }
  assert.throws(() => x.float(NaN), RecipeBuildError);
  assert.throws(() => x.float(Infinity), RecipeBuildError);
  assert.throws(() => x.int(1.5), RecipeBuildError);
});
test('comments cannot turn into code', () => {
  const r = script('A').comment('one\nvar evil = 1\r\nthree\u2028four').var('a', 1).on('start', (b) => b.comment('x\nlog(2)').do('log', 'a')).build();
  assert.deepEqual(r.doc.script.body.map((d) => d.kind), ['var', 'on']);
  assert.doesNotMatch(r.recp, /^\s*(var evil|log\(2\))/m);
});
test('input that has no spelling is refused at once', () => {
  for (const f of [() => script('two words'), () => script('A').var('if', 1), () => script('A').var('a', '1 +'), () => script('A').var('a', '1\nvar b = 2'), () => script('A').var('a', 1, 'list'), () => script('A').var('a', 1, 'float = 2'), () => script('A').enum('E'), () => x.ref('a.b')]) assert.throws(f, RecipeBuildError);
});
test('mistakes in types come back with the result', () => assert.deepEqual(script('A').var('a', x.text('x'), 'float').on('start', (b) => b.do('log', 'a')).build().diagnostics.map((d) => d.id), ['R3001']));
test('the API version is semantic', () => assert.match(BUILDER_VERSION, /^\d+\.\d+\.\d+$/));
