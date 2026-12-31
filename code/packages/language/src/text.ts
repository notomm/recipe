// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// What a text editor for Recipe needs besides the compiler: colours, indentation and brackets. Plain functions on text, without
// a page, so that every editor behaves the same.
import { CONSTANTS, findFunction } from '@kitchen-suite/recipe-core';

/** What a piece of text is. '' is anything else. */
export type Tint = '' | 'com' | 'str' | 'num' | 'fun' | 'typ' | 'mem' | 'dec' | 'ctl';
export type Piece = [Tint, string];

const DECLARE = new Set(['script', 'const', 'prop', 'var', 'enum', 'event', 'func', 'fn', 'recp', 'on']);
const CONTROL = new Set(['if', 'elif', 'else', 'match', 'case', 'for', 'in', 'repeat', 'while', 'stop', 'break', 'skip', 'continue', 'return', 'leave', 'emit', 'and', 'or', 'not']);
/** Small words that are only words between values; they can be names as well. */
const SMALL = new Set(['to', 'by', 'at', 'from', 'of', 'step', 'times', 'around', 'within', 'speed']);
const TYPES = new Set(['float', 'decimal', 'int', 'whole', 'bool', 'text', 'vec2', 'vec3', 'actor', 'list', 'array', 'dictionary', 'table']);
const VALUES = new Set(['true', 'false', 'none', 'null', 'self']);

/** The end of the text that starts with a quote at `i`. Quotes inside {…} belong to the value in there. */
function endOfText(line: string, i: number): number {
  let depth = 0;
  for (let k = i + 1; k < line.length; k++) {
    const c = line[k];
    if (c === '\\') k++;
    else if (c === '{') depth++;
    else if (c === '}' && depth) depth--;
    else if (c === '"') { if (!depth) return k + 1; k = endOfText(line, k) - 1; }
  }
  return line.length;
}

/** Cuts one line into [class, text] pieces. Joined together they are the line again. */
export function pieces(line: string, enums: ReadonlySet<string> = new Set()): Piece[] {
  const out: Piece[] = [], put = (c: Tint, t: string): void => { if (t) out.push([c, t]); };
  let i = 0, before = '', word = '', was = '';
  while (i < line.length) {
    const rest = line.slice(i), c = line[i]!;
    if (c === '#') { put('com', rest); break; }
    if (c === '"') {
      const end = endOfText(line, i);
      let from = i;
      for (let k = i + 1; k < end; k++) {
        if (line[k] === '\\') { k++; continue; }
        if (line[k] !== '{') continue;
        let depth = 1, e = k + 1;
        while (e < end && depth) { if (line[e] === '"') { e = endOfText(line, e); continue; } if (line[e] === '{') depth++; else if (line[e] === '}') depth--; if (depth) e++; }
        put('str', line.slice(from, k + 1)); out.push(...pieces(line.slice(k + 1, e), enums)); from = e; k = e - 1;
      }
      put('str', line.slice(from, end)); i = end; before = '"'; word = ''; continue;
    }
    const m = /^(?:\s+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?|[A-Za-z_]\w*)/.exec(rest);
    if (!m) { put('', c); before = c; i++; continue; }
    const t = m[0], after = rest.slice(t.length);
    if (/^\s/.test(t)) { put('', t); i += t.length; continue; }
    let k: Tint = '';
    if (/^\d/.test(t)) k = 'num';
    else if (/^\s*on\s+\w+\.\w*$/.test(line.slice(0, i + t.length))) k = 'fun';
    else if (/^\s*on\s+$/.test(line.slice(0, i)) && after.startsWith('.')) k = 'typ';
    else if (before === '.') k = after.startsWith('(') ? 'fun' : enums.has(word) ? 'num' : 'mem';
    else if (['dec', 'ctl'].includes(was) && ['func', 'fn', 'recp', 'on', 'event', 'emit'].includes(word) && !/^\s*[=:.]/.test(after)) k = 'fun';
    else if (was === 'dec' && (word === 'script' || word === 'enum')) k = 'typ';
    else if (!before && DECLARE.has(t) && !/^\s*[=:.(]/.test(after)) k = 'dec';
    else if (CONTROL.has(t)) k = 'ctl';
    else if (VALUES.has(t) || CONSTANTS.has(t)) k = 'num';
    else if (TYPES.has(t) && (before === ':' || before === '>' || after.startsWith('(') || ['of', 'to'].includes(word) || /^\s+of\s/.test(after))) k = 'typ';
    else if (enums.has(t)) k = 'typ';
    else if (after.startsWith('(')) k = 'fun';
    else if (SMALL.has(t) && before && /^\s*[^\s=:.,)]|^\s+$/.test(after)) k = 'ctl';
    put(k, t); i += t.length; before = 'a'; word = t; was = k;
  }
  return out;
}

