// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, format, print, CONSTANTS, FUNCTIONS, METHODS, MEMBERS, typeText } from '../../../tests/support/core.ts';

const errors = (source: string): string[] => check(source).diagnostics.filter((d) => d.severity === 'error').map((d) => d.id);
function typeOf(source: string, name: string): string {
  const r = check(source);
  assert.deepEqual(errors(source), [], source);
  const s = r.analysis.symbols.get(name);
  if (s?.kind === 'fn') { const f = r.analysis.fns.get(name)!; return `(${f.params.map(typeText).join(', ')}) -> ${typeText(f.returns)}`; }
  if (s) return typeText(s.type);
  for (const u of r.analysis.uses.values()) if (u.name === name) return typeText(u.type);
  return 'not found';
}
const tick = (body: string): string => `script A\nvar t = none\n\non start\n    t = find("x")\n\nfn touch()\n    t = none\n\nfn look()\n    log(1)\n\non tick(dt)\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;

test('types come from values', () => {
  const s = 'script A\nvar a = 1\nvar b = 1.5\nvar c = vec3(1, 2, 3).length\nvar d = dictionary("a": list(1, 2))\nvar e = d["a"]\nvar f = list(1, 2.5)\nvar g = 7 / 2\nvar h = list(vec2(0, 0)).first\nconst K = 1\nvar i = K * 2\nvar j = find_all("x").first\non start\n    log(list(a) == none)\n'.replace('    log(list(a) == none)', '    log("{a}{b}{c}{e}{f}{g}{h}{i}{j}")');
  for (const [n, t] of Object.entries({ a: 'int', b: 'float', c: 'float', d: 'dictionary of text to list of int', e: '(list of int)?', f: 'list of float', g: 'float', h: 'vec2', i: 'int', j: 'actor?' })) assert.equal(typeOf(s, n), t, n);
});
test('a whole number that later gets a fraction is a float', () => {
  assert.equal(typeOf('script A\nvar timer = 0\non tick(dt)\n    timer += dt\n    log(timer)\n', 'timer'), 'float');
  assert.equal(typeOf('script A\nvar n = 0\non start\n    n += 1\n    log(n)\n', 'n'), 'int');
  assert.equal(typeOf('script A\non tick(dt)\n    var n = 0\n    n /= 2\n    log(n)\n', 'n'), 'float');
  assert.deepEqual(errors('script A\nvar n: int = 0\non tick(dt)\n    n += dt\n    log(n)\n'), ['R3001'], 'a written type wins');
});
test('functions learn their types from their calls and returns, in any order', () => {
  const s = 'script A\non start\n    log(twice(1))\n    log(twice(2.5))\n    log(late(self))\n\nfn twice(x)\n    return x * 2\n\nfn late(who)\n    return deeper(who)\n\nfn deeper(who)\n    return who.pos\n';
  assert.equal(typeOf(s, 'twice'), '(float) -> float');
  assert.equal(typeOf(s, 'late'), '(actor) -> vec3');
  assert.equal(typeOf(s, 'deeper'), '(actor) -> vec3');
  assert.equal(typeOf('script A\nfn fact(n: int)\n    if n <= 1\n        return 1\n    return n * fact(n - 1)\n', 'fact'), '(int) -> int');
  assert.equal(typeOf('script A\nfn maybe(a: float)\n    if a > 1\n        return a\n    return none\n', 'maybe'), '(float) -> float?');
});
test('a list takes the type its place asks for', () => assert.deepEqual(errors('script A\nprop a: list of float = list(1, 2)\nvar b: dictionary of text to list of float = dictionary("x": list())\non start\n    b["y"] = list(1)\n    b["y"] = list()\n'), []));

test('checking for none', () => {
  const fine = [
    'if t != none\n    log(t.name)', 'if t == none\n    return\nlog(t.name)', 'if not (t == none)\n    log(t.name)', 'if t != none and t.name == "x"\n    log(1)', 'if t == none or t.name == "x"\n    log(1)',
    'var a = t else self\nlog(a.name)', 'if t == none\n    t = self\nlog(t.name)', 'while t != none\n    log(t.name)\n    t = none', 'if t == none\n    log(1)\nelif t.name == "x"\n    log(2)',
    'if t != none\n    look()\n    log(t.name)', 'for i in 1 to 3\n    if t == none\n        skip\n    log(t.name)', 'if none != t\n    log(t.name)', 'if t != none\n    repeat 3\n        log(t.name)',
  ];
  for (const s of fine) assert.deepEqual(errors(tick(s)), [], s);
  const wrong = [
    'log(t.name)', 'if t == none\n    log(1)\nlog(t.name)', 'if t != none or dt > 1\n    log(t.name)', 'if t != none\n    touch()\n    log(t.name)', 'if t != none\n    t = find("y")\n    log(t.name)',
    'if t != none\n    repeat 3\n        log(t.name)\n        t = none', 'if t != none\n    repeat 3\n        log(t.name)\n        touch()', 'if t != none\n    log(1)\nelse\n    log(t.name)', 'if dt > 1\n    t = self\nlog(t.name)',
  ];
  for (const s of wrong) assert.deepEqual(errors(tick(s)), ['R3010'], s);
});

test('paths that end', () => {
  const f = (body: string): string => `script A\nenum S = One, Two\nfn go(s: S, b: bool) -> int\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
  for (const s of ['if b\n    return 1\nelse\n    return 2', 'match s\n    case S.One\n        return 1\n    case S.Two\n        return 2', 'while true\n    if b\n        return 1', 'match s\n    case S.One\n        return 1\n    else\n        return 2']) assert.deepEqual(errors(f(s)), [], s);
  for (const s of ['if b\n    return 1', 'while b\n    return 1', 'while true\n    stop', 'match s\n    case S.One\n        return 1', 'for i in 1 to 3\n    return i']) assert.deepEqual(errors(f(s)), ['R3015'], s);
});

