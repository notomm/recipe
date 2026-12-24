// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The menu for a new node: every node that can go to a place, found by any part of its name, Recipe's or Blueprint's. With
// nothing typed yet, the ones that most likely come next are on top. Every node arrives filled in with values that fit.
import {
  EVENTS, findEvent, fits, FUNCTIONS, isList, METHODS, parse, takesSpeed, typeText, walk,
  type Builtin, type Decl, type Expr, type Node, type Scripts, type SigParam, type SigType, type Stmt, type Type,
} from '@kitchen-suite/recipe-core';
import type { Place } from './edits.ts';
import { nodeOf, type State } from './state.ts';
import { BP_CALL, BP_EVENT, holderOf, viewOf, type NodeKind, type ViewNode } from './view.ts';

export interface NodeChoice {
  title: string;
  about: string;
  kind: NodeKind;
  /** Heading in the menu. */
  group: 'As typed' | 'Suggested' | 'Steps' | 'Flow' | 'Variables' | 'Actions' | 'Values' | 'Events and functions';
  /** The lines it writes. */
  text: string;
  at: Place;
  /** A name to choose first: its place in `text`. The menu then shows the line for typing instead of adding it. */
  name?: [number, number];
}
export interface MenuOptions {
  scripts?: Scripts;
  blueprint?: boolean;
  /** Dragged from a pin: the name of the value. Only nodes that can use it are offered, with the value filled in. */
  from?: string;
}
export interface Name { name: string; type: Type; fixed: boolean; /** Known not to be none here. */ sure: boolean; here: boolean }

type Block = { body: Stmt[] };
type Way = { path: Node[]; /** How many steps of each block on the way come before the place. */ before: Map<Node, number> };

/** The blocks around a place, from the outside in. */
function wayTo(s: State, at: Place): Way | null {
  if (!('after' in at) && !('into' in at)) return null;
  const goal = 'after' in at ? at.after : at.into, parents = new Map<Node, Node>();
  let hit: Node | undefined;
  walk(s.doc.script, (n, p) => { if (p) parents.set(n, p); if (n.id === goal) hit = n; });
  if (!hit) return null;
  const path: Node[] = [], before = new Map<Node, number>();
  let n: Node | undefined = hit;
  if ('after' in at) { const p = parents.get(hit) as (Node & Block) | undefined; if (!p?.body) return null; before.set(p, p.body.indexOf(hit as Stmt) + 1); n = p; } else before.set(hit, 0);
  while (n) {
    path.unshift(n);
    const p: Node | undefined = parents.get(n), body = (p as (Node & Partial<Block>) | undefined)?.body, i = body?.indexOf(n as Stmt) ?? -1;
    if (p && i >= 0) before.set(p, i);
    n = p;
  }
  return { path, before };
}
/** Names that a condition proves not to be none: when it is true, or when it is false. */
function proven(e: Expr, yes: boolean, out: Set<string>): void {
  if (e.kind === 'unary' && e.op === 'not') return proven(e.value, !yes, out);
  if (e.kind !== 'binary') return;
  if (e.op === (yes ? 'and' : 'or')) { proven(e.left, yes, out); proven(e.right, yes, out); return; }
  if (e.op !== (yes ? '!=' : '==')) return;
  const side = e.right.kind === 'none' ? e.left : e.left.kind === 'none' ? e.right : null;
  if (side?.kind === 'ref') out.add(side.name);
}
const leaves = (body: Stmt[]): boolean => ['return', 'stop', 'skip'].includes(body.at(-1)?.kind ?? '');

