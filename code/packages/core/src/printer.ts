// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Tree to text. This is the formatter: a tree has exactly one spelling, and reading that spelling gives the same tree back.
import type { BinaryOp, Expr, Node, Otherwise, Param, Script, Stmt, TypeRef } from './ast.ts';
import { joinsOf } from './builtins.ts';
import { needsParens } from './precedence.ts';
import { typeText } from './types.ts';

const INDENT = '    ';

export function printScript(script: Script): string {
  const out: string[] = [...(script.lead ?? [])];
  out.push(`script ${script.name}${trail(script)}`);
  for (const d of script.body) printLine(d, 0, out);
  out.push(...(script.tail ?? []));
  return out.map((l) => l.trimEnd()).join('\n') + '\n';
}

const trail = (n: Node): string => (n.trail ? `  ${n.trail}` : '');
const colon = (n: { colon?: true }): string => (n.colon ? ':' : '');
const pad = (level: number, line: string): string => (line ? INDENT.repeat(level) + line : '');
export const printType = (t: TypeRef): string => typeText(t);
const typed = (n: { name: string; type?: TypeRef }): string => (n.type ? `${n.name}: ${printType(n.type)}` : n.name);

function printLine(n: Stmt | Script['body'][number], level: number, out: string[]): void {
  for (const l of n.lead ?? []) out.push(pad(level, l));
  const line = (text: string): void => { out.push(pad(level, text) + trail(n)); };
  const e = (x: Expr): string => printExpr(x, level);
  /** What is stored somewhere: a comparison gets brackets there, so one line never has two bare =. */
  const stored = (parent: Node, x: Expr): string => child(parent, 'value', x, level);
  const value = (x: Node & { value?: Expr }): string => (x.value ? ` = ${stored(x, x.value)}` : '');
  const params = (ps: Param[]): string => `(${ps.map((p) => typed(p) + value(p)).join(', ')})`;
  switch (n.kind) {
    case 'const': return line(`const ${typed(n)}${value(n)}`);
    case 'prop': return line(`prop ${typed(n)}${value(n)}${n.min && n.max ? ` in ${bounds(n.form, e(n.min), e(n.max))}` : ''}`);
    case 'var': return line(`${n.bare ? '' : 'var '}${typed(n)}${value(n)}`);
    case 'enum': return line(`enum ${n.name} = ${n.items.join(', ')}`);
    case 'event': return line(`event ${n.name}${params(n.params)}`);
    case 'fn': line(`${n.word ?? 'func'} ${n.name}${params(n.params)}${n.returns ? ` -> ${printType(n.returns)}` : ''}${colon(n)}`); return printBody(n, level, out);
    case 'on': line(`on ${n.of ? `${n.of}.` : ''}${n.event}${n.filter === undefined ? '' : ` ${quote(n.filter)}`}${n.args.length ? `(${n.args.join(', ')})` : ''}${colon(n)}`); return printBody(n, level, out);
    case 'assign': return line(`${e(n.target)} ${n.op} ${stored(n, n.value)}`);
    case 'do': return line(e(n.call));
    case 'if':
      n.branches.forEach((b, i) => {
        if (i === 0) line(`if ${e(b.cond)}${colon(b)}`);
        else {
          for (const l of b.lead ?? []) out.push(pad(level, l));
          out.push(pad(level, `elif ${e(b.cond)}${colon(b)}`) + trail(b));
        }
        printBody(b, level, out);
      });
      return printOtherwise(n.otherwise, level, out);
    case 'each': line(`for ${n.names.length === 2 && !n.comma ? `${n.names[1]} at ${n.names[0]}` : n.names.join(', ')} in ${e(n.source)}${colon(n)}`); return printBody(n, level, out);
    case 'range': line(`for ${n.name} in ${bounds(n.form, e(n.from), e(n.to), n.step && e(n.step), n.by)}${colon(n)}`); return printBody(n, level, out);
    case 'repeat': line(`repeat ${e(n.count)}${n.times ? ' times' : ''}${colon(n)}`); return printBody(n, level, out);
    case 'while': line(`while ${e(n.cond)}${colon(n)}`); return printBody(n, level, out);
    case 'stop': case 'skip': return line(n.word ?? n.kind);
    case 'return': return line(`${n.word ?? 'return'}${n.value ? ` ${e(n.value)}` : ''}`);
    case 'emit': return line(`emit ${n.event}${printItems(n.args, n, level)}`);
    case 'match':
      line(`match ${e(n.subject)}${colon(n)}`);
      for (const c of n.cases) {
        for (const l of c.lead ?? []) out.push(pad(level + 1, l));
        out.push(pad(level + 1, `${c.word ? 'case ' : ''}${c.values.map((v) => printExpr(v, level + 1)).join(', ')}${colon(c)}`) + trail(c));
        printBody(c, level + 1, out);
      }
      printOtherwise(n.otherwise, level + 1, out);
      for (const l of n.tail ?? []) out.push(pad(level + 1, l));
  }
}
function bounds(form: string | undefined, from: string, to: string, step?: string, by?: true): string {
  if (form) return `${form === 'range' ? 'range' : ''}(${from}, ${to}${step ? `, ${step}` : ''})`;
  return `${from} to ${to}${step ? ` ${by ? 'by' : 'step'} ${step}` : ''}`;
}
function printBody(n: { body: Stmt[]; tail?: string[] }, level: number, out: string[]): void {
  for (const s of n.body) printLine(s, level + 1, out);
  for (const l of n.tail ?? []) out.push(pad(level + 1, l));
}
function printOtherwise(n: Otherwise | undefined, level: number, out: string[]): void {
  if (!n) return;
  for (const l of n.lead ?? []) out.push(pad(level, l));
  out.push(pad(level, `else${colon(n)}`) + trail(n));
  printBody(n, level, out);
}

