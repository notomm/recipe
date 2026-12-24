// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Edits on the nodes. The text is the document: every one of these takes the text and gives the new text.
import { walk, type Node } from '@kitchen-suite/recipe-core';
import { lineAt, nodeOf, spanOf, type State } from './state.ts';
import { indentOf } from './text.ts';
import { commentOf, linesOf } from './view.ts';

/** Where a + stands: after a step, first thing inside something, at the end of the script, or with the variables at its top. */
export type Place = { after: string } | { into: string } | { end: true } | { top: true };

const split = (s: State): string[] => s.source.split('\n');
const lineOf = (s: State, n: Node): number => spanOf(s, n).line - 1;
const indented = (ls: string[], pad: number): string[] => ls.map((x) => (x ? ' '.repeat(pad) + x : x));
/** One empty line is enough. */
const tidy = (ls: string[]): string[] => ls.filter((l, i) => i === ls.length - 1 || l.trim() || i === 0 || ls[i - 1]!.trim());
/** Is this comment about more than the one step? Then it stays when the step goes. */
const block = (s: State, id: string): { body: Node[]; at: number } | null => {
  let hit: { body: Node[]; at: number } | null = null;
  walk(s.doc.script, (n) => { const body = (n as { body?: Node[] }).body, at = body?.findIndex((x) => x.id === id) ?? -1; if (body && at >= 0) hit = { body, at }; });
  return hit;
};
const covers = (s: State, id: string): number => {
  const b = block(s, id); if (!b) return 1;
  let n = 1; while (b.body[b.at + n] && !(b.body[b.at + n] as { lead?: string[] }).lead?.length) n++;
  return n;
};
/** First and last line of a step, with its own comment and everything inside. */
function range(s: State, n: Node): [number, number] {
  const [at, last] = linesOf(s, n), c = commentOf(s, n);
  return [c && !c.trail && covers(s, n.id) === 1 ? c.from : at, last];
}
/** The line and depth of a place. */
export function spot(s: State, at: Place): [line: number, indent: number] {
  const ls = split(s);
  if ('end' in at) return [ls.length - (ls.at(-1) === '' ? 1 : 0), 0];
  if ('top' in at) {
    // Below the variables that are already there, or right under the name of the script.
    const own = s.doc.script.body.filter((d) => d.kind !== 'on' && d.kind !== 'fn'), first = s.doc.script.body.find((d) => d.kind === 'on' || d.kind === 'fn');
    const above = own.filter((d) => !first || spanOf(s, d).start < spanOf(s, first).start).at(-1);
    return [above ? linesOf(s, above)[1] + 1 : lineOf(s, s.doc.script) + 1, 0];
  }
  const n = nodeOf(s, 'after' in at ? at.after : at.into);
  if (!n) return [ls.length, 0];
  if ('after' in at) return [linesOf(s, n)[1] + 1, indentOf(ls[lineOf(s, n)]!)];
  const l = lineOf(s, n);
  return [Math.max(l, lineAt(s.source, spanOf(s, n).end)) + 1, indentOf(ls[l]!) + 4];
}