/** Everything with a value that can be used at a place, the nearest first. */
export function namesAt(s: State, at: Place, scripts?: Scripts): Name[] {
  const out: Name[] = [], a = s.analysis, sure = new Set<string>(), unknown: Type = { t: 'unknown' };
  const add = (name: string, type: Type | undefined, fixed: boolean, here: boolean): void => { const i = out.findIndex((x) => x.name === name); if (i >= 0) out.splice(i, 1); out.unshift({ name, type: type ?? unknown, fixed, here, sure: false }); };
  for (const d of s.doc.script.body) if (d.kind === 'const' || d.kind === 'prop' || d.kind === 'var') add(d.name, a.types.get(d.id), d.kind === 'const', false);
  const way = wayTo(s, at);
  way?.path.forEach((n, level) => {
    if (n.kind === 'fn') n.params.forEach((p, i) => add(p.name, a.fns.get(n.name)?.params[i], true, true));
    else if (n.kind === 'on') { const args = n.of ? scripts?.get(n.of)?.events.get(n.event) : findEvent(n.event)?.args; n.args.forEach((x, i) => add(x, args?.[i]?.type ?? (n.of && i === args?.length ? { t: 'actor' } : undefined), true, true)); }
    else if (n.kind === 'each') { const t = a.types.get(n.source.id), item = t && isList(t) ? t.item : undefined, ts = t?.t === 'dictionary' ? [t.key, t.value] : n.names.length > 1 ? [{ t: 'int' } as Type, item] : [item]; n.names.forEach((x, i) => add(x, ts[i], true, true)); }
    else if (n.kind === 'range') add(n.name, { t: 'int' }, true, true);
    else if (n.kind === 'while') proven(n.cond, true, sure);
    else if (n.kind === 'branch') { const p = way.path[level - 1]; if (p?.kind === 'if') for (const b of p.branches) { if (b === n) { proven(b.cond, true, sure); break; } proven(b.cond, false, sure); } }
    else if (n.kind === 'otherwise') { const p = way.path[level - 1]; if (p?.kind === 'if') for (const b of p.branches) proven(b.cond, false, sure); }
    if (n.kind === 'script') return;
    for (const x of ((n as Partial<Block>).body ?? []).slice(0, way.before.get(n) ?? 0)) {
      if (x.kind === 'var') { add(x.name, a.types.get(x.id), false, true); sure.delete(x.name); }
      if (x.kind === 'assign' && x.target.kind === 'ref') sure.delete(x.target.name);
      if (x.kind === 'if' && leaves(x.branches[0]!.body)) proven(x.branches[0]!.cond, false, sure);
    }
  });
  for (const n of out) n.sure = sure.has(n.name);
  return out;
}

/** The type as it can be used here: an actor? that was checked is an actor. */
const usable = (n: Name): Type => (n.sure && n.type.t === 'optional' ? n.type.of : n.type);
const plain = (t: Type): Type => (t.t === 'optional' ? t.of : t);

/** Can a value of this type go into this input? */
function goesInto(t: Type, want: SigType): boolean {
  if (t.t === 'unknown') return false;
  if (!('hole' in want)) return fits(t, want);
  switch (want.hole) {
    case 'any': return true;
    case 'N': return t.t === 'int' || t.t === 'float';
    case 'V': return ['int', 'float', 'vec2', 'vec3'].includes(t.t);
    case 'D': return t.t === 'vec2' || t.t === 'vec3';
    case 'place': return t.t === 'actor' || t.t === 'vec3';
    default: return false;
  }
}
/** A value to start with, by type. */
export function firstValue(t: Type, s: State): string {
  switch (t.t) {
    case 'float': return '0.0';
    case 'int': return '0';
    case 'bool': return 'true';
    case 'text': return '""';
    case 'vec2': return 'vec2(0, 0)';
    case 'vec3': return 'vec3(0, 0, 0)';
    case 'actor': return 'self';
    case 'list': return 'list()';
    case 'array': return '[]';
    case 'dictionary': return 'dictionary()';
    case 'enum': { const d = s.doc.script.body.find((x) => x.kind === 'enum' && x.name === t.name); return d?.kind === 'enum' ? `${d.name}.${d.items[0]}` : 'none'; }
    default: return 'none';
  }
}
const TEXTS: Record<string, string> = { tag: '"player"', action: '"jump"', minus: '"left"', plus: '"right"', left: '"left"', right: '"right"', back: '"back"', forward: '"forward"', part: '"a"', between: '", "' };
const NUMBERS: Record<string, string> = { speed: '4', distance: '2', high: '10', low: '1', position: '1', p: '50%', t: '50%' };

