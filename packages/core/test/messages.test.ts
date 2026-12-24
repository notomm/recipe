// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// One wrong script for every message. « » marks the exact place the message has to point at.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { applyFixes, check, en, messageOf, phrases, readRepo, type MessageId, type MessageTable, outline } from '../../../tests/support/core.ts';

const fn = (body: string, head = ''): string => `script A\n${head}\non tick(dt)\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
/** Another script of the same project. */
const scripts = new Map([['Coin', outline(check('script Coin\nenum Kind = Gold, Tin\nevent scored(points: int)\nevent changed(kind: Kind)\n').doc.script)]]);
const CASES: Partial<Record<MessageId, string[]>> = {
  R1001: ['script A\nvar x = 1 «$»\n', fn('log(«€»1)'), fn('log(1) «🍳»')],
  R1002: [fn('log(«"hi)»')],
  R1003: [fn('log(«.5»)'), fn('log(«5.»)'), fn('log(«1__0»)')],
  R1004: [fn('log("a«\\»q")')],
  R1005: [fn('log(1)\n    «log»(2)')],
  R1006: ['script A\non start\n        log(1)\n    «log»(2)\n'],
  R1007: [fn('log«(»1'), fn('var a = list«(»1, 2\nlog(a)'), fn('log("a «{»b")')],
  R1008: ['script A\nvar x: float =«»\n', fn('for i «of» list(1)\n    log(i)'), 'script A\nfn go«»\n    log(1)\n'],
  R1009: [fn('log(1) «log»(2)'), fn('stop «1»')],
  R1010: ['script A\nvar x = max(1, «# no»\n    2)\n', 'script A\nfn go(a: float, «# no»\n    b: float)\n    log(a + b)\n'],
  R1011: [fn('log(1)«:»'), fn('log(1)«;»'), fn('log(1)«)»')],
  R1012: [fn('if dt > 1 «&&» dt < 2\n    log(1)'), 'script A\n«let» x = 1\n', fn('if dt > 1\n    log(1)\n«else if» dt > 0\n    log(2)'), fn('var i = 0\ni«++»\nlog(i)'), fn("log(«'hi'»)"), 'script A\nvar x: «num» = 1\n'],
  R1014: [fn('var a = 1\n«a == 2»')],
  R1015: [fn('«dt + 1»'), fn('«dt»')],
  R1016: ['«var» x = 1\n', '«»'],
  R1017: ['script A\n«script» B\n'],
  R1018: ['script A\nvar «repeat» = 1\n', fn('var «to» = 1')],
  R1019: ['script A\n«log»(1)\n', 'script A\n«if» true\n    log(1)\n'],
  R1020: [fn('«prop» x = 1'), fn('«fn» x()\n    log(1)')],
  R1021: [fn('if 1 < dt «<» 3\n    log(1)')],
  R1022: [fn('«else»\n    log(1)'), fn('«case» 1\n    log(1)')],
  R1024: [fn('«time()» = 1'), fn('«dt + 1» = 2')],
  R1026: [fn('log("a «{}» b")')],
  R1028: [fn('var a = true\na = dt «=» 1\nlog(a)'), 'script A\nvar won = 1 «=» 2 and true\non start\n    log(won)\n'],
  R1027: [fn('match 1\n    «var» a = 1')],

  R2001: [fn('log(«zzz»)'), fn('«qqq»()'), 'script A\nvar x: «Colour»\n'],
  R2002: ['script A\nvar speed = 1\non start\n    log(«sped»)\n', fn('«lgo»(1)'), 'script A\nvar health = 1\non start\n    «heatlh» += 2\n    log(health)\n', 'script A\nevent died()\non start\n    emit «dide»()\n'],
  R2003: ['script A\nvar a = 1\nfn «a»()\n    log(1)\n', 'script A\nvar a = 1\non start\n    var «a» = 2\n    log(a)\n', 'script A\nevent hit(a: float, «a: float»)\n'],
  R2004: ['script A\nvar «float» = 1\n', 'script A\nfn «dist»()\n    log(1)\n'],
  R2005: [fn('«score» += 1')],
  R2006: ['script A\nfn go()\n    log(1)\non start\n    log(«go»)\n', fn('log(«time»)')],
  R2007: [fn('var a = 1\n«a»()')],
  R2008: ['script A\non «tik»(dt)\n    log(1)\n'],
  R2009: ['script A\non start\n    log(1)\non «start»\n    log(2)\n'],
  R2010: ['script A\non «press»\n    log(1)\n'],
  R2011: ['script A\non «start» "x"\n    log(1)\n'],
  R2016: ['script A\non «Cion.scored»(n)\n    log(n)\n'],
  R2017: ['script A\non «Coin.found»\n    log(1)\n', 'script A\nevent hit()\non «A.miss»\n    emit hit()\n'],
  R2018: ['script A\non «Coin.changed»(kind)\n    log(1)\n'],
  R2012: ['script A\n«on Coin.scored(a, b, c)»\n    log(1)\n', 'script A\n«on start(a)»\n    log(1)\n'],
  R2013: ['script A\nvar a = «b»\nvar b = 1\non start\n    log(a)\n', 'script A\nconst A = «B»\nconst B = 1\n'],
  R2014: ['script A\nenum State = Idle\non start\n    log(«State»)\n'],

  R2015: ['script A\non start\n    score = 1\n    log(score)\non tick(dt)\n    log(«score»)\n'],
  R3001: ['script A\nvar a: float = «"x"»\n', fn('log(sqrt(«"x"»))'), fn('repeat «0.5»\n    log(1)'), 'script A\nprop a: int = «1.5»\n'],
  R3002: [fn('log(«"a" * 2»)'), fn('log(«vec2(1, 2) + vec3(1, 2, 3)»)'), fn('log(«1 == "a"»)'), fn('log(«list(1) == list(1)»)')],
  R3004: ['script A\nvar «a»\n', 'script A\nfn go(«a»)\n    log(1)\n', fn('var «a» = none\nlog(a)')],
  R3005: ['script A\n«var a = list()»\non start\n    log(a)\n'],
  R3006: [fn('log(list(1, «"a"»))')],
  R3007: [fn('log(«max»(1))'), 'script A\nfn go(a: float, b = 1)\n    log(a + b)\non start\n    «go»()\n'],
  R3008: [fn('log(self.«zzzzz»)'), fn('log(dt.«x»)'), fn('log(«dt[1]»)')],
  R3009: [fn('log(self.«poss»)'), fn('var a = list(1)\na.«ad»(1)')],
  R3010: [fn('log(«find("x")».name)'), fn('var a = find("x")\nif a != none and dt > 1\n    log(a.name)\nlog(«a».name)')],
  R3011: ['script A\nconst A = 1\non start\n    «A» = 2\n'],
  R3012: [fn('«dt» = 2'), 'script A\nfn go(a: list of float)\n    «a».add(1)\n'],
  R3013: [fn('var a = list(1, 2)\nlog(a(«0»))'), fn('var a = list(1, 2)\na.remove_at(«-1»)')],
  R3036: [fn('var a = list(1, 2)\nlog(«a[0]»)'), fn('var a = list(1, 2)\n«a[dt]» = 1').replaceAll('dt]', '1]')],
  R3037: [fn('var a = [1, 2]\nlog(«a(1)»)')],
  R3038: [fn('var a = [1, 2]\nlog(a[«-1»])')],
  R3014: ['script A\nfn go(a: float)\n    if a > 1\n        return 1\n    «return "x"»\n'],
  R3015: ['script A\nfn «go»(a: float) -> float\n    if a > 1\n        return 1\n'],
  R3016: [fn('«stop»')],
  R3017: [fn('for i in 1 to 2 step «0»\n    log(i)')],
  R3018: ['script A\nprop «a»: actor\n'],
  R3019: ['script A\nprop a = «rand(1, 2)»\n', 'script A\nvar b = 1\nprop a = «b»\non start\n    log(b)\n', 'script A\nprop a = 1.0 in 0 to «PI»\n'],
  R3020: ['script A\nvar a: «dictionary of float to float»\non start\n    log(a)\n', fn('log(«dictionary(0.5: 1)»)')],
  R3021: [fn('for a in «dt»\n    log(a)')],
  R3022: [fn('for «a», b, c in list(1)\n    log(a + b + c)')],
  R3023: [fn('for «a» in dictionary("a": 1)\n    log(a)')],
  R3024: [fn('return «1»')],
  R3025: [fn('match 1\n    case «time() > 1»\n        log(1)\n    else\n        log(2)').replace('match 1', 'match true')],
  R3026: [fn('match 1\n    case 1, «1»\n        log(1)\n    else\n        log(2)')],
  R3027: [fn('match «dt»\n    case 1\n        log(1)\n    else\n        log(2)')],
  R3028: [fn('log(«3000000000»)')],
  R3029: ['script A\nprop «a» = "x" in 1 to 2\n'],
  R3030: ['script A\n«prop a = 5 in 9 to 1»\n'],
  R3031: [fn('log(«move(UP)»)'), fn('var a = «log(1)»\nlog(a)')],
  R3032: ['script A\nfn go(a = 1, «b: float»)\n    log(a + b)\n'],
  R3033: [fn('if «dt»\n    log(1)'), fn('while not «"a"»\n    log(1)')],
  R3034: [fn('for i in 1 to 3\n    «i» = 2')],
  R3035: [fn('self.«name» = "x"'), fn('list(1).count = 2').replace('list(1).count', 'list(1).«count»')],

  R4001: [fn('var «a» = 1'), 'script A\nvar «a» = 1\n'],
  R4002: ['script A\nfn go()\n    return\n    «log(1)»\n'],
  R4003: ['script A\n«on start»\n'],
  R4004: ['script A\nenum S = One, Two\nvar s = S.One\non start\n    «match s»\n        case S.One\n            log(1)\n'],
  R4005: ['script A\nprop a = «9» in 0 to 5\n'],
  R4006: [fn('«while true»\n    log(1)')],
  R4008: [fn('var a = list(1, 2)\nvar b = [1, 2]\nfor item at i in a\n    log(item + b[«i»])')],
  R4009: ['script A\nvar health = 1\non start\n    «heatlh» = 2\n    log(health)\n    log(heatlh)\n'],
  R4010: ['script A\nvar apple = 1\nvar «Apple» = 2\non start\n    log(apple + Apple)\n', fn('var apple = 1\nvar «APPLE» = 2\nlog(apple + APPLE)'), 'script A\nvar apple = 1\non start\n    «Apple» = 2\n    log(apple + Apple)\n', 'script A\nfn go(speed: int, «Speed»: int)\n    log(speed + Speed)\n', 'script A\n«enum S = One, ONE»\nvar s = S.One\non start\n    log(s == S.ONE)\n'],
  R4011: [fn('log(dictionary("apple": 1, «"Apple"»: 2))')],
  R4007: [fn('log(1 else «2»)')],
};

for (const [id, sources] of Object.entries(CASES) as [MessageId, string[]][]) test(`${id} ${en[id].text}`, () => {
  for (const marked of sources) {
    const start = marked.indexOf('«'), end = marked.indexOf('»') - 1, source = marked.replace(/[«»]/g, '');
    const { diagnostics } = check(source, { scripts });
    const shown = diagnostics.map((d) => `${d.id} "${source.slice(d.span!.start, d.span!.end)}"`).join(', ');
    const hit = diagnostics.find((d) => d.id === id);
    assert.ok(hit, `${JSON.stringify(marked)} gave: ${shown}`);
    if (end > start) assert.equal(source.slice(hit.span!.start, hit.span!.end), source.slice(start, end), `${JSON.stringify(marked)} gave: ${shown}`);
    assert.equal(hit.span!.start, start, `${JSON.stringify(marked)} gave: ${shown}`);
    // One mistake, one message (advice may come with it).
    assert.deepEqual(diagnostics.filter((d) => d.severity === 'error' && d.id !== id).map((d) => d.id), [], JSON.stringify(marked));
    if (!id.startsWith('R1')) assert.ok(hit.node, 'names the node');
    const { text, help } = messageOf(hit);
    assert.doesNotMatch((text + (help ?? '')).replace('{score}', ''), /@|undefined|\{[a-z]+\}/, 'every hole is filled');
  }
});

test('every message about text has an example here', () => {
  const missing = (Object.keys(en) as MessageId[]).filter((id) => /^R[1-4]/.test(id) && !CASES[id]);
  assert.deepEqual(missing, ['R1023'], 'R1023 (too deep) is tested in fuzz.test.ts');
});

test('fixes lead to a script without that mistake', () => {
  for (const id of ['R1003', 'R1004', 'R1011', 'R1012', 'R1028', 'R2002', 'R3009', 'R3036', 'R3037'] as const) for (const marked of CASES[id]!) {
    const source = marked.replace(/[«»]/g, ''), { diagnostics } = check(source);
    const mine = diagnostics.filter((d) => d.id === id);
    assert.ok(mine[0]!.fix, `${id} has a fix for ${JSON.stringify(source)}`);
    const fixed = applyFixes(source, mine);
    assert.deepEqual(check(fixed).diagnostics.filter((d) => d.severity === 'error').map((d) => d.id), [], fixed);
  }
});

test('messages can be translated, phrases inside them too', () => {
  const it: MessageTable = { R1008: { text: 'Mi aspettavo {expected}, ma ho trovato {found}.' }, phrases: { 'a value': 'un valore', 'the end of the line': 'la fine della riga' } };
  const [d] = check('script A\nvar x =\n').diagnostics;
  assert.equal(messageOf(d!, it).text, 'Mi aspettavo un valore, ma ho trovato la fine della riga.');
  assert.equal(messageOf(check('script A\nvar y = $\n').diagnostics[0]!, it).text, 'Recipe does not use the character $.');
});

test('every phrase the compiler uses is in the table', () => {
  const used = new Set<string>();
  for (const f of readdirSync(new URL('../src/', import.meta.url)).filter((x) => x.endsWith('.ts'))) {
    for (const m of readRepo(`packages/core/src/${f}`).matchAll(/'@([^'$]+)'/g)) used.add(m[1]!);
  }
  for (const w of ['list', 'array', 'dictionary', 'const', 'prop', 'value']) used.add(w); // passed as `@${what}`
  assert.deepEqual([...used].sort(), [...phrases].sort());
});
