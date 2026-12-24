// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Whatever the text is: no crash, a diagnostic when something is wrong, and never a silent loss.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, en, meaning, parse, print, renderDiagnostic, sample, samplePaths, seededRandom } from '../../../tests/support/core.ts';
import { RandomIr } from '../../../tests/support/random-ir.ts';

const RUNS = Number(process.env['RECIPE_FUZZ_RUNS'] ?? 3000);
const PIECES = [
  'script', 'A', 'x', 'var', 'prop', 'const', 'fn', 'on', 'tick', 'if', 'elif', 'else', 'for', 'in', 'to', 'step', 'match', 'case', 'while', 'repeat', 'stop', 'return', 'emit', 'enum', 'event',
  'and', 'or', 'not', 'none', 'self', 'true', 'list', 'dictionary', 'of', 'float', '(', ')', '[', ']', ',', '.', ':', '?', '->', '=', '==', '+=', '+', '-', '*', '/', '%', '<', '1', '0.5', '"a"', '"{x}"', '"{', '}"', '"', "'", '\\',
  '\n', '\n    ', '\n        ', '\n\t', '\r\n', ' ', '# c', '\n# c\n', '20%', '5 %', 'array', 'at', 'by', 'range(', 'times', '[1, 2]', 'move_to(', 'break', 'recp', 'null', 'table(', 'x = 1\n', 'x: int = 1', 'from', 'case', ':\n', 'leave', '&&', '++', '{', '}', ';', '$', '\u0000', '日本', '\ud800', '__proto__', 'constructor',
];

/** Checks a text, however broken, and says what must hold for it. */
function survives(source: string): void {
  let r;
  try { r = check(source); } catch (e) { throw new Error(`crashed on ${JSON.stringify(source.slice(0, 400))}`, { cause: e }); }
  for (const d of r.diagnostics) {
    renderDiagnostic(d, { source });
    assert.ok(d.span && d.span.start >= 0 && d.span.end >= d.span.start && d.span.end <= source.length, `${d.id} points into the text: ${JSON.stringify(source)}`);
  }
  if (!r.complete) { assert.ok(r.diagnostics.length > 0); return; }
  const again = parse(print(r.doc));
  assert.deepEqual(again.diagnostics, [], `the formatted text reads back: ${JSON.stringify(source)}`);
  assert.deepEqual(meaning(again.doc), meaning(r.doc), `formatting keeps the meaning: ${JSON.stringify(source)}`);
}

test('random pieces of Recipe', () => {
  const random = seededRandom(11);
  for (let i = 0; i < RUNS; i++) {
    const n = 1 + Math.floor(random() * 60);
    survives((random() < 0.7 ? 'script A\n' : '') + Array.from({ length: n }, () => PIECES[Math.floor(random() * PIECES.length)] + (random() < 0.6 ? ' ' : '')).join(''));
  }
});

test('random characters', () => {
  const random = seededRandom(12);
  for (let i = 0; i < RUNS; i++) survives(Array.from({ length: Math.floor(random() * 80) }, () => String.fromCharCode(random() < 0.9 ? Math.floor(random() * 128) : Math.floor(random() * 65536))).join(''));
});

test('damaged samples', () => {
  const random = seededRandom(13), sources = samplePaths.map(sample);
  for (let i = 0; i < RUNS / 5; i++) {
    let s = sources[i % sources.length]!;
    for (let k = 0; k <= random() * 4; k++) {
      const at = Math.floor(random() * s.length), len = Math.floor(random() * 12), piece = PIECES[Math.floor(random() * PIECES.length)]!;
      s = random() < 0.4 ? s.slice(0, at) + s.slice(at + len) : random() < 0.6 ? s.slice(0, at) + piece + s.slice(at) : s.slice(0, at) + s.slice(at, at + len).repeat(2) + s.slice(at);
    }
    survives(s);
  }
});

test('random valid trees can be checked, whatever nonsense they say', () => {
  for (let seed = 1; seed <= RUNS / 5; seed++) survives(print(new RandomIr(seededRandom(seed)).document(80)));
});

test('extreme nesting is a message, not a crash', () => {
  const deep = 20_000;
  for (const s of ['('.repeat(deep), `${'('.repeat(deep)}1${')'.repeat(deep)}`, '- '.repeat(deep) + '1', 'not '.repeat(deep) + 'true', 'list('.repeat(deep), Array(deep).fill('1').join(' + '), 'x' + '.y'.repeat(deep), 'x' + '[1]'.repeat(deep), '"{'.repeat(500) + 'x' + '}"'.repeat(500)]) {
    const r = check(`script A\nvar x = ${s}\n`);
    assert.ok(r.diagnostics.some((d) => d.id === 'R1023' || d.id === 'R1007'), `${s.slice(0, 20)}… gave ${r.diagnostics[0]?.id}`);
  }
  const blocks = Array.from({ length: 1000 }, (_, i) => `${' '.repeat(i + 1)}if true`).join('\n');
  assert.ok(check(`script A\non start\n${blocks}\n`).diagnostics.some((d) => d.id === 'R1023'), en.R1023.text);
  assert.ok(check(`script A\nvar x: ${'list of '.repeat(5000)}float\n`).diagnostics.some((d) => d.id === 'R1023'));
});

test('nesting up to the limit works all the way', () => {
  const e = `${'-('.repeat(98)}1${')'.repeat(98)}`, chain = Array(199).fill('1').join(' + '), texts = `${'"a {'.repeat(150)}1${'}"'.repeat(150)}`;
  const blocks = Array.from({ length: 150 }, (_, i) => `${'    '.repeat(i + 1)}if true`).join('\n');
  survives(`script A\non start\n    log(${e})\n    log(${chain})\n    log(${texts})\n${blocks}\n${'    '.repeat(151)}log(${chain})\n`);
  assert.equal(parse(`script A\nvar x = ${chain}\n`).complete, true);
});

test('a big script stays fast', () => {
  const body = Array.from({ length: 4000 }, (_, i) => `fn f${i}(a: float) -> float\n    var b = a * ${i} + 1\n    return b`).join('\n\n');
  const t = performance.now(), r = check(`script Big\n\n${body}\n`);
  assert.deepEqual(r.diagnostics, []);
  const edited = parse(print(r.doc).replace('a * 7 ', 'a * 8 '), { previous: r.doc });
  assert.equal(edited.complete, true);
  assert.ok(performance.now() - t < 8000, `12,000 lines took ${Math.round(performance.now() - t)} ms`);
});