/** Blueprint's words for the lines of the language, so they are found by either name. */
const FLOW_AS: Record<string, string> = { if: 'Branch', 'if not none': 'Is Valid', 'for each': 'For Each Loop', count: 'For Loop', repeat: 'Repeat Loop', while: 'While Loop', match: 'Switch', stop: 'Break', skip: 'Continue', return: 'Return Node', else: 'False', elif: 'Else If' };

class Menu {
  readonly all: (NodeChoice & { words: string; score: number })[] = [];
  readonly names: Name[];
  private readonly s: State;
  private readonly at: Place;
  private readonly o: MenuOptions;
  private readonly way: Way | null;
  /** The value that was dragged here. */
  readonly from: Name | undefined;

  constructor(s: State, at: Place, o: MenuOptions) {
    this.s = s; this.at = at; this.o = o;
    this.way = wayTo(s, at); this.names = namesAt(s, at, o.scripts);
    this.from = o.from === undefined ? undefined : this.names.find((n) => n.name === o.from) ?? { name: o.from, type: { t: 'unknown' }, fixed: true, sure: false, here: true };
  }
  private add(c: Omit<NodeChoice, 'at'> & { at?: Place }, words = '', score = 0): void {
    const bp = this.o.blueprint && words && !words.includes('|') ? words : '';
    this.all.push({ ...c, ...(bp ? { title: bp } : {}), at: c.at ?? this.at, words: `${words} ${bp ? c.title : ''} ${c.about}`, score });
  }
  fresh(name: string): string {
    const taken = new Set([...this.s.analysis.symbols.keys(), ...this.names.map((n) => n.name), ...FUNCTIONS.keys()]);
    if (!taken.has(name)) return name;
    let i = 2; while (taken.has(name + i)) i++;
    return name + i;
  }
  private best(ok: (t: Type) => boolean): Name | undefined { return this.names.find((n) => ok(usable(n)) && n.type.t !== 'unknown'); }

  /** One input, filled in: with the dragged value, with a name that is there, or with something simple. */
  private input(p: SigParam, spare: { from?: string }, like: Type | undefined): string {
    if (spare.from && this.from && goesInto(usable(this.from), p.type)) { const v = spare.from; delete spare.from; return v; }
    const t = p.type;
    if ('hole' in t) {
      if (like && ['V', 'D'].includes(t.hole)) return this.names.find((n) => n !== this.from && like.t.startsWith('vec') && usable(n).t === like.t)?.name ?? (like.t.startsWith('vec') ? firstValue(like, this.s) : NUMBERS[p.name] ?? '1');
      if (t.hole === 'place') return this.best((x) => x.t === 'actor')?.name ?? 'vec3(0, 0, 0)';
      if (t.hole === 'any') return '"Hello"';
      if (t.hole === 'D') return this.best((x) => x.t === 'vec3')?.name ?? 'vec3(0, 0, 0)';
      return NUMBERS[p.name] ?? '1';
    }
    if (t.t === 'text') return TEXTS[p.name] ?? '"text"';
    if (t.t === 'actor') return 'self';
    if (t.t === 'float' || t.t === 'int') return NUMBERS[p.name] ?? '1';
    if (t.t === 'vec3' && p.name === 'by') { const dt = this.names.find((n) => n.name === 'dt'); return dt ? 'FORWARD * dt' : 'FORWARD'; }
    return firstValue(t, this.s);
  }
  /** A call with its inputs, or null when the dragged value has no place in it. */
  private call(b: Builtin, used = false): string | null {
    const spare = this.from && !used ? { from: this.from.name } : {}, had = !!this.from && !used;
    // Inputs such as `a` and `b` of lerp are of one kind: the kind of the value that was dragged here.
    const like = had && b.params.some((p) => 'hole' in p.type && ['V', 'D'].includes(p.type.hole) && goesInto(usable(this.from!), p.type)) ? usable(this.from!) : undefined;
    const text = b.params.filter((p) => !p.optional).map((p, i) => (i ? (p.join ? ` ${p.join} ${p.join === 'at' && p.name === 'speed' && takesSpeed(b.name) ? 'speed ' : ''}` : ', ') : '') + this.input(p, spare, like)).join('');
    return had && spare.from ? null : `${b.name}(${text})`;
  }