/** Adds lines at a place. `line` is where the first of them ended up. */
export function insert(s: State, at: Place, text: string): { text: string; line: number } {
  const [l, pad] = spot(s, at), ls = split(s), add = indented(text.split('\n'), pad);
  const own = 'top' in at && s.doc.script.body.some((d) => d.kind !== 'on' && d.kind !== 'fn' && linesOf(s, d)[1] + 1 === l), gap = ('end' in at && !!ls[l - 1]?.trim()) || ('top' in at && !own) ? 1 : 0;
  if (gap) add.unshift('');
  if ('top' in at && ls[l]?.trim()) add.push('');
  ls.splice(l, 0, ...add);
  return { text: ls.join('\n'), line: l + gap };
}
/** Takes out steps that follow each other. */
export function remove(s: State, ids: string[]): string {
  const ns = ids.map((id) => nodeOf(s, id)).filter((n) => n !== undefined), ls = split(s);
  if (!ns.length) return s.source;
  const a = range(s, ns[0]!)[0], b = range(s, ns.at(-1)!)[1];
  ls.splice(a, b - a + 1);
  return tidy(ls).join('\n');
}
/** Moves steps that follow each other. Gives null when they cannot go there, for example into themselves. */
export function move(s: State, ids: string[], at: Place): string | null {
  const ns = ids.map((id) => nodeOf(s, id)).filter((n) => n !== undefined), first = ns[0];
  if (!first || 'end' in at || 'top' in at || first.kind === 'on' || first.kind === 'fn') return null;
  const goal = 'after' in at ? at.after : at.into;
  let inside = false;
  for (const n of ns) walk(n, (k) => { if (k.id === goal) inside = true; });
  if (inside) return null;
  const c = commentOf(s, first), whole = !!c && !c.trail && covers(s, first.id) === ns.length, a = whole ? c.from : range(s, first)[0], b = range(s, ns.at(-1)!)[1];
  const ls = split(s), own = indentOf(ls[lineOf(s, first)]!), [to, pad] = spot(s, at);
  const cut = ls.splice(a, b - a + 1).map((x) => (x.trim() ? ' '.repeat(Math.max(0, indentOf(x) - own + pad)) + x.trimStart() : ''));
  const l = to > b ? to - (b - a + 1) : to;
  // An empty line below keeps the next steps out of a comment that is not about them.
  if ((ns.length > 1 || c) && ls[l]?.trim() && !ls[l]!.trim().startsWith('#') && indentOf(ls[l]!) === pad) cut.push('');
  ls.splice(l, 0, ...cut);
  return tidy(ls).join('\n');
}
/** Steps that follow each other as text of their own, for copying. */
export function copy(s: State, ids: string[]): string {
  const ns = ids.map((id) => nodeOf(s, id)).filter((n) => n !== undefined); if (!ns.length) return '';
  const ls = split(s).slice(range(s, ns[0]!)[0], range(s, ns.at(-1)!)[1] + 1), own = indentOf(split(s)[lineOf(s, ns[0]!)]!);
  return ls.map((l) => (l.trim() ? ' '.repeat(Math.max(0, indentOf(l) - own)) + l.trimStart() : '')).join('\n');
}
/** Writes another value into a field. */
export function setValue(s: State, id: string, text: string): string {
  const n = nodeOf(s, id); if (!n) return s.source;
  const { start, end } = spanOf(s, n);
  return s.source.slice(0, start) + text.trim() + s.source.slice(end);
}
/** Gives an if another branch. */
export function grow(s: State, id: string, what: 'elif' | 'else'): string {
  const n = nodeOf(s, id); if (n?.kind !== 'if') return s.source;
  const ls = split(s), own = ' '.repeat(indentOf(ls[lineOf(s, n)]!));
  ls.splice(what === 'elif' && n.otherwise ? lineOf(s, n.otherwise) : linesOf(s, n)[1] + 1, 0, own + (what === 'elif' ? 'elif true' : 'else'));
  return ls.join('\n');
}
/** Puts a new comment over steps that follow each other. */
export function addComment(s: State, ids: string[], text = 'Comment'): string {
  const n = nodeOf(s, ids[0]!), b = n && block(s, n.id); if (!n || !b) return s.source;
  const ls = split(s), next = b.body[b.at + ids.length], at = lineOf(s, n), pad = ' '.repeat(indentOf(ls[at]!)), had = !!commentOf(s, n) && !commentOf(s, n)!.trail;
  if (next && !(next as { lead?: string[] }).lead?.length) ls.splice(range(s, next)[0], 0, '');
  ls.splice(at, 0, ...(!had && b.at && ls[at - 1]?.trim() ? [''] : []), `${pad}# ${text}`);
  return ls.join('\n');
}
/** Changes the comment of a node. Without text, the comment goes. */
export function setComment(s: State, id: string, text: string): string {
  const n = nodeOf(s, id), c = n && commentOf(s, n); if (!c) return s.source;
  const ls = split(s), pad = ' '.repeat(indentOf(ls[c.from]!)), t = text.trim();
  if (c.trail) { const l = ls[c.from]!; ls[c.from] = `${l.slice(0, l.lastIndexOf(c.trail)).trimEnd()}${t ? `  # ${t.replace(/\n/g, ' ')}` : ''}`; }
  else ls.splice(c.from, c.to - c.from + 1, ...(t ? t.split('\n').map((l) => `${pad}# ${l}`.trimEnd()) : []));
  return ls.join('\n');
}
