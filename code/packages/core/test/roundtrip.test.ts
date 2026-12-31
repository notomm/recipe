// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, encode, format, fromGraph, parse, print, randomIds, samplePaths, sample, seededRandom, toGraph, meaning, renderDiagnostic, type IrDocument } from '../../../tests/support/core.ts';
import { RandomIr } from '../../../tests/support/random-ir.ts';

const RUNS = Number(process.env['RECIPE_FUZZ_RUNS'] ?? 2000);

/** Every way a document can travel. Each one has to bring back exactly the same document. */
function assertLossless(doc: IrDocument, about: string): void {
  const text = print(doc);
  const again = parse(text, { previous: doc, ids: randomIds(seededRandom(9)) });
  assert.deepEqual(again.diagnostics.map((d) => renderDiagnostic(d, { source: text })), [], `${about}: clean parse of\n${text}`);
  assert.deepEqual(again.doc, doc, `${about}: IR -> text -> IR\n${text}`);
  assert.deepEqual(meaning(parse(text).doc), meaning(doc), `${about}: the same without the sidecar`);
  assert.equal(print(again.doc), text, `${about}: the formatter is stable`);
  assert.deepEqual(decode(encode(doc)).doc, doc, `${about}: IR -> JSON -> IR`);
  const back = fromGraph(JSON.parse(JSON.stringify(toGraph(doc))));
  assert.deepEqual(back.diagnostics, [], `${about}: clean graph`);
  assert.deepEqual(back.doc, doc, `${about}: IR -> graph -> IR`);
}

for (const path of samplePaths) test(`${path}: nothing is lost between text, IR and graph`, () => {
  const source = sample(path), { doc, diagnostics } = parse(source);
  assert.deepEqual(diagnostics, []);
  assert.equal(print(doc), source, 'the samples are in the standard layout');
  assertLossless(doc, path);
});

test(`${RUNS} random trees survive text, JSON and graph`, () => {
  for (let seed = 1; seed <= RUNS; seed++) assertLossless(new RandomIr(seededRandom(seed)).document(20 + (seed % 100)), `seed ${seed}`);
});

test('comments and blank lines stay where they belong', () => {
  const source = `# top

# about the script
script Demo  # name

# one
const A = 1  # first

var b = list(
    # inside
    1,

    2,  # two
    # last inside
)

# about go
fn go(x: float)  # header
    # before if
    if x > 1  # why
        log(1)

        # end of if
    # before elif

    elif x > 0  # also
        log(2)
    # before else
    else  # rest
        # only a comment

    # end of go

# end of file
`;
  assert.equal(format(source).text, source);
  assertLossless(parse(source).doc, 'comments');
});

test('formatting tidies layout and changes nothing else', () => {
  const messy = '\ufeffscript   Demo\r\n\r\n\r\n\r\nvar a=1\r\nfn f( x:float , y = 2 )->float\r\n\treturn (x+y)*2-(a)   # sum  \r\n\r\n\r\n\r\non start\r\n  log( f(1) )\r\n\r\n';
  assert.equal(format(messy).text, 'script Demo\n\nvar a = 1\nfn f(x: float, y = 2) -> float\n    return (x + y) * 2 - (a)  # sum\n\non start\n    log(f(1))\n');
});

test('text that cannot be read is never rewritten', () => {
  const broken = 'script A\nvar x = = 2\nvar   y = 1\n';
  assert.equal(format(broken).text, broken);
});