  // -------------------------------------------------------------- what there is
  steps(): void {
    const { from } = this, way = this.way, path = way?.path ?? [], head = path.find((n) => n.kind === 'on' || n.kind === 'fn'), event = head?.kind === 'on' && !head.of ? findEvent(head.event)?.name : '';
    const loop = path.some((n) => ['each', 'range', 'repeat', 'while'].includes(n.kind)), last = path.at(-1) as (Node & Partial<Block>) | undefined, after = last?.body?.[(way?.before.get(last) ?? 0) - 1];
    const previous = 'after' in this.at ? nodeOf(this.s, this.at.after) : undefined, fromType = from && usable(from);
    const made = previous?.kind === 'var' ? previous.name : previous?.kind === 'assign' && previous.target.kind === 'ref' ? previous.target.name : '', open = (n: Name): boolean => n.type.t === 'optional' && !n.sure;
    const unchecked = from ? (from.type.t === 'optional' && !from.sure ? from : undefined) : this.names.find((n) => open(n) && n.name === made) ?? this.names.find((n) => open(n) && (n.here || event === 'tick'));
    const is = (t: Type['t']): Name | undefined => (from ? (fromType!.t === t ? from : undefined) : this.best((x) => x.t === t));
    const flow = (title: string, about: string, text: string, score = 0, kind: NodeKind = 'loop'): void => this.add({ title, about, kind, group: 'Flow', text }, FLOW_AS[title] ?? '', score);

    // An if can go on.
    if (!from && previous?.kind === 'if' && !previous.otherwise) { flow('else', 'Otherwise', 'else', 95, 'if'); flow('elif', 'Otherwise, when…', 'elif true', 70, 'if'); }
    if (unchecked) flow('if not none', `Only when ${unchecked.name} is there`, `if ${unchecked.name} != none`, unchecked.name === made ? 100 : 80, 'if');
    const other = event === 'overlap' || event === 'overlap_end' ? is('actor') : undefined;
    if (other && !path.some((n) => n.kind === 'branch')) this.add({ title: 'if has tag', about: `Only when ${other.name} is one of these`, kind: 'if', group: 'Flow', text: `if ${other.name}.has_tag("player")` }, 'Actor Has Tag', 90);
    const yes = is('bool'), number = is('int') ?? is('float'), text = is('text'), enumeration = is('enum');
    const cond = from ? (yes ? yes.name : enumeration ? `${from.name} = ${firstValue(plain(from.type), this.s)}` : number ? `${from.name} > 0` : text ? `${from.name} = ""` : fromType && isList(fromType) ? `${from.name}.count > 0` : '') : yes?.name ?? (number && !number.here ? `${number.name} > 0` : 'true');
    if (cond) flow('if', 'Do something only when…', `if ${cond}`, 60, 'if');
    const bag = from ? (isList(fromType!) || fromType!.t === 'dictionary' ? from : undefined) : this.best((x) => isList(x));
    if (bag) flow('for each', `Go through ${bag.name}`, `for ${usable(bag).t === 'dictionary' ? `${this.fresh('key')}, ${this.fresh('value')}` : this.fresh('item')} in ${bag.name}`, from ? 95 : 30);
    else if (!from) flow('for each', 'Go through a list', `for ${this.fresh('item')} in list(1, 2, 3)`, 10);
    if (!from || fromType!.t === 'int') { flow('count', 'Do it with 1, 2, 3…', `for ${this.fresh('i')} in 1 to ${from?.name ?? '10'}`, 15); flow('repeat', 'Do it several times', `repeat ${from?.name ?? '3'} times`, 15); }
    if (!from || yes) flow('while', 'As long as…', `while ${from?.name ?? 'false'}`, 5);
    const sorts = from ? enumeration : enumeration ?? is('int');
    if (sorts) { const t = plain(sorts.type), d = t.t === 'enum' ? this.s.doc.script.body.find((x) => x.kind === 'enum' && x.name === t.name) : undefined; flow('match', `One of several cases of ${sorts.name}`, [`match ${sorts.name}`, ...(d?.kind === 'enum' ? d.items.map((i) => `    ${d.name}.${i}`) : ['    1', '    else'])].join('\n'), enumeration ? 55 : 8, 'match'); }
    if (loop && !from) { flow('stop', 'Leave the loop', 'stop', last?.kind === 'branch' && !after ? 65 : 5, 'end'); flow('skip', 'Next round of the loop', 'skip', last?.kind === 'branch' && !after ? 62 : 5, 'end'); }
    if (head?.kind === 'fn') { const back = this.s.analysis.fns.get(head.name)?.returns, gives = back && back.t !== 'nothing' && back.t !== 'unknown'; if (from) { if (gives && fits(usable(from), back)) flow('return', `Give back ${from.name}`, `return ${from.name}`, 50, 'end'); } else flow('return', gives ? 'Leave here and give back a value' : 'Leave here', gives ? `return ${firstValue(back, this.s)}` : 'return', gives ? 70 : 20, 'end'); } else if (!from) flow('return', 'Leave here', 'return', last?.kind === 'branch' && !after && !loop ? 50 : 5, 'end');

    // Variables: change one, or make one.
    for (const n of this.names) {
      if (n.fixed || (from && (n === from || !this.sameKind(from, n)))) continue;
      const t = plain(n.type), value = from?.name ?? (n.type.t === 'optional' ? 'none' : t.t === 'unknown' ? '0' : firstValue(t, this.s));
      this.add({ title: `set ${n.name}`, about: `Give ${n.name} a new value`, kind: 'assign', group: 'Variables', text: `${n.name} = ${value}` }, '', from ? 60 : event === 'press' || last?.kind === 'branch' ? 45 : 25);
      if (t.t === 'int' || t.t === 'float') { this.add({ title: `add to ${n.name}`, about: `Make ${n.name} bigger`, kind: 'assign', group: 'Variables', text: `${n.name} += ${from?.name ?? '1'}` }, 'increase change', from ? 58 : event === 'tick' ? 40 : 28); this.add({ title: `take from ${n.name}`, about: `Make ${n.name} smaller`, kind: 'assign', group: 'Variables', text: `${n.name} -= ${from?.name ?? '1'}` }, 'decrease subtract change', from ? 50 : 20); }
    }
    { const v = this.fresh('value'), text_ = `var ${v} = ${from?.name ?? '0'}`; this.add({ title: 'new variable', about: from ? `Keep a copy of ${from.name}` : 'A value to use further down', kind: 'var', group: 'Variables', text: text_, name: [4, 4 + v.length] }, 'var local', 22); }
    if (!from || fromType!.t === 'vec3') this.add({ title: 'set self.pos', about: 'Put this actor somewhere at once', kind: 'assign', group: 'Variables', text: `self.pos = ${from?.name ?? 'vec3(0, 0, 0)'}` }, 'Set Actor Location', 6);

    // Actions: own functions and events first, then the built-in ones.
    for (const d of this.s.doc.script.body) {
      if (d.kind !== 'fn' && d.kind !== 'event') continue;
      if (d === head) continue;
      const types = d.params.map((p, i) => (d.kind === 'fn' ? this.s.analysis.fns.get(d.name)?.params[i] : this.s.analysis.types.get(p.id)) ?? ({ t: 'unknown' } as Type));
      let spare: string | undefined = from?.name;
      const args = d.params.map((p, i) => { const t = types[i]!; if (spare && (goesInto(fromType!, t as SigType) || (t.t === 'enum' && this.sameKind(from!, { type: t } as Name)))) { const v = spare; spare = undefined; return v; } const n = this.best((x) => x.t === t.t && !['int', 'float', 'text', 'bool'].includes(t.t) && typeText(x) === typeText(t)); return p.value ? '' : n?.name ?? firstValue(plain(t), this.s); });
      if (spare) continue;
      while (args.at(-1) === '') args.pop();
      if (args.includes('')) d.params.forEach((_, i) => { if (args[i] === '') args[i] = firstValue(plain(types[i]!), this.s); });
      const sent = d.kind === 'event';
      this.add({ title: sent ? `emit ${d.name}` : d.name, about: sent ? 'Send your event' : 'Your function', kind: sent ? 'emit' : 'fn', group: 'Actions', text: `${sent ? 'emit ' : ''}${d.name}(${args.join(', ')})` }, sent ? 'call event' : 'call', event === 'overlap' || event === 'press' ? 52 : 42);
    }
    const LIKELY: Record<string, string[]> = { start: ['log', 'find', 'set_text'], tick: ['move', 'go_to', 'look_at', 'walk_with_keys', 'go_toward'], press: ['move', 'log'], overlap: ['destroy', 'set_text', 'restart_level'] };
    const likely = LIKELY[event ?? ''] ?? ['log', 'move', 'set_text'];
    for (const b of FUNCTIONS.values()) {
      const does = ('t' in b.returns && b.returns.t === 'nothing') || b.name === 'go_to', c = this.call(b); if (c === null) continue;
      const near = likely.indexOf(b.name), score = near >= 0 ? 50 - near * 3 : 0, bp = BP_CALL[b.name] ?? '', shown = b.name === 'log' ? 'print' : b.name, call = b.name === 'log' ? c.replace(/^log/, 'print') : c;
      if (does) { this.add({ title: shown, about: b.doc, kind: 'do', group: 'Actions', text: call }, bp || (shown === 'print' ? 'log' : ''), from ? score + 20 : score); continue; }
      const v = this.fresh(b.name === 'find' ? 'found' : b.name === 'find_all' ? 'all' : 'result');
      this.add({ title: b.name, about: `${b.doc} Into a new variable.`, kind: 'var', group: 'Values', text: `var ${v} = ${c}`, name: [4, 4 + v.length] }, bp, score);
    }
    for (const n of from ? [from] : this.names) {
      const t = usable(n), h = isList(t) || Object.hasOwn(METHODS, t.t) ? holderOf(t) : null; if (!h || n.type.t === 'unknown') continue;
      const inside = (w: SigType): string => ('hole' in w ? (isList(t) ? firstValue(t.item, this.s) : t.t === 'dictionary' ? firstValue(w.hole === 'key' ? t.key : t.value, this.s) : '1') : w.t === 'text' ? '"player"' : '1');
      for (const b of METHODS[h].values()) {
        if (b.name === 'sort' && isList(t) && !['int', 'float', 'text'].includes(t.item.t)) continue;
        const does = 't' in b.returns && b.returns.t === 'nothing', c = `${n.name}.${b.name}(${b.params.map((p, i) => (i ? (p.join ? ` ${p.join} ` : ', ') : '') + inside(p.type)).join('')})`;
        if (does && !n.fixed) this.add({ title: `${n.name}.${b.name}`, about: b.doc, kind: 'method', group: 'Actions', text: c }, BP_CALL[b.name] ?? '', from ? 70 : b.name === 'add' ? 24 : 0);
        else if ('t' in b.returns && b.returns.t === 'bool') this.add({ title: `if ${n.name}.${b.name}`, about: b.doc, kind: 'if', group: 'Flow', text: `if ${c}` }, BP_CALL[b.name] ?? '', from ? 65 : 0);
      }
    }
  }
  private sameKind(a: Name, b: Name): boolean { const x = usable(a), y = b.type.t === 'optional' ? b.type.of : b.type; return typeText(x) === typeText(y) || (x.t === 'int' && y.t === 'float'); }

