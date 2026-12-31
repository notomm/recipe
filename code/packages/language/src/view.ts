// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// A script as nodes: what stands on every node, as plain data. The web view draws it as HTML, the Godot addon with Godot's own
// controls, so both say the same.
import {
  findEvent, findFunction, findMethod, isList, joinsOf, messageOf, METHODS, walk,
  type Decl, type Expr, type Holder, type Node, type Param, type Stmt, type Type,
} from '@kitchen-suite/recipe-core';
import { indentOf } from './text.ts';
import { lineAt, spanOf, textOf, type State } from './state.ts';

/** The colour of a type, by name. */
export type TypeColour = 'num' | 'int' | 'bool' | 'text' | 'vec' | 'actor' | 'enum' | 'none';
export interface Pin { colour: TypeColour; /** A list or dictionary. */ many?: true; /** Where a value comes from: matches `use` of the pieces that read it. */ key?: string; /** What that value is called. */ name?: string }
/** A value as text in pieces. `use` marks a name, `colour` is the colour of its type. */
export interface Value { id: string; text: string; pieces: { text: string; use?: string; colour?: TypeColour }[] }
export interface Row {
  /** A pin on the left: this row takes a value. */
  pin?: Pin;
  label?: string;
  /** A word of the language, like event or prop. */
  word?: true;
  /** A name the script declares here, in the colour of its type. */
  name?: { text: string; use?: string; colour: TypeColour };
  /** Plain text behind the name: the items of an enum. */
  rest?: string;
  values?: Value[];
  /** On the right: the wire to what is inside. */
  flow?: { slot: string; label: string };
  /** On the right: a value that others can use. */
  gives?: { name: string; pin: Pin };
  /** On the script's node: what this row declares, so it can be deleted. */
  decl?: string;
  /** A comment above a declaration: a heading on the script's node. */
  heading?: { id: string; text: string };
}
export type NodeKind = 'script' | 'on' | 'fn' | 'var' | 'assign' | 'do' | 'method' | 'if' | 'match' | 'loop' | 'end' | 'emit';
export interface Comment { /** Lines of the text, from 0. */ from: number; to: number; text: string; /** At the end of the line instead of above it. */ trail?: string }
export interface ViewNode {
  id: string;
  kind: NodeKind;
  /** The words of the language in front, like `func` in `func jump`. */
  word: string;
  title: string;
  /** Set for `x += 1`: the title is this value, then `title`. */
  target?: Value;
  sub?: string;
  /** The colour of the variable a node writes to. */
  colour?: TypeColour;
  rows: Row[];
  /** An if can grow. */
  more?: ('elif' | 'else')[];
  slots: { id: string; items: ViewNode[] }[];
  /** Lines of the text, from 0, with everything inside. */
  line: number;
  last: number;
  comment?: Comment;
  /** How many steps, from this one on, its comment is about. Above 1, or with something inside, it is drawn as a box. */
  covers?: number;
  problems: { text: string; error: boolean }[];
}
export interface View { script: ViewNode; roots: ViewNode[] }
export interface ViewOptions { /** Titles as in Unreal's Blueprint. */ blueprint?: boolean }

export const BP_CALL: Record<string, string> = { log: 'Print String', print: 'Print String', find: 'Get Actor with Tag', find_all: 'Get All Actors with Tag', destroy: 'Destroy Actor', set_text: 'Set Text', set_visible: 'Set Actor Hidden In Game', restart_level: 'Open Level', move: 'Add Actor World Offset', look_at: 'Look At', go_to: 'AI Move To', distance_to: 'Get Distance To', nav_path: 'Find Path to Location', rand: 'Random Float in Range', rand_int: 'Random Integer in Range', smooth_to: 'Interp To', dist: 'Distance', has: 'Contains', remove: 'Remove Item', remove_at: 'Remove Index' };
export const BP_EVENT: Record<string, string> = { start: 'Event BeginPlay', tick: 'Event Tick', end: 'Event End Play', press: 'Input Action Pressed', release: 'Input Action Released', overlap: 'Event ActorBeginOverlap', overlap_end: 'Event ActorEndOverlap' };
const words = (s: string): string => { const t = s.replaceAll('_', ' '); return t[0]!.toUpperCase() + t.slice(1); };
export const holderOf = (t: Type | undefined): Holder => (t && isList(t) ? 'list' : t && Object.hasOwn(METHODS, t.t) ? (t.t as Holder) : 'vec2');
const COLOURS: Partial<Record<Type['t'], TypeColour>> = { float: 'num', int: 'int', bool: 'bool', text: 'text', vec2: 'vec', vec3: 'vec', actor: 'actor', enum: 'enum' };