/** `level` is the indentation of the line the expression starts on, for brackets with one item per line. */
export function printExpr(e: Expr, level = 0): string {
  const inner = printBare(e, level);
  return e.paren ? `(${inner})` : inner;
}
function child(parent: Node, slot: string, c: Expr, level: number): string {
  return needsParens(parent, slot, c) ? `(${printBare(c, level)})` : printExpr(c, level);
}
function printBare(e: Expr, level: number): string {
  switch (e.kind) {
    case 'int': case 'float': return e.value;
    case 'text': return quote(e.value);
    case 'interp': return `"${e.parts.map((p) => (p.kind === 'text' ? escape(p.value) : `{${printExpr(p, level)}}`)).join('')}"`;
    case 'bool': return String(e.value);
    case 'none': return e.word ?? 'none';
    case 'self': return 'self';
    case 'ref': return e.name;
    case 'list': return `${e.array === 'square' ? '' : e.array ? 'array' : 'list'}${printItems(e.items, e, level, e.array === 'square' ? '[]' : '()')}`;
    case 'dictionary': return `${e.word ?? 'dictionary'}${printItems(e.items, e, level)}`;
    case 'call': return `${e.name}${e.words ? printJoined(e, level) : printItems(e.args, e, level)}`;
    case 'method': return `${child(e, 'object', e.object, level)}.${e.name}${e.words ? printJoined(e, level) : printItems(e.args, e, level)}`;
    case 'member': return `${child(e, 'object', e.object, level)}.${e.name}`;
    case 'index': return `${child(e, 'object', e.object, level)}${e.square ? '[' : '('}${printExpr(e.index, level)}${e.square ? ']' : ')'}`;
    case 'unary': return `${e.op === 'not' ? 'not ' : '-'}${child(e, 'value', e.value, level)}`;
    case 'binary': return `${child(e, 'left', e.left, level)} ${opText(e.op)} ${child(e, 'right', e.right, level)}`;
  }
}
function printItem(n: Node, level: number): string {
  return n.kind === 'pair' ? `${printExpr(n.key, level)}: ${printExpr(n.value, level)}` : printExpr(n as Expr, level);
}
function printJoined(e: Expr & { kind: 'call' | 'method' }, level: number): string {
  const joins = joinsOf(e.kind, e.name) ?? [];
  return `(${e.args.map((a, i) => (i === 0 ? (e.words === 'from' ? 'from ' : '') : joins[i - 1] ? ` ${joins[i - 1]} ${e.speed && joins[i - 1] === 'at' ? 'speed ' : ''}` : ', ') + printExpr(a, level)).join('')})`;
}
function printItems(items: Node[], owner: { multiline?: true; tail?: string[] }, level: number, b = '()'): string {
  if (!owner.multiline) return `${b[0]}${items.map((i) => printItem(i, level)).join(', ')}${b[1]}`;
  const lines = [b[0]!];
  for (const i of items) {
    for (const l of i.lead ?? []) lines.push(pad(level + 1, l));
    lines.push(`${pad(level + 1, printItem(i, level + 1))},${trail(i)}`);
  }
  for (const l of owner.tail ?? []) lines.push(pad(level + 1, l));
  lines.push(pad(level, b[1]!));
  return lines.join('\n');
}

/** An operator as it is written. The tree keeps == for a comparison, so it never looks like an assignment there. */
export const opText = (op: BinaryOp): string => (op === '==' ? '=' : op);
export const quote = (s: string): string => `"${escape(s)}"`;
function escape(s: string): string {
  let out = '';
  for (const c of s) {
    const code = c.codePointAt(0)!;
    if (c === '\n') out += '\\n';
    else if (c === '\t') out += '\\t';
    else if ('"\\{}'.includes(c)) out += `\\${c}`;
    else if (code < 0x20 || (code >= 0x7f && code < 0xa0) || code === 0x2028 || code === 0x2029 || (code >= 0xd800 && code <= 0xdfff) || code === 0xfeff) out += `\\u{${code.toString(16)}}`;
    else out += c;
  }
  return out;
}