  /** Things at the edge of the script. */
  roots(): void {
    const body = this.s.doc.script.body, end: Place = { end: true }, group = 'Events and functions', has = (n: string): boolean => body.some((d) => d.kind === 'on' && !d.of && findEvent(d.event)?.name === n);
    const order = ['start', 'tick', 'overlap', 'press', 'release', 'overlap_end', 'end'], alone = 'end' in this.at;
    for (const e of EVENTS.values()) {
      if (!e.filter && has(e.name)) continue; // once is all there can be
      const action = ['jump', 'use', 'attack', 'left', 'right'].find((a) => !body.some((d) => d.kind === 'on' && d.filter === a && findEvent(d.event)?.name === e.name)) ?? 'action';
      const head = `on ${e.name}`, text = `${head}${e.filter ? ` "${action}"` : ''}${e.args.length ? `(${e.args.map((a) => a.name).join(', ')})` : ''}`;
      this.add({ title: head, about: e.doc, kind: 'on', group, text, at: end, ...(e.filter ? { name: [head.length + 2, head.length + 2 + action.length] as [number, number] } : {}) }, BP_EVENT[e.name] ?? '', alone ? 60 - order.indexOf(e.name) * 4 : 0);
    }
    for (const x of this.o.scripts?.values() ?? []) if (x.name !== this.s.doc.script.name) for (const [n, ps] of x.events) if (!body.some((d) => d.kind === 'on' && d.of === x.name && d.event === n)) this.add({ title: `on ${x.name}.${n}`, about: `When any ${x.name} sends ${n}`, kind: 'on', group, text: `on ${x.name}.${n}${ps.length ? `(${ps.map((p) => p.name).join(', ')})` : ''}`, at: end }, '', alone ? 25 : 0);
    const f = this.fresh('my_function');
    this.add({ title: 'new function', about: 'Steps with a name, to use from anywhere', kind: 'fn', group, text: `func ${f}()`, at: end, name: [5, 5 + f.length] }, 'func custom event', alone ? 40 : 0);
  }
  shared(): void {
    const top: Place = { top: true }, group = 'Variables', alone = 'top' in this.at, v = this.fresh('value'), e = this.fresh('happened'), k = this.fresh('LIMIT'), m = this.fresh('State');
    this.add({ title: 'new variable for the whole script', about: 'A value every event can use', kind: 'var', group, text: `var ${v} = 0`, at: top, name: [4, 4 + v.length] }, 'var', alone ? 60 : 12);
    this.add({ title: 'new setting', about: 'prop: a value you set in the engine\'s editor', kind: 'var', group, text: `prop ${v} = 1.0`, at: top, name: [5, 5 + v.length] }, 'prop property export', alone ? 55 : 3);
    this.add({ title: 'new constant', about: 'const: a value that never changes', kind: 'var', group, text: `const ${k} = 10`, at: top, name: [6, 6 + k.length] }, 'const', alone ? 30 : 0);
    this.add({ title: 'new event', about: 'Something that other scripts can listen to', kind: 'emit', group, text: `event ${e}()`, at: top, name: [6, 6 + e.length] }, 'dispatcher signal', alone ? 40 : 0);
    this.add({ title: 'new enum', about: 'One of several names, like Idle or Chase', kind: 'match', group, text: `enum ${m} = Idle, Chase`, at: top, name: [5, 5 + m.length] }, 'enum', alone ? 35 : 0);
  }
}