export function pinOf(t: Type | undefined, key?: string, name?: string): Pin {
  let many = false;
  while (t && (t.t === 'optional' || isList(t) || t.t === 'dictionary')) { if (t.t !== 'optional') many = true; t = t.t === 'optional' ? t.of : isList(t) ? t.item : t.value; }
  return { colour: (t && COLOURS[t.t]) ?? 'none', ...(many ? { many } : {}), ...(key ? { key } : {}), ...(name ? { name } : {}) };
}

type Step = Stmt | (Decl & { kind: 'on' | 'fn' });
type Commented = Node & { lead?: string[]; trail?: string };

/** The comment of a node: the # lines right above it, or the one at the end of its line. */
export function commentOf(s: State, n: Commented): Comment | undefined {
  if (!n.lead?.some(Boolean) && !n.trail) return undefined;
  const ls = s.source.split('\n'), at = spanOf(s, n).line - 1;
  if (!n.lead?.some(Boolean)) return { trail: n.trail!, from: at, to: at, text: n.trail!.replace(/^#\s*/, '') };
  let to = at - 1; while (to > 0 && !ls[to]!.trim()) to--;
  let from = to; while (from > 0 && ls[from - 1]!.trim().startsWith('#')) from--;
  return { from, to, text: ls.slice(from, to + 1).map((l) => l.trim().replace(/^#\s?/, '')).join('\n') };
}
/** First and last line of a node with everything inside it, from 0. */
export function linesOf(s: State, n: Node): [number, number] {
  let end = 0;
  walk(n, (k) => { end = Math.max(end, spanOf(s, k).end); });
  return [spanOf(s, n).line - 1, lineAt(s.source, end)];
}

export function viewOf(state: State, options: ViewOptions = {}): View {
  const bp = !!options.blueprint, { doc, analysis } = state, script = doc.script, owner = new Map<string, ViewNode>();
  const typeOf = (n: Node): Type | undefined => analysis.types.get(n.id);

  function value(e: Expr): Value {
    const { start, end } = spanOf(state, e), refs: [number, string, string, TypeColour][] = [], flat = (t: string): string => t.replace(/\n\s*/g, ' ');
    walk(e, (n) => { const u = n.kind === 'ref' && analysis.uses.get(n.id); if (u) refs.push([spanOf(state, n).start, u.name, `${u.node}:${u.index ?? ''}`, pinOf(u.type).colour]); });
    const pieces: Value['pieces'] = [];
    let at = start;
    for (const [from, name, use, colour] of refs.sort((a, b) => a[0] - b[0])) {
      if (from < at) continue;
      if (from > at) pieces.push({ text: flat(state.source.slice(at, from)) });
      pieces.push({ text: name, use, colour }); at = from + name.length;
    }
    if (end > at) pieces.push({ text: flat(state.source.slice(at, end)) });
    return { id: e.id, text: flat(state.source.slice(start, end)), pieces };
  }
  const row = (label: string, e: Expr, rest: Partial<Row> = {}): Row => ({ pin: pinOf(typeOf(e)), ...(label ? { label } : {}), values: [value(e)], ...rest });
  const gives = (name: string, t: Type | undefined, key: string): Row => ({ gives: { name, pin: pinOf(t, key, name) } });

  function title(s: Step): [word: string, rest: string] {
    if (bp) switch (s.kind) {
      case 'on': return ['', s.of ? `Event ${words(s.event)} (${words(s.of)})` : BP_EVENT[s.event] ?? `Event ${words(s.event)}`];
      case 'fn': return ['', words(s.name)];
      case 'var': return ['', `Set ${words(s.name)} (new)`];
      case 'assign': return ['', `Set ${words(textOf(state, s.target))}`];
      case 'do': return ['', BP_CALL[s.call.name] ?? words(s.call.name)];
      case 'emit': return ['', `Call ${words(s.event)}`];
      default: return ['', { match: 'Switch', if: 'Branch', each: 'For Each Loop', range: 'For Loop', repeat: 'Repeat Loop', while: 'While Loop', return: 'Return Node', stop: 'Break', skip: 'Continue' }[s.kind]];
    }
    switch (s.kind) {
      case 'on': return ['on', s.of ? `${s.of}.${s.event}` : s.event];
      case 'fn': return [s.word ?? 'func', s.name];
      case 'var': return s.bare ? ['', `${s.name} =`] : ['var', s.name];
      case 'assign': return ['', s.op];
      case 'do': return ['', s.call.name];
      case 'emit': return ['emit', s.event];
      case 'each': return ['for', s.names.length === 2 && !s.comma ? `${s.names[1]} at ${s.names[0]}` : s.names.join(', ')];
      case 'range': return ['for', s.name];
      case 'repeat': return ['repeat', s.times ? '… times' : ''];
      case 'return': case 'stop': case 'skip': return ['', s.word ?? s.kind];
      default: return ['', s.kind];
    }
  }

  function make(s: Step): ViewNode {
    const [word, name] = title(s), [line, last] = linesOf(state, s), rows: Row[] = [], bodies: { id: string; body: Stmt[] }[] = [];
    const node: ViewNode = { id: s.id, kind: 'do', word, title: name, rows, slots: [], line, last, problems: [] };
    const flow = (label: string, o: { id: string; body: Stmt[] }): Partial<Row> => { bodies.push(o); return { flow: { slot: o.id, label } }; };
    const args = (as: Expr[], ps?: readonly { name: string }[], c?: Expr & { kind: 'call' | 'method' }): void => {
      const j = c?.words && !bp ? joinsOf(c.kind, c.name) : null;
      as.forEach((a, i) => rows.push(row(j ? (i ? j[i - 1] ?? ps?.[i]?.name ?? '' : '') : words(ps?.[i]?.name ?? `value ${i + 1}`).toLowerCase(), a)));
    };
    switch (s.kind) {
      case 'on': {
        const e = s.of ? undefined : findEvent(s.event), used = (i: number): Type | undefined => [...analysis.uses.values()].find((u) => u.node === s.id && u.index === i)?.type;
        node.kind = 'on'; if (s.filter !== undefined) node.sub = `“${s.filter}”`;
        rows.push(flow('', s)); s.args.forEach((a, i) => rows.push(gives(a, e?.args[i]?.type ?? used(i), `${s.id}:${i}`)));
        break;
      }
      case 'fn': { const f = analysis.fns.get(s.name); node.kind = 'fn'; if (bp) node.sub = 'function'; rows.push(flow('', s)); s.params.forEach((p: Param, i) => rows.push(gives(p.name, f?.params[i], `${p.id}:`))); break; }
      case 'var': node.kind = 'var'; node.colour = pinOf(typeOf(s)).colour; rows.push(s.value ? row('', s.value, { gives: { name: '', pin: pinOf(typeOf(s), `${s.id}:`, s.name) } }) : gives(s.name, typeOf(s), `${s.id}:`)); break;
      case 'assign': node.kind = 'assign'; node.colour = pinOf(typeOf(s.target)).colour; if (bp) rows.push(row('', s.target)); else node.target = value(s.target); rows.push(row(bp ? s.op : '', s.value)); break;
      case 'do': {
        const c = s.call;
        if (c.kind === 'method') { node.kind = 'method'; rows.push(row(bp ? 'target' : 'on', c.object)); args(c.args, findMethod(holderOf(typeOf(c.object)), c.name)?.params, c); break; }
        const own = script.body.find((d): d is Decl & { kind: 'fn' } => d.kind === 'fn' && d.name === c.name);
        node.kind = own ? 'fn' : 'do'; args(c.args, own?.params ?? findFunction(c.name)?.params, c);
        break;
      }
      case 'emit': node.kind = 'emit'; args(s.args, script.body.find((d): d is Decl & { kind: 'event' } => d.kind === 'event' && d.name === s.event)?.params); break;
      case 'if':
        node.kind = 'if';
        s.branches.forEach((b, i) => rows.push(row(i ? (bp ? 'else if' : 'elif') : '', b.cond, flow(bp ? 'True' : '', b))));
        if (s.otherwise) rows.push({ ...(bp ? {} : { label: 'else' }), ...flow(bp ? 'False' : '', s.otherwise) });
        node.more = s.otherwise ? ['elif'] : ['elif', 'else'];
        break;
      case 'match':
        node.kind = 'match'; rows.push(row('', s.subject));
        for (const k of s.cases) rows.push({ ...(!bp && k.word ? { label: 'case' } : {}), values: k.values.map(value), ...flow('', k) });
        if (s.otherwise) rows.push({ label: bp ? 'Default' : 'else', ...flow('', s.otherwise) });
        break;
      case 'each': {
        const t = typeOf(s.source), item = t && isList(t) ? t.item : undefined, types = t?.t === 'dictionary' ? [t.key, t.value] : s.names.length > 1 ? [{ t: 'int' } as Type, item] : [item];
        node.kind = 'loop'; rows.push(row(bp ? 'Array' : 'in', s.source, flow(bp ? 'Loop Body' : '', s))); s.names.forEach((n, i) => rows.push(gives(n, types[i], `${s.id}:${i}`)));
        break;
      }
      case 'range':
        node.kind = 'loop'; rows.push(row(bp ? 'First Index' : 'in', s.from, flow(bp ? 'Loop Body' : '', s)), row(bp ? 'Last Index' : 'to', s.to));
        if (s.step) rows.push(row('step', s.step));
        rows.push(gives(s.name, { t: 'int' }, `${s.id}:`));
        break;
      case 'repeat': node.kind = 'loop'; rows.push(row('', s.count, flow(bp ? 'Loop Body' : '', s))); break;
      case 'while': node.kind = 'loop'; rows.push(row('', s.cond, flow(bp ? 'Loop Body' : '', s))); break;
      case 'return': node.kind = 'end'; if (s.value) rows.push(row('', s.value)); break;
      default: node.kind = 'end';
    }
    walk(s, (n) => { owner.set(n.id, node); });
    node.slots = bodies.map((b) => ({ id: b.id, items: column(b.body) }));
    return node;
  }
  /** A comment is about its paragraph: every step until the next empty line or comment. */
  function column(body: Step[]): ViewNode[] {
    const items = body.map(make);
    items.forEach((v, i) => {
      const c = commentOf(state, body[i]!); if (!c) return;
      v.comment = c; v.covers = 1;
      if (!c.trail) while (items[i + v.covers] && !(body[i + v.covers] as Commented).lead?.length) v.covers++;
    });
    return items;
  }

  const shared = script.body.filter((d): d is Exclude<Decl, { kind: 'on' | 'fn' }> => d.kind !== 'on' && d.kind !== 'fn');
  const top: ViewNode = { id: script.id, kind: 'script', word: bp ? '' : 'script', title: bp ? 'Variables' : script.name, rows: [], slots: [], line: 0, last: 0, problems: [] };
  for (const d of shared) {
    const c = (d as Commented).lead?.some(Boolean) ? commentOf(state, d) : undefined;
    if (c) top.rows.push({ heading: { id: d.id, text: c.text } });
    if (d.kind === 'event') top.rows.push({ decl: d.id, label: 'event', word: true, name: { text: d.name, colour: 'none' } });
    else if (d.kind === 'enum') top.rows.push({ decl: d.id, label: 'enum', word: true, name: { text: d.name, colour: 'enum' }, rest: d.items.join(', ') });
    else top.rows.push({ decl: d.id, label: d.kind, word: true, name: { text: d.name, use: `${d.id}:`, colour: pinOf(typeOf(d)).colour }, ...(d.value ? { values: [value(d.value)] } : {}), gives: { name: '', pin: pinOf(typeOf(d), `${d.id}:`, d.name) } });
  }
  const roots = script.body.filter((d): d is Decl & { kind: 'on' | 'fn' } => d.kind === 'on' || d.kind === 'fn').flatMap((d) => column([d]));
  const own = new Set(shared.map((d) => d.id));
  for (const d of state.diagnostics) {
    const m = messageOf(d), problem = { text: `${m.text} ${m.help ?? ''}`.trim(), error: d.severity === 'error' }, v = d.node ? owner.get(d.node) : undefined;
    // Never used: worth knowing, but not worth a line on the node while somebody is still building.
    if (v && d.id !== 'R4003' && !v.problems.length) v.problems.push(problem);
    else if (d.node && own.has(d.node) && (problem.error || d.id.startsWith('R401'))) top.problems.push(problem);
  }
  return { script: top, roots };
}
export const indentAt = (s: State, line: number): number => indentOf(s.source.split('\n')[line] ?? '');
