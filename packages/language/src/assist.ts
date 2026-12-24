// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Help while writing: suggestions, the inputs of a call, what a name means, and where it was made.
import {
  CONSTANTS, EVENTS, findEvent, findFunction, findMember, findMethod, FUNCTIONS, isList, MEMBERS, METHODS, signatureText, sigTypeText, typeText, walk,
  type Builtin, type Holder, type Node, type Scripts, type Span, type SymbolInfo, type Type,
} from '@kitchen-suite/recipe-core';
import { nodeOf, spanOf, type State } from './state.ts';
import { callAround, indentOf, insideText, wantsType } from './text.ts';
import { holderOf } from './view.ts';

export type ChoiceKind = 'word' | 'function' | 'variable' | 'constant' | 'type' | 'event' | 'member' | 'line';
export interface Choice {
  /** What is written. One that ends in ( wants a closing bracket behind the cursor, one that ends in " a second quote. */
  text: string;
  about: string;
  /** How many letters before the cursor it replaces. */
  replaces: number;
  kind: ChoiceKind;
}
/** Where the text goes: `top` for a line at the edge of the script, `line` for a step, `value` for a value. */
export type Mode = 'top' | 'line' | 'value';

/** Blueprint names that find the Recipe line. */
const KNOWN_AS: [string, string][] = [['Branch', 'if '], ['Is Valid', 'if x != none'], ['For Each Loop', 'for item in '], ['For Loop', 'for i in 1 to '], ['While Loop', 'while '], ['Switch on Enum', 'match '], ['Break', 'stop'], ['Continue', 'skip'], ['Print String', 'print('], ['Get Actor with Tag', 'var foe = find("'], ['Get All Actors with Tag', 'for foe in find_all("'], ['Destroy Actor', 'destroy('], ['Set Actor Location', 'self.pos = '], ['Add Actor World Offset', 'move('], ['Find Look at Rotation', 'look_at('], ['AI Move To', 'go_to('], ['Set Variable', 'var ']];
const LINE: [string, string][] = [['if ', 'Do something only when…'], ['for item in ', 'Go through a list'], ['for i in 1 to ', 'Count'], ['repeat 3 times', 'Do it several times'], ['while ', 'As long as…'], ['match ', 'One of several cases'], ['go_to(', 'Walk there, around obstacles'], ['return', 'Leave here'], ['stop', 'Leave the loop'], ['skip', 'Next round of the loop'], ['print(', 'Write to the output']];
const TYPES: [string, string][] = [['int', 'whole number'], ['float', 'number with decimals'], ['bool', 'true or false'], ['text', 'words'], ['vec2', 'two numbers'], ['vec3', 'a place or direction'], ['actor', 'something in the level'], ['list of ', 'counts from 1'], ['array of ', 'counts from 0'], ['dictionary(', 'keys and values']];
const TOP: [string, string][] = [['prop name = ', 'A value to set in the engine\'s editor'], ['var name = ', 'New variable'], ['const NAME = ', 'A value that never changes'], ['enum Name = ', 'One of several names'], ['event name(', 'Something others can listen to']];

type Raw = [text: string, about: string, kind: ChoiceKind];
const kinds: Partial<Record<SymbolInfo['kind'], ChoiceKind>> = { fn: 'function', const: 'constant', enum: 'type', event: 'event' };
const settings = (list: [string, string][], kind: ChoiceKind): Raw[] => list.map(([t, a]) => [t, a, kind]);