const TOP_WORD = /^(on|func|fn|recp)\b/, SHARED_WORD = /^(prop|const|enum|event)\b/;
/** A whole line that somebody typed: what it is, or null when it cannot be read on its own. */
function typed(line: string, at: Place): NodeChoice | null {
  const text = line.trim().replace(/^else if\b/, 'elif');
  const place: Place = SHARED_WORD.test(text) ? { top: true } : TOP_WORD.test(text) ? { end: true } : at, edge = 'top' in place || 'end' in place;
  if (!/[^\w\s]/.test(text) && !/^(on|if|elif|for|while|repeat|match|return|leave)\s+\S/.test(text)) return null;
  if (/^elif\b/.test(text)) return null;
  const r = parse(edge ? `script X\n${text}\n` : `script X\non start\n    ${text}\n`), d = r.doc.script.body[0], n = edge ? d : (d as Decl & { kind: 'on' } | undefined)?.body[0];
  if (!r.complete || !n) return null;
  const kind: NodeKind = ['each', 'range', 'repeat', 'while'].includes(n.kind) ? 'loop' : ['return', 'stop', 'skip'].includes(n.kind) ? 'end' : n.kind === 'do' ? (n.call.kind === 'method' ? 'method' : 'do') : ['on', 'fn', 'var', 'assign', 'if', 'match', 'emit'].includes(n.kind) ? (n.kind as NodeKind) : 'var';
  return { title: text, about: 'Add this line', kind, group: 'As typed', text, at: place };
}