export const indentOf = (l: string): number => /^ */.exec(l)![0].length;
/** The code of a line without its comment. */
const codeOf = (line: string): string => pieces(line).filter(([c]) => c !== 'com').map(([, t]) => t).join('').trimEnd();
/** Brackets still open at the end of this text, not counting those in texts and comments. */
export function openBrackets(text: string): string[] {
  const open: string[] = [];
  for (const l of text.split('\n')) for (const [c, t] of pieces(l)) if (!c) { if ('(['.includes(t)) open.push(t); else if (')]'.includes(t)) open.pop(); }
  return open;
}
export const insideText = (line: string): boolean => { const p = pieces(line).at(-1); return !!p && (p[0] === 'com' || (p[0] === 'str' && (p[1].length === 1 || !p[1].endsWith('"') || /(^|[^\\])\\"$/.test(p[1])))); };

/** What Enter writes: a new line at the right depth, and what has to follow the cursor. */
export function newLine(before: string, after: string): { text: string; back: number } {
  const lines = before.split('\n'), line = lines.at(-1)!, code = codeOf(line), own = indentOf(line), pad = (n: number): string => ' '.repeat(Math.max(0, n));
  if (insideText(line) && pieces(line).at(-1)![0] === 'str') return { text: `\n${pad(own)}`, back: 0 };
  if (openBrackets(before).length) {
    if (/[([]$/.test(code)) return /^[)\]]/.test(after) ? { text: `\n${pad(own + 4)}\n${pad(own)}`, back: own + 1 } : { text: `\n${pad(own + 4)}`, back: 0 };
    return { text: `\n${pad(own)}`, back: 0 };
  }
  if (!code.trim()) return { text: `\n${pad(own)}`, back: 0 };
  if (opensBlock(lines)) return { text: `\n${pad(own + 4)}`, back: 0 };
  // Nothing can follow these in the same block.
  if (/^\s*(return|leave|stop|break|skip|continue)\b/.test(code)) return { text: `\n${pad(own - 4)}`, back: 0 };
  // The last line of a call written over several lines: back to where the call started.
  let k = lines.length; while (k > 1 && openBrackets(lines.slice(0, k - 1).join('\n')).length) k--;
  return { text: `\n${pad(indentOf(lines[k - 1]!))}`, back: 0 };
}
function opensBlock(lines: string[]): boolean {
  const code = codeOf(lines.at(-1)!), first = /^\s*(\w+)/.exec(code)?.[1] ?? '', own = indentOf(lines.at(-1)!);
  if (['if', 'elif', 'else', 'for', 'while', 'repeat', 'match', 'func', 'fn', 'recp', 'on'].includes(first) && !/^\s*\w+\s*(=|\.|:\s*\S)/.test(code)) return true;
  // The answers of a match.
  for (let i = lines.length - 2; i >= 0; i--) { const l = lines[i]!; if (l.trim() && !l.trim().startsWith('#') && indentOf(l) < own) return /^\s*match\b/.test(l); }
  return false;
}
/** `else` and `elif` belong under their if. Gives how many spaces the line is too deep. */
export function tooDeep(lines: string[]): number {
  const line = lines.at(-1)!, own = indentOf(line);
  if (!/^ +(else|elif)$/.test(line)) return 0;
  for (let i = lines.length - 2; i >= 0; i--) {
    const l = lines[i]!, d = indentOf(l); if (!l.trim() || d > own) continue;
    if (d === own) { if (/^\s*(if|elif)\b/.test(l)) return 0; continue; }
    return /^\s*(if|elif)\b/.test(l) ? own - d : 0;
  }
  return 0;
}
/** Is this a place for a type: `var x: `, `recp jump(high: `, `-> `? Not after the colon that ends a line like `if a:` or `recp jump():`. */
export function wantsType(before: string): boolean {
  const m = /(:|->)\s*(?:(?:list|array)\s+of\s+)*(\w*)$/.exec(before); if (!m) return false;
  const head = before.slice(0, m.index), first = /^\s*(\w+)/.exec(head)?.[1] ?? '';
  if (['func', 'fn', 'recp', 'event'].includes(first)) return m[1] === '->' || (openBrackets(head).length > 0 && /[(,]\s*\w+\s*$/.test(head));
  if (m[1] === '->') return false;
  if (/^\s*(prop|var|const)\s+\w+\s*$/.test(head)) return true;
  return /^\s*\w+\s*$/.test(head) && !CONTROL.has(first) && !DECLARE.has(first) && m[2] !== ''; // x: int, without var: only once a letter is there
}
/** The call around the cursor: its name, and which input the cursor is in. */
export function callAround(line: string): { name: string; arg: number } | null {
  const open: { name: string; arg: number }[] = [];
  let name = '';
  for (const [c, t] of pieces(line)) {
    if (c === 'str') { name = ''; continue; }
    if (t === '(' || t === '[') { open.push({ name: t === '(' ? name : '', arg: 0 }); name = ''; } else if (t === ')' || t === ']') { open.pop(); name = ''; } else if (open.length && (t === ',' || (c === 'ctl' && SMALL.has(t) && t !== 'of' && t !== 'speed' && findFunction(open.at(-1)!.name)))) { open.at(-1)!.arg++; name = ''; } else if (t.trim()) name = t;
  }
  return open.at(-1)?.name ? open.at(-1)! : null;
}