export interface ChoiceOptions {
  /** In a text editor, where whole lines are written. Otherwise in a field of a node, where Blueprint names help too. */
  text?: boolean;
  scripts?: Scripts;
  /** Asked for with Ctrl+Space: then everything that fits is listed. */
  asked?: boolean;
}
/** What could be meant by the text before the cursor, which is one line without its indentation. */
export function choices(state: State, before: string, mode: Mode, options: ChoiceOptions = {}): Choice[] {
  const { analysis, doc } = state, m = /([\w.]*)$/.exec(before)![1]!, w = m.split('.').pop()!, member = m.includes('.'), short = !!options.text;
  const names = new Map([...analysis.uses.values()].filter((u) => ['param', 'loop', 'local'].includes(u.kind)).map((u) => [u.name, u.type]));
  const own = [...analysis.symbols.values()], start = before.trim() === w;
  let all: Raw[] = [];
  const heard = /^on (\w+)\.\w*$/.exec(before);
  if (/^emit \w*$/.test(before)) all = own.filter((x) => x.kind === 'event').map((x): Raw => [`${x.name}(`, 'Your event', 'event']); else
  if (heard) {
    all = [...(options.scripts?.get(heard[1]!)?.events ?? [])].map(([name, ps]) => [`${name}(${ps.map((p) => p.name).join(', ')})`, `Event of ${heard[1]}`, 'event']);
  } else if (wantsType(before)) all = [...settings(TYPES, 'type'), ...own.filter((x) => x.kind === 'enum').map((x): Raw => [x.name, 'enum', 'type'])];
  else if (mode === 'top' && (!before.includes(' ') || /^on \w*$/.test(before))) all = [
    ...[...EVENTS.values()].map((e): Raw => [`on ${e.name}${e.filter ? ' "' : e.args.length ? `(${e.args.map((a) => a.name).join(', ')})` : ''}`, e.doc, 'event']),
    ...(before.startsWith('on ') ? [...(options.scripts?.values() ?? [])].filter((s) => s.events.size).map((s): Raw => [`on ${s.name}.`, `Listen to ${s.name}`, 'event']) : []),
    ['func ', 'New function', 'word'], ...(short ? settings(TOP, 'word') : [])];
  else if (member) {
    const base = m.split('.')[0]!, en = doc.script.body.find((d) => d.kind === 'enum' && d.name === base);
    const known: Type | undefined = base === 'self' ? { t: 'actor' } : own.find((x) => x.name === base)?.type ?? [...analysis.uses.values()].find((u) => u.name === base)?.type, t = known?.t === 'optional' ? known.of : known;
    const h = t && (isList(t) || Object.hasOwn(METHODS, t.t)) ? holderOf(t) : null;
    all = en?.kind === 'enum' ? en.items.map((i) => [i, en.name, 'constant']) : h ? [...[...MEMBERS[h].values()].map((x): Raw => [x.name, x.doc, 'member']), ...[...METHODS[h].values()].map((x): Raw => [`${x.name}(`, x.doc, 'function'])] : [];
  } else if (w || mode === 'line') all = [
    ...(mode === 'line' && start ? [...settings(LINE, 'line'), ...(short ? settings([['else', 'Otherwise'], ['elif ', 'Otherwise, when…'], ['var ', 'New variable']], 'word') : []), ...own.filter((x) => x.kind === 'event').map((x): Raw => [`emit ${x.name}(`, 'Send this event', 'event'])] : []),
    ...own.filter((x) => x.kind !== 'event').map((x): Raw => [x.kind === 'fn' ? `${x.name}(` : x.name, x.kind === 'fn' ? 'function' : typeText(x.type), kinds[x.kind] ?? 'variable']),
    ...[...names].map(([n, t]): Raw => [n, typeText(t), 'variable']),
    ...(w ? [...[...FUNCTIONS.values()].map((b): Raw => [`${b.name}(`, signatureText(b), 'function']), ...[...CONSTANTS.values()].map((c): Raw => [c.name, c.doc, 'constant']), ...settings([['none', 'nothing there'], ['self', 'this actor'], ['true', 'yes'], ['false', 'no']], 'constant')] : [])];
  const typed = before.trim().toLowerCase(), blueprint = !short && mode === 'line' && typed.length > 1 ? KNOWN_AS.filter(([n]) => n.toLowerCase().includes(typed)) : [];
  const line = mode === 'top' && !member && !wantsType(before) && all[0]?.[0].startsWith('on '), size = line ? before.trimStart().length : w.length, q = (line ? before.trimStart() : w).toLowerCase();
  const seen = new Set<string>(), out: Choice[] = [];
  for (const [text, about, kind] of all) {
    const t = text.toLowerCase();
    if (!t.startsWith(q) && !(mode === 'top' && !short && t.includes(before.toLowerCase()))) continue;
    // A word that is whole already needs no help, and longer ones with the same start would only be in the way.
    if (!options.asked && t.replace(/[( ]+$/, '') === q) return [];
    if (text.trim() === w || seen.has(text)) continue;
    seen.add(text); out.push({ text, about, kind, replaces: size });
  }
  for (const [n, text] of blueprint) if (!text.startsWith(before)) out.push({ text, about: `Blueprint: ${n}`, kind: 'line', replaces: before.length });
  return out;
}
/** Suggestions for the cursor in a whole text. Nothing where they would only be in the way: inside texts, while naming something new. */
export function choicesAt(state: State, source: string, pos: number, options: ChoiceOptions = {}): Choice[] {
  const line = source.slice(source.lastIndexOf('\n', pos - 1) + 1, pos), next = source[pos] ?? '', word = /[\w.]*$/.exec(line)![0];
  if (insideText(line) || /\w/.test(next) || /^\s*(script|var|const|prop|enum|event|func|fn|recp|for)\s+\w*$/.test(line)) return [];
  if (!options.asked && !/^[A-Za-z_]/.test(word) && !/^on $/.test(line) && !wantsType(line)) return [];
  // One letter fits too much to be a help. After a dot the list is short, so there one is enough.
  if (!options.asked && word.length === 1 && !wantsType(line) && !/^on /.test(line)) return [];
  const found = choices(state, line.trimStart(), indentOf(line) === 0 && (/^\S*$|^on [\w.]*$/.test(line)) && (!word.includes('.') || /^on /.test(line)) ? 'top' : 'line', { ...options, text: true });
  return options.asked ? found : found.slice(0, 8);
}

export interface CallHelp { name: string; inputs: string[]; /** The input the cursor is in. */ at: number; about: string }
/** The inputs of the call around the cursor. `before` is the line up to there. */
export function callHelp(state: State, before: string): CallHelp | null {
  const c = callAround(before); if (!c) return null;
  const own = state.doc.script.body.find((d) => (d.kind === 'fn' || d.kind === 'event') && d.name === c.name);
  if (own?.kind === 'fn' || own?.kind === 'event') return own.params.length ? { name: c.name, inputs: own.params.map((p) => { const t = state.analysis.types.get(p.id) ?? (own.kind === 'fn' ? state.analysis.fns.get(own.name)?.params[own.params.indexOf(p)] : undefined); return t && t.t !== 'unknown' ? `${p.name}: ${typeText(t)}` : p.name; }), at: Math.min(c.arg, own.params.length - 1), about: noteOf(own) } : null;
  const f = findFunction(c.name) ?? (Object.keys(METHODS) as Holder[]).map((h) => findMethod(h, c.name)).find(Boolean);
  return f?.params.length ? { name: c.name, inputs: f.params.map((p) => `${p.name}: ${sigTypeText(p.type)}`), at: Math.min(c.arg, f.params.length - 1), about: f.doc } : null;
}

const noteOf = (n: { lead?: string[]; trail?: string }): string => [...(n.lead ?? []), n.trail ?? ''].filter(Boolean).map((l) => l.replace(/^#+\s*/, '')).join('\n');
/** The word at a position. */
function wordAt(source: string, pos: number): { text: string; start: number; end: number } | null {
  let a = pos, b = pos;
  while (a > 0 && /\w/.test(source[a - 1]!)) a--;
  while (b < source.length && /\w/.test(source[b]!)) b++;
  return a < b ? { text: source.slice(a, b), start: a, end: b } : null;
}
/** The smallest node around a position. */
function nodeAt(s: State, pos: number): Node | null {
  let hit: Node | null = null, size = Infinity;
  walk(s.doc.script, (n) => { const p = s.spans.get(n.id)?.span; if (p && p.start <= pos && pos <= p.end && p.end - p.start <= size) { hit = n; size = p.end - p.start; } });
  return hit;
}

export interface Hover { start: number; end: number; /** The first line, as code. */ code: string; about: string }
/** What the name under the pointer is. */
export function hoverAt(s: State, pos: number, scripts?: Scripts): Hover | null {
  const w = wordAt(s.source, pos), n = w && nodeAt(s, w.start); if (!w || !n) return null;
  const line = s.source.slice(s.source.lastIndexOf('\n', w.start - 1) + 1, w.start);
  if (insideText(line)) return null;
  const say = (code: string, about: string): Hover => ({ start: w.start, end: w.end, code, about });
  const built = (b: Builtin): Hover => say(signatureText(b), b.doc);
  // self.pos, foe.has_tag(…)
  if (/\.\s*$/.test(line)) {
    let found: Hover | null = null;
    walk(s.doc.script, (k) => {
      if ((k.kind !== 'member' && k.kind !== 'method') || k.name !== w.text || spanOf(s, k.object).end > w.start || spanOf(s, k).start > w.start || spanOf(s, k).end < w.end || spanOf(s, k.object).end + 2 < w.start) return;
      const t = s.analysis.types.get(k.object.id), h = holderOf(t?.t === 'optional' ? t.of : t);
      if (k.kind === 'method') { const b = findMethod(h, k.name); if (b) found = built(b); } else { const m = findMember(h, k.name); found = m ? say(`.${m.name}: ${sigTypeText(m.type)}`, m.doc) : say(`${s.source.slice(spanOf(s, k.object).start, w.end)}`, ''); }
    });
    if (found) return found;
  }
  const on = /^\s*on\s+(?:(\w+)\.)?$/.exec(line);
  if (on) {
    if (on[1]) { const ps = scripts?.get(on[1])?.events.get(w.text); return say(`event ${on[1]}.${w.text}(${ps?.map((p) => `${p.name}: ${typeText(p.type)}`).join(', ') ?? ''})`, `Runs when any ${on[1]} sends this event. One more name at the end is the actor that sent it.`); }
    const e = findEvent(w.text); if (e) return say(`on ${e.name}${e.filter ? ' "action"' : ''}${e.args.length ? `(${e.args.map((a) => `${a.name}: ${typeText(a.type)}`).join(', ')})` : ''}`, e.doc);
  }
  const u = s.analysis.uses.get(n.id), sym = u?.name === w.text ? u : s.analysis.symbols.get(w.text) ?? [...s.analysis.uses.values()].find((x) => x.name === w.text && (x.node === n.id || spanOf(s, nodeOf(s, x.node) ?? n).start <= w.start));
  if (sym && !(findFunction(w.text) && s.source[w.end] === '(' && sym.kind !== 'fn')) {
    const d = nodeOf(s, sym.node), about = d ? noteOf(d as { lead?: string[]; trail?: string }) : '';
    if (d?.kind === 'fn') { const f = s.analysis.fns.get(d.name)!; return say(`${d.word ?? 'func'} ${d.name}(${d.params.map((p, i) => `${p.name}: ${typeText(f.params[i]!)}`).join(', ')})${f.returns.t === 'nothing' ? '' : ` -> ${typeText(f.returns)}`}`, about); }
    if (d?.kind === 'event') return say(`event ${d.name}(${d.params.map((p) => `${p.name}: ${typeText(s.analysis.types.get(p.id) ?? { t: 'unknown' })}`).join(', ')})`, about);
    if (d?.kind === 'enum') return say(`enum ${d.name} = ${d.items.join(', ')}`, about);
    return say(`${sym.kind === 'local' ? 'var' : sym.kind === 'param' ? 'input' : sym.kind === 'loop' ? 'for' : sym.kind} ${sym.name}: ${typeText(sym.type)}`, sym.kind === 'local' || sym.kind === 'loop' ? '' : about);
  }
  const b = findFunction(w.text); if (b && s.source[w.end] === '(') return built(b);
  const c = CONSTANTS.get(w.text); return c ? say(`${c.name}: ${typeText(c.type)}`, c.doc) : null;
}

/** Where the name under the cursor was made. For an event of another script: which one, and the event. */
export function definitionAt(s: State, pos: number): Span | { script: string; event: string } | null {
  const w = wordAt(s.source, pos), n = w && nodeAt(s, w.start); if (!w || !n) return null;
  const line = s.source.slice(s.source.lastIndexOf('\n', w.start - 1) + 1), on = /^\s*on\s+(\w+)\.(\w+)/.exec(line);
  if (on && (on[1] === w.text || on[2] === w.text)) return { script: on[1]!, event: on[2]! };
  const base = /\.\s*$/.test(s.source.slice(0, w.start)), u = s.analysis.uses.get(n.id);
  // State.Idle: the item is written where the enum is.
  const sym = u?.name === w.text ? u : base ? null : s.analysis.symbols.get(w.text) ?? null;
  const owner = sym ? s.spans.get(sym.node) : null;
  if (owner && sym) {
    const d = nodeOf(s, sym.node), from = owner.name?.start ?? owner.span.start, at = d?.kind === 'on' || d?.kind === 'each' ? s.source.slice(owner.span.start).search(new RegExp(`\\b${sym.name}\\b`)) : -1;
    const start = at >= 0 ? owner.span.start + at : from, before = s.source.slice(0, start);
    return { start, end: start + sym.name.length, line: before.split('\n').length, col: start - before.lastIndexOf('\n') };
  }
  return null;
}
