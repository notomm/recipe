// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Writes random scripts that pass the checker, to compare what a target does with what the interpreter does.
import assert from 'node:assert/strict';
import { check, renderDiagnostic, seededRandom, type IrDocument } from './core.ts';
import type { Played } from './scenario.ts';

type T = 'int' | 'float' | 'bool' | 'text' | 'vec2' | 'vec3' | 'Mood' | 'list of int' | 'list of text' | 'array of float' | 'dictionary(text: int)' | 'int?' | 'text?' | 'vec3?';
const TYPES: T[] = ['int', 'float', 'bool', 'text', 'vec2', 'vec3', 'Mood', 'list of int', 'list of text', 'array of float', 'dictionary(text: int)', 'int?', 'text?', 'vec3?'];

export function randomScript(seed: number, name: string): string {
  const random = seededRandom(seed), below = (n: number): number => Math.floor(random() * n), pick = <X>(xs: readonly X[]): X => xs[below(xs.length)]!;
  let locals: { name: string; t: T; fixed?: boolean }[] = [], count = 0, loops = 0, inFn = -1;
  const globals = TYPES.map((t, i) => ({ name: `g${i}`, t }));
  const fns = Array.from({ length: 4 }, (_, i) => ({ name: `f${i}`, params: Array.from({ length: below(4) }, () => pick(TYPES)), returns: pick(TYPES) }));
  /** A position that is sometimes outside the list. Written so that the checker cannot tell. */
  const spot = (d: number): string => `(${pick(['g0', 'g0', '1', '2'])} + ${ex('int', d)})`;
  const text = (): string => pick(['"a"', '"c"', '"b"', '""', '"née"', '"x{1}"']);

  function ex(t: T, d = 3): string {
    const vars = [...locals, ...globals].filter((v) => v.t === t), callable = fns.filter((f, i) => i > inFn && f.returns === t);
    if (d > 0 && callable.length && below(8) === 0) { const f = pick(callable); return `${f.name}(${f.params.map((p) => ex(p, d - 1)).join(', ')})`; }
    if (vars.length && (d <= 0 ? below(3) > 0 : below(3) === 0)) return pick(vars).name;
    const e = (x: T): string => ex(x, d - 1), list = (): T => pick(['list of int', 'list of text', 'array of float', 'dictionary(text: int)'] as const);
    const any = (): string => e(pick(TYPES.filter((x) => !x.endsWith('?'))));
    if (d <= 0) switch (t) {
      case 'int': return pick(['0', '1', '2', '3', '7', '-1']);
      case 'float': return pick(['0.0', '0.5', '1.25', '2.0', '-3.5']);
      case 'bool': return pick(['true', 'false']);
      case 'text': return text();
      case 'vec2': return 'vec2(1, 2.5)';
      case 'vec3': return 'vec3(0, -1, 0.5)';
      case 'Mood': return pick(['Mood.Calm', 'Mood.Angry', 'Mood.Very_Sad']);
      case 'list of int': return pick(['list(1, 2, 3)', 'list(4)', 'g7']);
      case 'list of text': return pick(['list("a", "b")', 'g8']);
      case 'array of float': return pick(['[0.5, 1.5]', 'g9']);
      case 'dictionary(text: int)': return pick(['dictionary("a": 1, "k": 2)', 'g10']);
      case 'int?': return 'g11';
      case 'text?': return 'g12';
      case 'vec3?': return 'g13';
    }
    const same = (): string => { const x = pick(['int', 'float', 'bool', 'text', 'vec2', 'vec3', 'Mood', 'int?', 'text?'] as const); return `(${e(x)} ${pick(['=', '==', '!='])} ${e(x.replace('?', below(2) ? '?' : '') as T)})`; };
    switch (t) {
      case 'int': return pick([
        () => `(${e('int')} ${pick(['+', '-'])} ${e('int')})`, () => `(${e('int')} * ${pick(['2', '-1', '3'])})`, () => `(${e('int')} % ${e('int')})`, () => `${e(list())}.count`, () => `length(${e('text')})`,
        () => `${pick(['floor', 'ceil', 'round'])}(clamp(${e('float')}, -100, 100))`, () => `sign(${e('float')})`, () => `(${e('int?')} else ${e('int')})`, () => `(${e('dictionary(text: int)')}(${e('text')}) else ${e('int')})`,
        () => `(${e('list of int')})(${spot(d - 1)})`, () => `(${e(pick(['list of int']))}.find(${e('int')}) else -5)`, () => `${pick(['min', 'max'])}(${e('int')}, ${e('int')})`, () => `clamp(${e('int')}, 0, 5)`, () => `(- ${e('int')})`, () => `${e('list of int')}.last`,
      ])().replace(/length\((.*)\)$/, (_, x: string) => `(${x}).length`);
      case 'float': return pick([
        () => `(${e('float')} ${pick(['+', '-', '*'])} ${e(pick(['float', 'int']))})`, () => `(${e(pick(['float', 'int']))} / ${e(pick(['float', 'int']))})`, () => `(${e('float')} % ${e('float')})`, () => `(${e('vec2')}).${pick(['x', 'y', 'length'])}`, () => `(${e('vec3')}).z`,
        () => `lerp(${e('float')}, ${e('int')}, 0.5)`, () => `abs(${e('float')})`, () => `max(${e('float')}, ${e('int')})`, () => `dist(${e('vec3')}, ${e('vec3')})`, () => `move_to(${e('float')}, ${e('float')}, ${e('float')})`, () => `(${e('array of float')})[${spot(d - 1)}]`, () => `root(${e('float')})`, () => `dot(${e('vec2')}, ${e('vec2')})`,
      ])();
      case 'bool': return pick([
        () => `(${e(pick(['int', 'float']))} ${pick(['<', '<=', '>', '>='])} ${e(pick(['int', 'float']))})`, same, same, () => `(${e('bool')} ${pick(['and', 'or'])} ${e('bool')})`, () => `(not ${e('bool')})`, () => `${e(list())}.is_empty`,
        () => `(${e('text')}).has(${e('text')})`, () => `${e('list of int')}.has(${e('int')})`, () => `(${e(pick(['int?', 'text?', 'vec3?']))} = none)`, () => `${e('dictionary(text: int)')}.has(${e('text')})`,
      ])();
      case 'text': return pick([() => `(${e('text')} + ${any()})`, () => `(${any()} + ${e('text')})`, () => `(${e('text?')} else ${e('text')})`, () => `${e('list of text')}.join("-")`, () => `(${e('text')}).lowercase`, () => `${e('list of text')}.first`, text])();
      case 'vec2': return pick([() => `vec2(${e('float')}, ${e('int')})`, () => `(${e('vec2')} ${pick(['+', '-'])} ${e('vec2')})`, () => `(${e('vec2')} * ${e('float')})`, () => `(${e('vec2')} / ${e('float')})`, () => `(- ${e('vec2')})`, () => `(${e('vec2')}).direction`, () => `to_ground(${e('vec3')})`])();
      case 'vec3': return pick([() => `vec3(${e('float')}, ${e('float')}, ${e('int')})`, () => `(${e('vec3')} + ${e('vec3')})`, () => `(${e('float')} * ${e('vec3')})`, () => `(${e('vec3?')} else ${e('vec3')})`, () => `from_ground(${e('vec2')})`, () => `move_to(${e('vec3')}, ${e('vec3')}, ${e('float')})`, () => `flat(${e('vec3')})`])();
      case 'Mood': return pick([() => ex('Mood', 0)])();
      case 'list of int': return pick([() => `list(${e('int')}, ${e('int')})`, () => `list(${e('int')})`, () => `(${e('dictionary(text: int)')}.values)`])();
      case 'list of text': return pick([() => `list(${e('text')}, ${e('text')})`, () => `(${e('dictionary(text: int)')}.keys)`])();
      case 'array of float': return `[${e('float')}, ${e('float')}]`;
      case 'dictionary(text: int)': return `dictionary("a": ${e('int')}, "q": ${e('int')})`;
      default: return `g${TYPES.indexOf(t)}`;
    }
  }
  /** Numbers are kept small, because what happens at two thousand million differs. */
  const kept = (t: T): string => (t === 'int' ? `clamp(${ex(t)}, -50, 50)` : t === 'float' ? `clamp(${ex(t)}, -50, 50)` : t.endsWith('?') && below(2) ? (below(3) ? ex(t.slice(0, -1) as T) : 'none') : t === 'text' ? pick([text(), text(), `(${ex('int')} + "t")`]) : t === 'vec2' ? 'vec2(' + kept('float') + ', 1)' : t === 'vec3' ? 'vec3(' + kept('float') + ', 1, ' + kept('float') + ')' : ex(t, 2));

  function block(depth: number, ret: T | null): string[] {
    const outer = locals, out: string[] = [], n = 1 + below(4);
    locals = [...locals];
    for (let i = 0; i < n; i++) out.push(...line(depth, ret));
    locals = outer;
    return out.map((l) => `    ${l}`);
  }
  function line(depth: number, ret: T | null): string[] {
    const targets = [...locals.filter((l) => !l.fixed), ...globals], target = (t: T): string => pick(targets.filter((v) => v.t === t)).name;
    const choice = below(depth > 0 ? 19 : 12);
    switch (choice) {
      case 0: case 1: return [`log(${ex(pick(TYPES))})`];
      case 2: { const t = pick(TYPES), value = kept(t), v = `v${count++}`; locals.push({ name: v, t }); return [`var ${v}: ${t} = ${value}`]; }
      case 3: case 4: { const v = pick(targets); return [`${v.name} = ${kept(v.t)}`]; }
      case 5: return [`${target('int')} ${pick(['+=', '-='])} ${pick(['1', '2', `clamp(${ex('int', 1)}, -9, 9)`])}`];
      case 6: return pick([() => [`${target('list of int')}(${spot(1)}) ${pick(['=', '+='])} ${kept('int')}`], () => [`${target('array of float')}[${spot(1)}] = ${kept('float')}`], () => [`${target('dictionary(text: int)')}(${ex('text', 1)}) ${pick(['=', '+='])} ${kept('int')}`]])();
      case 7: return pick([() => [`${target('list of int')}.${pick([`add(${ex('int', 1)})`, `remove(${ex('int', 1)})`, `remove_at(${spot(1)})`, `insert(${ex('int', 1)}, ${spot(1)})`, 'sort()', 'reverse()'])}`], () => [`${target('list of text')}.${pick([`add(${text()})`, 'sort()', `remove(${text()})`])}`], () => [`${target('dictionary(text: int)')}.remove(${ex('text', 1)})`]])();
      case 8: return [`${target(pick(['vec2', 'vec3']))}.${pick(['x', 'y'])} ${pick(['=', '+=', '-='])} clamp(${ex('float', 1)}, -5, 5)`];
      case 9: return [`emit said(${ex('text')}, ${ex('float')})`];
      case 10: return below(2) ? [`${target('float')} ${pick(['*=', '/='])} (${pick(['0.5', '2', '-1.5'])} + ${ex('int', 1)} % 3)`, `g1 = clamp(g1, -50, 50)`] : [`${target('float')} = clamp(${ex('float')} ${pick(['*', '/', '-'])} ${ex('float', 1)}, -50, 50)`];
      case 11: return ret && below(3) === 0 ? ['if ' + ex('bool'), `    return ${ex(ret)}`] : loops > 0 && below(2) ? ['if ' + ex('bool'), `    ${pick(['stop', 'skip'])}`] : [`log(${ex('bool')})`];
      case 12: case 13: return [`if ${ex('bool')}`, ...block(depth - 1, ret), ...(below(2) ? [`elif ${ex('bool')}`, ...block(depth - 1, ret)] : []), ...(below(2) ? ['else', ...block(depth - 1, ret)] : [])];
      case 14: { const t = pick(['int', 'text', 'Mood'] as const), cases = t === 'int' ? ['1, 2', '3'] : t === 'text' ? ['"a"', '"b", "c"'] : ['Mood.Calm', 'Mood.Angry']; return [`match ${ex(t)}`, ...cases.flatMap((c) => [`    ${c}`, ...block(depth - 1, ret).map((l) => `    ${l}`)]), '    else', ...block(depth - 1, ret).map((l) => `    ${l}`)]; }
      default: {
        const i = `i${count++}`, k = `k${count++}`, was = locals;
        let head: string;
        const add = (...vs: { name: string; t: T }[]): void => { locals = [...locals, ...vs.map((v) => ({ ...v, fixed: true }))]; };
        switch (choice) {
          case 15: head = `for ${i} in clamp(${ex('int', 1)}, -2, 3) to clamp(${ex('int', 1)}, -2, 3)${pick(['', ' step 2', ' step -1', ` step clamp(${ex('int', 1)}, -2, 2)`])}`; add({ name: i, t: 'int' }); break;
          case 16: { const t = pick(['list of int', 'list of text', 'array of float'] as const); head = `for ${i} at ${k} in ${ex(t, 1)}`; add({ name: i, t: t === 'list of text' ? 'text' : t === 'list of int' ? 'int' : 'float' }, { name: k, t: 'int' }); break; }
          case 17: head = `for ${i} at ${k} in ${ex('dictionary(text: int)', 1)}`; add({ name: i, t: 'int' }, { name: k, t: 'text' }); break;
          default: head = `repeat clamp(${ex('int', 1)}, 0, 3)`;
        }
        loops++;
        const body = block(depth - 1, ret);
        loops--; locals = was;
        return [head, ...body];
      }
    }
  }

  const out = [`script ${name}`, 'enum Mood = Calm, Angry, Very_Sad', 'event said(words: text, how: float)', ...globals.map((g) => `var ${g.name}: ${g.t}`), 'on start', ...block(3, null), ...block(3, null), ...block(3, null), ...globals.map((g) => `    log(${g.name})`)];
  fns.forEach((f, i) => { inFn = i; locals = f.params.map((t, k) => ({ name: `p${k}`, t, fixed: true })); out.push(`func ${f.name}(${f.params.map((t, k) => `p${k}: ${t}`).join(', ')}) -> ${f.returns}`, ...block(1, f.returns), `    return ${ex(f.returns)}`); });
  return `${out.join('\n')}\n`;
}

/** `count` random scripts, from RECIPE_FUZZ_SEED on. */
export function randomPlays(count: string | number): (Played & { doc: IrDocument; source: string })[] {
  const first = Number(process.env['RECIPE_FUZZ_SEED'] ?? 1);
  return Array.from({ length: Number(count) }, (_, i) => {
    const name = `R${first + i}`, source = randomScript(first + i, name), { doc, diagnostics } = check(source);
    assert.deepEqual(diagnostics.filter((d) => d.severity === 'error').map((d) => renderDiagnostic(d, { source })), [], source);
    return { source, doc, scenario: { name, steps: [] } };
  });
}