test('maps: reading may give none, writing makes the entry, += starts from zero', () => {
  assert.deepEqual(errors('script A\nvar m: dictionary of text to int\non start\n    m["a"] = 1\n    m["b"] += 2\n    log(m["a"] else 0)\n'), []);
  assert.deepEqual(errors('script A\nvar m: dictionary of text to int\non start\n    log(m["a"] + 1)\n'), ['R3010']);
});
test('what can be changed', () => {
  assert.deepEqual(errors('script A\nvar p = vec3(0, 0, 0)\nvar l = list(vec2(0, 0))\nvar g = list(list(1))\non start\n    p.x = 1\n    self.pos.y += 2\n    l(1).x = 3\n    g(1)(1) = 4\n    g(1).add(5)\n    find_all("a").clear()\n'), ['R3035']);
  assert.deepEqual(errors('script A\nconst L = list(1)\non start\n    L.add(2)\n'), ['R3011']);
});
test('lists and arrays are one kind of value', () => {
  assert.deepEqual(errors('script A\nvar l = list(1, 2)\nvar a = array(3)\nvar s: array(int)\nfunc show(items: list of int)\n    log(items(1))\non start\n    l = a\n    a = l\n    s = list(1)\n    show(a)\n    show(l)\n    log(a[0] + l(1) + s[0])\n'), []);
  assert.deepEqual(errors('script A\nvar l = list(list(1))\nvar a = [[1]]\non start\n    a = l\n    log(a[0][0] + l(1)(1))\n'), []);
});
test('second spellings mean the same and stay as written', () => {
  const s = 'script A\n\nvar a: decimal = 1.5\nvar b: whole = 2\nvar c: dictionary(text: list(int))\n\nrecp go(x: float) -> float\n    for i in range(1, 10)\n        if i = 5\n            continue\n        break\n    for i in (1, 10, 2)\n        print(i)\n    for i in 10 to 1 by -3\n        print(i)\n    repeat 3 times\n        print("hi")\n    leave linear_interpolate(x to 1 at 50%)\n\nfn stop_it()\n    log(a + b + go(1))\n    log(c.empty)\n    log("x".upper)\n\non exit\n    stop_it()\n';
  const r = check(s);
  assert.deepEqual(r.diagnostics.map((d) => d.id), []);
  assert.equal(print(r.doc), s);
});
test('var and : are optional, and stay as written', () => {
  const s = 'script A\n\nspeed = 5\nhp: int = 3\nvar foe: actor? = null\n\non tick(dt):\n    bag = list("a")\n    bag = list("b")\n    if bag.is_empty:\n        found = self\n    else:\n        n: float = 1\n        log(n)\n    for x in bag:\n        log(x)\n    match hp:\n        1, 2:\n            log("low")\n        case 3:\n            log("ok")\n        else:\n            log(speed)\n    foe = found\n    if foe != null\n        log(foe.name)\n';
  const r = check(s);
  assert.deepEqual(r.diagnostics.map((d) => d.id), []);
  assert.equal(print(r.doc), s);
});
test('a type is enough to make a variable, and speed can be spelled out', () => {
  const s = 'script A\n\ntarget: actor?\nspeed = 3\n\non tick(dt)\n    near: list of actor\n    target = find("x")\n    if target != none\n        near.add(target)\n        go_to(target at speed 4)\n        go_to(target at speed)\n        go_to(target at speed * 2)\n        go_toward(near.first else self at speed speed)\n    print(smooth_to(from 1 to 2 at speed 3))\n';
  const r = check(s);
  assert.deepEqual(r.diagnostics.map((d) => d.id), []);
  assert.equal(print(r.doc), s);
});
test('a variable without var belongs to its function', () => {
  assert.deepEqual(errors('script A\non tick(dt)\n    if dt > 1\n        a = 1\n    log(a)\n'), []);
  assert.deepEqual(errors('script A\non tick(dt)\n    if dt > 1\n        a = self\n        log(a.name)\n    log(a.name)\n'), ['R3010'], 'an actor may be missing after the block');
  assert.deepEqual(errors('script A\non tick(dt)\n    log(a)\n    a = 1\n'), ['R2015']);
  assert.deepEqual(errors('script A\na = 1\non tick(dt)\n    a = 2\n    log(a)\nfunc go()\n    a = "x"\n'), ['R3001'], 'one script variable, not two');
  assert.deepEqual(check('script A\non start\n    item = 1\n    items = 2\n    log(item + items)\n').diagnostics, [], 'no typo warning for a plural');
});
test('a variable may have the name of a built-in function', () => {
  assert.deepEqual(errors('script A\ntime = 1\non tick(dt)\n    angle = 90\n    distance = dist(from vec2(0, 0) to vec2(1, 1))\n    log(angle + distance + time)\n'), []);
  assert.deepEqual(errors('script A\non tick(dt)\n    log = 1\n    log(2)\n'), ['R2007']);
  assert.deepEqual(errors('script A\nfunc log()\n    print(1)\n'), ['R2004']);
});
test('actors and points both work as a place', () => assert.deepEqual(errors('script A\non tick(dt)\n    foe = find("x")\n    if foe != none and is_near(foe within 5)\n        go_to(foe at 3)\n        look_at(foe)\n        look_at(vec3(1, 2, 3))\n    go_to(2 at 3)\n    look_at(foe)\n'), ['R3001', 'R3010']));
test('percentages', () => {
  assert.deepEqual(errors('script A\nprop luck = 20% in 0% to 100%\nvar hp = 5\non tick(dt)\n    if chance(20%) and hp < 50% of 10\n        log(20%)\n    log(7 % 4)\n    log(7%4)\n    log(hp % 4)\n    log(lerp(0 to 10 at luck))\n'), []);
});
test('one unknown name gives one message', () => assert.deepEqual(errors('script A\nvar a = nope\nvar b = a + 1\non start\n    log(b.x * 2)\n    b = b + a\n'), ['R2001']));
test('uses point from a name to its declaration', () => {
  const r = check('script A\nvar a = 1\non start\n    log(a)\n'), use = [...r.analysis.uses.values()][0]!;
  assert.equal(use.node, r.doc.script.body[0]!.id);
});
test('the table of built-ins is complete', () => {
  for (const t of [FUNCTIONS, CONSTANTS, ...Object.values(METHODS), ...Object.values(MEMBERS)]) for (const [name, b] of t) { assert.equal(name, b.name); assert.match(b.doc, /[.…"?]$/, `${name} is documented`); }
});

test('= compares wherever a value is read, and == from older scripts still does', () => {
  const body = (lines: string): string => `script A\nvar score = 0\nvar won = false\nfunc same(a: int, b: int) -> bool\n    return a = b\non start\n${lines.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
  for (const line of ['if score = 10 and not (won = true)\n    log(1)\nelif score = 11\n    log(2)', 'while score = 3\n    score += 1', 'log(score = 10)', 'won = (score = 10)', 'won = (score = 10 and won != true)', 'won = same(1, 2) or (score = 1)', 'log("{score = 10}")']) {
    const text = body(line), r = check(text);
    assert.deepEqual(errors(text), [], text);
    assert.equal(format(text).text, text, 'it is the one spelling');
    // The older spelling gives the same tree and becomes the new one when it is formatted.
    const old = text.replace(/(\b(?:if|while|and|or|not|return)\b|[({]|^ {8}(?=score = 1$))([^\n]*?) = (?=\d|b\n|true)/g, '$1$2 == ');
    assert.deepEqual(errors(old), [], old);
    assert.equal(format(old).text, text, old);
    assert.ok(r.complete);
  }
  assert.equal(format(body('won = score == 10 and won')).text, body('won = (score = 10 and won)'));
  assert.deepEqual(errors(body('won = score = 10')), ['R1028'], 'two bare = are never guessed at');
});