/** What a new node at a place could be. The first one is what Enter takes. */
export function nodeChoices(state: State, at: Place, query = '', options: MenuOptions = {}): NodeChoice[] {
  const m = new Menu(state, at, options), q = query.trim().toLowerCase().replace(/\s+/g, ' '), edge = 'end' in at || 'top' in at;
  if (!edge) m.steps();
  if (!m.from) { if (!('top' in at)) m.roots(); if (!('end' in at)) m.shared(); }
  const bare = (c: (typeof m.all)[number], group = c.group): NodeChoice => ({ title: c.title, about: c.about, kind: c.kind, group, text: c.text, at: c.at, ...(c.name ? { name: c.name } : {}) });
  if (!q) {
    const best = m.all.filter((c) => c.score >= 24).sort((a, b) => b.score - a.score).slice(0, 7), order: NodeChoice['group'][] = ['Flow', 'Actions', 'Variables', 'Values', 'Events and functions'];
    return [...best.map((c) => bare(c, 'Suggested')), ...order.flatMap((g) => m.all.filter((c) => c.group === g && !best.includes(c)).map((c) => bare(c)))];
  }
  const parts = q.split(' '), hits: [number, (typeof m.all)[number]][] = [];
  for (const c of m.all) {
    const t = c.title.toLowerCase().replaceAll('_', ' '), qq = q.replaceAll('_', ' '), first = c.text.split(/\W/)[0]!, w = c.words.toLowerCase();
    const any = parts.every((p) => t.includes(p.replaceAll('_', ' ')) || w.includes(p)); if (!any && !t.includes(qq)) continue;
    const starts = (x: string): boolean => new RegExp(`(^|[^a-z0-9])${qq.replace(/[^a-z0-9 ]/g, '\\$&')}`).test(x);
    const named = w.slice(0, Math.max(0, w.length - c.about.length)); // Blueprint's name, without the explanation
    const rank = t === qq || first === q ? 0 : t.startsWith(qq) ? 1 : starts(t) ? 2 : starts(named) ? 3 : t.includes(qq) ? 4 : parts.every((p) => t.includes(p) || named.includes(p)) ? 5 : 6;
    hits.push([rank * 1000 - c.score, c]);
  }
  const sorted = hits.sort((a, b) => a[0] - b[0]), clear = sorted.some(([r]) => r <= 5000) ? sorted.filter(([r]) => r <= 5000) : sorted;
  const line = m.from ? null : typed(query, at);
  return [...(line ? [line] : []), ...clear.slice(0, 30).map(([, c]) => bare(c))];
}

/** Where a new line ended up: its node, and the first value on it to type in. */
export function landed(s: State, line: number): { node: string | null; field: string | null } {
  const v = viewOf(s);
  let hit = null as ViewNode | null;
  const look = (ns: ViewNode[]): void => { for (const n of ns) { if (n.line === line) hit = n; if (n.line <= line && line <= n.last) n.slots.forEach((x) => look(x.items)); } };
  look(v.roots);
  const found = hit as ViewNode | null;
  if (found) return { node: found.id, field: found.rows.flatMap((r) => r.values ?? [])[0]?.id ?? null };
  const own = s.doc.script.body.find((d) => (s.spans.get(d.id)?.span.line ?? 0) - 1 === line), row = own && v.script.rows.find((r) => r.decl === own.id);
  return { node: null, field: row?.values?.[0]?.id ?? null };
}
