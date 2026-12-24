// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Tokens to tree. Hand-written recursive descent: it keeps going after a mistake, so one script shows all its problems.
import type {
  AssignOp, BinaryOp, Branch, CallExpr, Case, Decl, Expr, MethodExpr, New, Node, Otherwise, Pair, Param, Script, Stmt, TypeRef,
} from './ast.ts';
import { makeDiagnostic, type Diagnostic, type Span, type TextEdit } from './diagnostics.ts';
import { randomIds, type IdSource } from './ids.ts';
import { lex, type Token, type TriviaItem } from './lexer.ts';
import { BINARY_LEVEL, COMPARE_LEVEL, needsParens } from './precedence.ts';
import { joinsOf, startsWithFrom, takesSpeed } from './builtins.ts';
import { resolveBare, resolveItems } from './items.ts';
import { ALSO_TYPES, ASSIGN_OPS, children, MAX_DEPTH, SIMPLE_TYPES } from './spec.ts';
import type { MessageId } from './strings/en.ts';
import { tidyLines } from './trivia.ts';

export interface NodeSpans { span: Span; /** Just the name inside the node, for messages about that name. */ name?: Span; /** The written type. */ type?: Span }
export interface ParsedTree { script: Script; diagnostics: Diagnostic[]; spans: Map<Node, NodeSpans> }

class Bail extends Error {}

/** Builds a tree with new IDs. Use `parse` from index.ts to keep the IDs of an earlier version. */
export function parseTree(source: string, ids: IdSource = randomIds()): ParsedTree {
  const { tokens, diagnostics } = lex(source);
  const p = new Parser(tokens, diagnostics, ids, new Map());
  const script = p.script();
  resolveBare(script, ids, (v, from) => { const s = p.spans.get(from)!; p.spans.set(v, { span: s.span, name: p.spans.get(from.target)!.span }); });
  resolveItems(script, ids, (made, call, ref) => {
    const s = p.spans.get(call)!;
    p.spans.set(made, { span: s.span });
    p.spans.set(ref, { span: s.name!, name: s.name! });
  });
  diagnostics.sort((a, b) => (a.span?.start ?? 0) - (b.span?.start ?? 0));
  return { script, diagnostics, spans: p.spans };
}

/** Reads one expression, such as "speed * dt". Used by the builder. */
export function parseExprTree(source: string, ids: IdSource = randomIds()): { expr: Expr | null; diagnostics: Diagnostic[]; spans: Map<Node, NodeSpans> } {
  const { tokens, diagnostics } = lex(source);
  const p = new Parser(tokens, diagnostics, ids, new Map());
  return { expr: p.only(), diagnostics, spans: p.spans };
}

/** Stands for any place that stores a value. */
const STORE = { kind: 'assign' } as Node;
const DECL_WORDS = new Set(['const', 'prop', 'enum', 'event', 'func', 'on', 'script']);

class Parser {
  private at = 0;
  private blocks = 0;
  /** Nested expression calls. Brackets that only group count here but not in `heights`, hence the wider limit. */
  private depth = 0;
  private equals = true;
  /** Did the line that just ended have a : at its end? */
  private colon = false;
  private typeSpan: Span | undefined;
  private heights = new WeakMap<Node, number>();
  private readonly tokens: Token[];
  private readonly out: Diagnostic[];
  private readonly ids: IdSource;
  readonly spans: Map<Node, NodeSpans>;

  constructor(tokens: Token[], out: Diagnostic[], ids: IdSource, spans: Map<Node, NodeSpans>) {
    this.tokens = tokens; this.out = out; this.ids = ids; this.spans = spans;
  }

  // ------------------------------------------------------------ helpers

  private get peek(): Token { return this.tokens[this.at]!; }
  private next(): Token {
    const t = this.peek;
    if (t.indent === undefined && t.before.some((b) => b.text)) {
      for (const b of t.before) if (b.text) this.report('R1010', {}, b.span);
      t.before = [];
    }
    if (t.kind !== 'end') this.at++;
    return t;
  }
  private is(value: string): boolean { const t = this.peek; return (t.kind === 'op' || t.kind === 'word') && t.value === value; }
  private eat(value: string): boolean { if (!this.is(value)) return false; this.next(); return true; }
  private report(id: MessageId, args: Diagnostic['args'], span: Span, fix?: TextEdit[]): void {
    this.out.push(makeDiagnostic(id, args, { span, ...(fix ? { fix } : {}) }));
  }
  private bail(id: MessageId, args: Diagnostic['args'], span: Span): never { this.report(id, args, span); throw new Bail(); }
  private describe(t: Token): string {
    if (t.kind === 'newline' || (t.kind === 'end' && this.tokens.length > 1 && t.indent === 0)) return '@the end of the line';
    if (t.kind === 'end') return '@nothing';
    return t.kind === 'text' ? '@a text' : `"${t.word ?? t.value}"`;
  }
  private expected(what: string): never { this.bail('R1008', { expected: what, found: this.describe(this.peek) }, this.peek.span); }
  private expect(value: string, what = `"${value}"`): Token { if (!this.is(value)) this.expected(what); return this.next(); }

  private node<K extends Node>(from: Token | Node, fields: New<K>, name?: Span): K {
    const n = { id: this.ids(), ...fields } as unknown as K;
    const start = 'span' in from ? from.span : this.spans.get(from)!.span;
    const last = this.tokens[Math.max(0, this.at - 1)]!.span;
    const span = { ...start, end: Math.max(start.end, last.end) };
    const typed = this.typeSpan && ('type' in fields || 'returns' in fields) ? { type: this.typeSpan } : {};
    this.spans.set(n, { span, ...(name ? { name } : {}), ...typed });
    return n;
  }
  /** Registers an expression, drops brackets that its place needs anyway, and stops trees that are too deep. */
  private expr<K extends Expr>(from: Token | Node, fields: New<K>, name?: Span): K {
    const n = this.node<K>(from, fields, name);
    let height = 0;
    for (const c of children(n)) height = Math.max(height, this.heights.get(c) ?? 0);
    if (++height > MAX_DEPTH) this.bail('R1023', { max: MAX_DEPTH }, this.spans.get(n)!.span);
    this.heights.set(n, height);
    const settle = (slot: string, child: Expr): void => { if (child.paren && needsParens(n, slot, child)) delete child.paren; };
    if (n.kind === 'binary') { settle('left', n.left); settle('right', n.right); }
    else if (n.kind === 'unary') settle('value', n.value);
    else if (n.kind === 'member' || n.kind === 'method' || n.kind === 'index') settle('object', n.object);
    return n;
  }

  private name(like: string): Token {
    const t = this.peek;
    if (t.kind === 'name') return this.next();
    if (t.kind === 'word') {
      const found = t.word ?? t.value;
      this.report('R1018', { found, want: `my_${found}` }, t.span);
      this.next();
      return { ...t, value: `my_${found}` };
    }
    return this.expected(like);
  }

  private endLine(header = false): string | undefined {
    this.colon = false;
    if (this.is(':')) {
      const t = this.next();
      if (header) this.colon = true;
      else this.report('R1011', { found: ':' }, t.span, [{ start: t.span.start, end: t.span.end, text: '' }]);
    }
    const t = this.peek;
    if (t.kind === 'newline') { this.next(); return t.trail; }
    if (t.kind === 'end') return undefined;
    return this.bail('R1009', { found: this.describe(t) }, t.span);
  }
  private finish<N extends Node>(n: N, lead: string[]): N {
    const trail = this.endLine('body' in n || n.kind === 'match' || n.kind === 'if');
    if (this.colon && n.kind !== 'if') (n as { colon?: true }).colon = true;
    if (lead.length) n.lead = lead;
    if (trail) n.trail = trail;
    return n;
  }
  private skipLine(indent: number): void {
    while (this.peek.kind !== 'newline' && this.peek.kind !== 'end') this.at++;
    if (this.peek.kind === 'newline') this.at++;
    while (this.peek.kind !== 'end' && (this.peek.indent ?? 0) > indent) {
      while (this.peek.kind !== 'newline' && this.peek.kind !== 'end') this.at++;
      if (this.peek.kind === 'newline') this.at++;
    }
  }

  // ------------------------------------------------------------ script and blocks

  only(): Expr | null {
    try {
      const e = this.expression();
      if (this.peek.kind === 'newline') this.next();
      if (this.peek.kind !== 'end') this.bail('R1009', { found: this.describe(this.peek) }, this.peek.span);
      return e;
    } catch (err) { if (err instanceof Bail) return null; throw err; }
  }

  script(): Script {
    const first = this.peek;
    const script: Script = { id: this.ids(), kind: 'script', name: 'Untitled', body: [] };
    this.spans.set(script, { span: first.span });
    if (this.is('script')) {
      const lead = this.lead(first, true);
      try {
        this.next();
        const name = this.name('@a name for the script');
        script.name = name.value;
        this.spans.set(script, { span: { ...first.span, end: name.span.end }, name: name.span });
        this.finish(script, lead);
      } catch (err) { if (!(err instanceof Bail)) throw err; this.skipLine(first.indent ?? 0); }
    } else this.report('R1016', {}, first.span);
    script.body = this.block<Decl>(script, -1, (lead) => this.declaration(lead));
    return script;
  }

  private lead(t: Token, blockStart: boolean): string[] {
    const lines = tidyLines(t.before.map((b) => b.text), { blockStart });
    t.before = [];
    return lines;
  }

  /** The lines under a header at indentation `min`. Comments that belong to the block but follow its last line become its tail. */
  private block<N extends Node>(owner: Node & { tail?: string[] }, min: number, line: (lead: string[]) => N | null): N[] {
    const body: N[] = [];
    if (this.blocks >= MAX_DEPTH) this.bail('R1023', { max: MAX_DEPTH }, this.peek.span);
    this.blocks++;
    let indent = -1;
    while (this.peek.kind !== 'end' && this.peek.indent! > min) {
      const t = this.peek, here = t.indent!;
      if (indent < 0) indent = here;
      else if (here > indent) this.report('R1005', {}, t.span);
      else if (here < indent) { this.report('R1006', {}, t.span); indent = here; }
      const lead = this.lead(t, body.length === 0 && owner.kind !== 'script');
      const start = this.at;
      try {
        const n = line(lead);
        if (n) body.push(n);
      } catch (err) {
        if (!(err instanceof Bail)) throw err;
        this.skipLine(here);
      }
      if (this.at === start) this.at++; // never stand still
    }
    this.blocks--;
    const t = this.peek;
    let keep = 0;
    t.before.forEach((b, i) => { if (b.text && (b.col > min || t.kind === 'end' && min < 0)) keep = i + 1; });
    const tail = tidyLines(t.before.slice(0, keep).map((b) => b.text), { blockStart: body.length === 0 && owner.kind !== 'script', blockEnd: true });
    t.before = t.before.slice(keep);
    if (tail.length) owner.tail = tail;
    return body;
  }
  private statements(owner: Node & { tail?: string[]; body: Stmt[] }, indent: number): void {
    owner.body = this.block<Stmt>(owner, indent, (lead) => this.statement(lead));
  }

  private declaration(lead: string[]): Decl | null {
    const t = this.peek, indent = t.indent ?? 0;
    if (t.kind === 'name' && [':', '='].includes(this.tokens[this.at + 1]?.value ?? '')) return this.bareVariable(lead);
    if (t.kind !== 'word') { this.report('R1019', { what: '@This line' }, t.span); this.skipLine(indent); return null; }
    switch (t.value) {
      case 'script': this.report('R1017', {}, t.span); this.skipLine(indent); return null;
      case 'const': {
        this.next();
        const name = this.name('@a name'), type = this.optionalType();
        this.expect('=');
        const value = this.stored();
        return this.finish(this.node<Decl>(t, { kind: 'const', name: name.value, ...type, value }, name.span), lead);
      }
      case 'prop': {
        this.next();
        const name = this.name('@a name'), type = this.optionalType();
        const value = this.eat('=') ? { value: this.stored() } : {};
        let range = {};
        if (this.eat('in')) { const r = this.bounds(false); range = { min: r.from, max: r.to, ...(r.form ? { form: r.form } : {}) }; }
        return this.finish(this.node<Decl>(t, { kind: 'prop', name: name.value, ...type, ...value, ...range }, name.span), lead);
      }
      case 'var': return this.variable(lead);
      case 'enum': {
        this.next();
        const name = this.name('@a name');
        this.expect('=');
        const items = [this.name('@a value name').value];
        while (this.eat(',')) items.push(this.name('@a value name').value);
        return this.finish(this.node<Decl>(t, { kind: 'enum', name: name.value, items }, name.span), lead);
      }
      case 'event': {
        this.next();
        const name = this.name('@a name'), params = this.params();
        return this.finish(this.node<Decl>(t, { kind: 'event', name: name.value, params }, name.span), lead);
      }
      case 'func': {
        this.next();
        const name = this.name('@a name for the function'), params = this.params();
        const returns = this.eat('->') ? { returns: this.type() } : {};
        const n = this.node<Decl & { kind: 'fn' }>(t, { kind: 'fn', ...spelled(t), name: name.value, params, ...returns, body: [] }, name.span);
        this.finish(n, lead);
        this.statements(n, indent);
        return n;
      }
      case 'on': {
        this.next();
        const start = this.name('@an event, like start or tick'), other = this.eat('.') ? this.name('@a name') : null, event = other ?? start;
        const filter = this.peek.kind === 'text' ? { filter: this.plainText() } : {};
        const args: string[] = [];
        if (this.eat('(')) {
          while (!this.is(')')) { args.push(this.name('@a name').value); if (!this.eat(',')) break; }
          this.expect(')');
        }
        const n = this.node<Decl & { kind: 'on' }>(t, { kind: 'on', ...(other ? { of: start.value } : {}), event: event.value, ...filter, args, body: [] }, other ? { ...start.span, end: other.span.end } : event.span);
        this.finish(n, lead);
        this.statements(n, indent);
        return n;
      }
      default:
        this.report('R1019', { what: `"${t.value}"` }, t.span);
        this.skipLine(indent);
        return null;
    }
  }

  /** The two ends of a range: 1 to 10, (1, 10) or range(1, 10), and for loops a step. */
  private bounds(steps: boolean, first?: Expr): { from: Expr; to: Expr; step?: Expr; form?: 'pair' | 'range'; by?: true } {
    const named = this.isRange();
    if (!first && (named || (this.is('(') && this.hasComma()))) {
      if (named) this.next();
      this.expect('(');
      const from = this.expression();
      this.expect(',');
      const to = this.expression();
      const step = steps && this.eat(',') && !this.is(')') ? { step: this.expression() } : {};
      this.expect(')');
      return { from, to, ...step, form: named ? 'range' : 'pair' };
    }
    const from = first ?? this.expression();
    this.expect('to');
    const to = this.expression();
    if (!steps) return { from, to };
    if (this.eatName('by')) return { from, to, step: this.expression(), by: true };
    return { from, to, ...(this.eat('step') ? { step: this.expression() } : {}) };
  }
  /** Is there a comma directly inside the bracket that opens here? */
  private hasComma(from = this.at): boolean {
    let depth = 0;
    for (let i = from; i < this.tokens.length; i++) {
      const t = this.tokens[i]!;
      if (t.kind === 'newline' || t.kind === 'end') return false;
      if (t.kind !== 'op') continue;
      if (t.value === '(' || t.value === '[') depth++;
      else if (t.value === ')' || t.value === ']') { if (--depth === 0) return false; } else if (t.value === ',' && depth === 1) return true;
    }
    return false;
  }
  /** range(1, 10) after "in". Anywhere else `range` is a free name: turrets have one. */
  private isRange(): boolean { return this.peek.kind === 'name' && this.peek.value === 'range' && this.tokens[this.at + 1]?.value === '(' && this.hasComma(this.at + 1); }
  /** Words such as `by` and `at` only mean something in their place, so they stay free to use as names. */
  private eatName(word: string): boolean { const t = this.peek; if (t.kind !== 'name' || t.value !== word) return false; this.next(); return true; }

  private variable(lead: string[]): Stmt & { kind: 'var' } {
    const t = this.next(), name = this.name('@a name'), type = this.optionalType();
    const value = this.eat('=') ? { value: this.stored() } : {};
    return this.finish(this.node(t, { kind: 'var' as const, name: name.value, ...type, ...value }, name.span), lead);
  }
  /** speed = 5, speed: int = 5 or target: actor?, without the word var. */
  private bareVariable(lead: string[]): Stmt & { kind: 'var' } {
    const name = this.name('@a name'), type = this.optionalType();
    if (!type.type || this.is('=')) this.expect('=');
    const value = this.tokens[this.at - 1]!.value === '=' ? { value: this.stored() } : {};
    return this.finish(this.node(name, { kind: 'var' as const, bare: true as const, name: name.value, ...type, ...value }, name.span), lead);
  }
  private plainText(): string {
    const t = this.next();
    if (t.parts!.some((p) => !('text' in p))) this.bail('R1008', { expected: '@a plain text', found: '@a text with values' }, t.span);
    return t.parts!.map((p) => ('text' in p ? p.text : '')).join('');
  }

  private params(): Param[] {
    this.expect('(');
    const out: Param[] = [];
    while (!this.is(')')) {
      const t = this.name('@a name'), type = this.optionalType();
      const value = this.eat('=') ? { value: this.stored() } : {};
      out.push(this.node<Param>(t, { kind: 'param', name: t.value, ...type, ...value }, t.span));
      if (!this.eat(',')) break;
    }
    this.expect(')');
    return out;
  }

  private optionalType(): { type?: TypeRef } { return this.eat(':') ? { type: this.type() } : {}; }
  private type(): TypeRef {
    const start = this.peek.span, type = this.typeAt(0);
    this.typeSpan = { ...start, end: this.tokens[this.at - 1]!.span.end };
    return type;
  }
  private typeAt(level: number): TypeRef {
    if (level > 20) this.bail('R1023', { max: 20 }, this.peek.span);
    const t = this.peek;
    let type: TypeRef;
    if (this.is('list') || this.is('array')) {
      const kind = this.next().value as 'list' | 'array';
      if (!this.eat('(')) { this.expect('of'); return { t: kind, item: this.typeAt(level + 1) }; }
      type = { t: kind, item: this.typeAt(level + 1), brackets: true };
      this.expect(')');
    } else if (this.eat('dictionary')) {
      const brackets = this.eat('(');
      if (!brackets) this.expect('of');
      const key = this.typeAt(level + 1);
      this.expect(brackets ? ':' : 'to');
      type = { t: 'dictionary', key, value: this.typeAt(level + 1), ...spelled(t), ...(brackets ? { brackets: true as const } : {}) };
      if (!brackets) return type;
      this.expect(')');
    } else if (this.eat('(')) { type = this.typeAt(level + 1); this.expect(')'); }
    else if (t.kind === 'name') {
      this.next();
      if (t.value === 'num' || t.value === 'number') {
        this.report('R1012', { found: t.value, want: 'float' }, t.span, [{ start: t.span.start, end: t.span.end, text: 'float' }]);
        type = { t: 'float' };
      } else if (Object.hasOwn(ALSO_TYPES, t.value)) type = { t: ALSO_TYPES[t.value]!, word: t.value };
      else type = (SIMPLE_TYPES as readonly string[]).includes(t.value) ? ({ t: t.value } as TypeRef) : { t: 'enum', name: t.value };
    } else this.expected('@a type, like float or text');
    if (this.eat('?') && type.t !== 'optional') type = { t: 'optional', of: type };
    return type;
  }

  // ------------------------------------------------------------ statements

  private statement(lead: string[]): Stmt | null {
    const t = this.peek, indent = t.indent ?? 0;
    if (t.kind === 'word') switch (t.value) {
      case 'var': return this.variable(lead);
      case 'if': return this.ifStatement(lead, indent);
      case 'elif': case 'else': case 'case': this.report('R1022', { found: `"${t.value}"` }, t.span); this.skipLine(indent); return null;
      case 'for': return this.forStatement(lead, indent);
      case 'repeat': case 'while': {
        this.next();
        const value = t.value === 'while' ? this.expression() : this.expression();
        const n = this.node<Stmt & { kind: 'repeat' | 'while' }>(t, (t.value === 'while' ? { kind: 'while', cond: value, body: [] } : { kind: 'repeat', count: value, ...(this.eatName('times') ? { times: true as const } : {}), body: [] }));
        this.finish(n, lead);
        this.statements(n, indent);
        return n;
      }
      case 'stop': case 'skip': this.next(); return this.finish(this.node<Stmt>(t, { kind: t.value as 'stop', ...spelled(t) }), lead);
      case 'return': {
        this.next();
        const value = this.peek.kind === 'newline' || this.peek.kind === 'end' ? {} : { value: this.expression() };
        return this.finish(this.node<Stmt>(t, { kind: 'return', ...spelled(t), ...value }), lead);
      }
      case 'emit': {
        this.next();
        const name = this.name('@the name of an event');
        const items = this.items(() => this.expression());
        const n = this.node<Stmt & { kind: 'emit' }>(t, { kind: 'emit', event: name.value, args: items.items, ...items.extra }, name.span);
        return this.finish(n, lead);
      }
      case 'match': return this.matchStatement(lead, indent);
      default:
        if (DECL_WORDS.has(t.value)) { this.report('R1020', { what: `"${t.value}"` }, t.span); this.skipLine(indent); return null; }
    }
    if (t.kind === 'name' && this.tokens[this.at + 1]?.value === ':' && this.tokens[this.at + 2]?.kind !== 'newline') return this.bareVariable(lead);
    let target = this.expression(false);
    const op = this.peek;
    if (op.kind === 'op' && (ASSIGN_OPS as readonly string[]).includes(op.value)) {
      if (target.kind === 'call' && target.args.length === 1 && !target.multiline) target = this.asItem(target);
      if (target.kind !== 'ref' && target.kind !== 'member' && target.kind !== 'index') this.bail('R1024', {}, this.spans.get(target)!.span);
      this.next();
      const value = this.stored();
      return this.finish(this.node<Stmt>(t, { kind: 'assign', op: op.value as AssignOp, target, value }), lead);
    }
    if (target.kind === 'call' || target.kind === 'method') {
      return this.finish(this.node<Stmt>(t, { kind: 'do', call: target }), lead);
    }
    if (op.kind !== 'newline' && op.kind !== 'end') this.bail('R1009', { found: this.describe(op) }, op.span);
    return this.bail(target.kind === 'binary' && target.op === '==' ? 'R1014' : 'R1015', {}, this.spans.get(target)!.span);
  }

  /** bag(1) = 5: what is set is always an item, whatever `bag` turns out to be. */
  private asItem(call: CallExpr): Expr {
    const s = this.spans.get(call)!, object: Expr = { id: this.ids(), kind: 'ref', name: call.name };
    const made: Expr = { id: call.id, kind: 'index', object, index: call.args[0]!, ...(call.paren ? { paren: true as const } : {}) };
    this.spans.set(object, { span: s.name!, name: s.name! });
    this.spans.set(made, { span: s.span });
    return made;
  }

  /** What goes behind an = that stores something. A comparison in there needs brackets: won = (lives = 0). */
  private stored(): Expr {
    const start = this.peek.span.start, left = this.expression(false);
    if (!this.is('=')) { if (left.paren && needsParens(STORE, 'value', left)) delete left.paren; return left; }
    const t = this.next(), right = this.expression();
    const end = this.tokens[this.at - 1]!.span.end;
    this.report('R1028', {}, t.span, [{ start, end: start, text: '(' }, { start: end, end, text: ')' }]);
    return this.expr<Expr & { kind: 'binary' }>(left, { kind: 'binary', op: '==', left, right });
  }

  private ifStatement(lead: string[], indent: number): Stmt {
    const t = this.next(), n = this.node<Stmt & { kind: 'if' }>(t, { kind: 'if', branches: [] });
    const first = this.node<Branch>(t, { kind: 'branch', cond: this.expression(), body: [] });
    this.spans.set(n, { span: { ...t.span, end: this.tokens[this.at - 1]!.span.end } });
    this.finish(n, lead);
    if (this.colon) first.colon = true;
    this.statements(first, indent);
    n.branches.push(first);
    while (this.peek.indent === indent && (this.is('elif') || this.is('else'))) {
      const head = this.peek, above = this.lead(head, false);
      const isElse = head.value === 'else';
      this.next();
      const elseIf = isElse && this.is('if');
      if (elseIf) {
        const span = { ...head.span, end: this.next().span.end };
        this.report('R1012', { found: 'else if', want: 'elif' }, span, [{ start: span.start, end: span.end, text: 'elif' }]);
      }
      if (isElse && !elseIf) {
        n.otherwise = this.otherwise(head, above, indent);
        break;
      }
      const b = this.node<Branch>(head, { kind: 'branch', cond: this.expression(), body: [] });
      this.finish(b, above);
      this.statements(b, indent);
      n.branches.push(b);
    }
    return n;
  }
  private otherwise(head: Token, above: string[], indent: number): Otherwise {
    const o = this.node<Otherwise>(head, { kind: 'otherwise', body: [] });
    this.finish(o, above);
    this.statements(o, indent);
    return o;
  }

  private forStatement(lead: string[], indent: number): Stmt {
    const t = this.next();
    const names = [this.name('@a name')];
    const at = this.eatName('at');
    if (at) names.unshift(this.name('@a name'));
    else while (this.eat(',')) names.push(this.name('@a name'));
    this.expect('in');
    const single = names.length === 1;
    let n: Stmt & { kind: 'each' | 'range' };
    const listed = single && (this.isRange() || (this.is('(') && this.hasComma()));
    const source = listed ? null : this.expression();
    if (listed || (single && this.is('to'))) {
      const r = this.bounds(true, source ?? undefined);
      n = this.node<Stmt & { kind: 'range' }>(t, { kind: 'range', name: names[0]!.value, ...r, body: [] }, names[0]!.span);
    } else n = this.node<Stmt & { kind: 'each' }>(t, { kind: 'each', names: names.map((x) => x.value), ...(!at && !single ? { comma: true as const } : {}), source: source!, body: [] }, names[0]!.span);
    this.finish(n, lead);
    this.statements(n, indent);
    return n;
  }

  private matchStatement(lead: string[], indent: number): Stmt {
    const t = this.next();
    const n = this.node<Stmt & { kind: 'match' }>(t, { kind: 'match', subject: this.expression(), cases: [] });
    this.spans.set(n, { span: { ...t.span, end: this.tokens[this.at - 1]!.span.end } });
    this.finish(n, lead);
    const parts = this.block<Case | Otherwise>(n, indent, (above) => {
      const head = this.peek, here = head.indent ?? 0;
      const values = ['true', 'false', 'none', 'self', 'list', 'array', 'dictionary', 'not', 'case', 'else'];
      if (n.otherwise || (head.kind === 'word' && !values.includes(head.value))) { this.report('R1027', {}, head.span); this.skipLine(here); return null; }
      if (this.eat('else')) return (n.otherwise = this.otherwise(head, above, here));
      const word = this.eat('case') ? { word: 'case' } : {};
      const answers = [this.expression()];
      while (this.eat(',')) answers.push(this.expression());
      const c = this.node<Case>(head, { kind: 'case', ...word, values: answers, body: [] });
      this.finish(c, above);
      this.statements(c, here);
      return c;
    });
    n.cases = parts.filter((p): p is Case => p.kind === 'case');
    return n;
  }

  // ------------------------------------------------------------ expressions

  /** `equals`: does = compare here? Everywhere but at the start of a line and right behind the = that stores a value. */
  expression(equals = true): Expr {
    const before = this.depth, was = this.equals;
    try { this.nest(); this.equals = equals; return this.binary(1); } finally { this.depth = before; this.equals = was; }
  }

  private binary(min: number): Expr {
    let left = this.prefix();
    for (;;) {
      const t = this.peek, op = (t.kind === 'op' && t.value === '=' && this.equals ? '==' : t.value) as BinaryOp;
      if ((t.kind !== 'op' && t.kind !== 'word') || !Object.hasOwn(BINARY_LEVEL, op)) return left;
      const level = BINARY_LEVEL[op];
      if (level < min) return left;
      if (level === COMPARE_LEVEL && left.kind === 'binary' && !left.paren && BINARY_LEVEL[left.op] === COMPARE_LEVEL) this.bail('R1021', {}, t.span);
      this.next();
      const right = this.binary(level + 1);
      left = this.expr<Expr & { kind: 'binary' }>(left, { kind: 'binary', op, left, right });
    }
  }

  private prefix(): Expr {
    const t = this.peek;
    if (this.is('not')) {
      this.nest();
      this.next();
      const value = this.binary(4);
      this.depth--;
      return this.expr<Expr & { kind: 'unary' }>(t, { kind: 'unary', op: 'not', value });
    }
    if (this.is('-')) {
      this.nest();
      this.next();
      const value = this.prefix();
      this.depth--;
      return this.expr<Expr & { kind: 'unary' }>(t, { kind: 'unary', op: '-', value });
    }
    return this.postfix(this.atom());
  }
  private nest(): void { if (++this.depth > MAX_DEPTH * 3) this.bail('R1023', { max: MAX_DEPTH }, this.peek.span); }

  private postfix(e: Expr): Expr {
    for (;;) {
      if (this.is('.')) {
        this.next();
        const t = this.peek;
        const name = t.kind === 'word' ? this.next() : this.name('@a name after the dot');
        if (t.kind === 'word') this.report('R1008', { expected: '@a name after the dot', found: this.describe(t) }, t.span);
        if (this.is('(')) {
          const items = this.items(() => this.expression(), joinsOf('method', name.value), '(');
          e = this.expr<MethodExpr>(e, { kind: 'method', object: e, name: name.value, args: items.items, ...items.extra }, name.span);
        } else e = this.expr<Expr & { kind: 'member' }>(e, { kind: 'member', object: e, name: name.value }, name.span);
      } else if (this.is('[') && !this.peek.wrapped) {
        this.next();
        const index = this.expression();
        this.expect(']');
        e = this.expr<Expr & { kind: 'index' }>(e, { kind: 'index', square: true, object: e, index });
      } else if (this.is('(') && !this.peek.wrapped) {
        this.next();
        const index = this.expression();
        this.expect(')');
        e = this.expr<Expr & { kind: 'index' }>(e, { kind: 'index', object: e, index });
      } else return e;
    }
  }

  private atom(): Expr {
    const t = this.peek;
    switch (t.kind) {
      case 'int': case 'float': this.next(); return this.expr<Expr>(t, { kind: t.kind, value: t.value });
      case 'text': return this.textValue();
      case 'name': {
        this.next();
        if (!this.is('(')) return this.expr<Expr>(t, { kind: 'ref', name: t.value }, t.span);
        const items = this.items(() => this.expression(), joinsOf('call', t.value), '(', startsWithFrom(t.value), takesSpeed(t.value));
        return this.expr<CallExpr>(t, { kind: 'call', name: t.value, args: items.items, ...items.extra }, t.span);
      }
      case 'word':
        switch (t.value) {
          case 'true': case 'false': this.next(); return this.expr<Expr>(t, { kind: 'bool', value: t.value === 'true' });
          case 'none': this.next(); return this.expr<Expr>(t, { kind: 'none', ...spelled(t) });
          case 'self': this.next(); return this.expr<Expr>(t, { kind: 'self' });
          case 'list': case 'array': {
            this.next();
            const items = this.items(() => this.expression());
            return this.expr<Expr & { kind: 'list' }>(t, { kind: 'list', ...(t.value === 'array' ? { array: 'word' as const } : {}), items: items.items, ...items.extra });
          }
          case 'dictionary': {
            this.next();
            const items = this.items(() => {
              const key = this.expression();
              this.expect(':', '@":" between the key and the value');
              const value = this.expression();
              const pair = this.node<Pair>(key, { kind: 'pair', key, value });
              this.heights.set(pair, 1 + Math.max(this.heights.get(key)!, this.heights.get(value)!));
              return pair;
            });
            return this.expr<Expr & { kind: 'dictionary' }>(t, { kind: 'dictionary', ...spelled(t), items: items.items, ...items.extra });
          }
        }
        break;
      case 'op':
        if (t.value === '(') {
          this.next();
          const e = this.expression();
          this.expect(')');
          e.paren = true;
          const s = this.spans.get(e)!;
          this.spans.set(e, { ...s, span: { ...t.span, end: this.tokens[this.at - 1]!.span.end } });
          return e;
        }
        if (t.value === '[') {
          const items = this.items(() => this.expression(), null, '[');
          return this.expr<Expr & { kind: 'list' }>(t, { kind: 'list', array: 'square', items: items.items, ...items.extra });
        }
    }
    return this.expected('@a value');
  }

  private textValue(): Expr {
    const t = this.next(), parts: Expr[] = [];
    for (const p of t.parts!) {
      if ('text' in p) {
        const last = parts.at(-1);
        if (last?.kind === 'text') last.value += p.text;
        else if (p.text) parts.push(this.expr<Expr>(t, { kind: 'text', value: p.text }));
      } else {
        const sub = new Parser(p.tokens, this.out, this.ids, this.spans);
        sub.depth = this.depth;
        sub.heights = this.heights;
        const e = sub.only();
        if (!e) throw new Bail();
        const last = parts.at(-1);
        if (e.kind !== 'text') parts.push(e);
        else if (last?.kind === 'text') last.value += e.value; // "{"a"}b" is just "ab"
        else { delete e.paren; parts.push(e); }
      }
    }
    if (parts.length === 0) return this.expr<Expr>(t, { kind: 'text', value: '' });
    if (parts.length === 1 && parts[0]!.kind === 'text') { this.spans.set(parts[0]!, { span: t.span }); return parts[0]!; }
    return this.expr<Expr & { kind: 'interp' }>(t, { kind: 'interp', parts });
  }

  /** Is this the given word with a value right after it? Otherwise it is somebody's variable of that name. */
  private opensWith(word: string): boolean {
    const t = this.peek, after = this.tokens[this.at + 1];
    return t.kind === 'name' && t.value === word && !!after && (['name', 'int', 'float', 'text'].includes(after.kind) || (after.kind === 'word' && ['true', 'false', 'none', 'self', 'list', 'array', 'dictionary', 'not'].includes(after.value)));
  }

  /** ( item, item ) with one item per line when the author broke the line right after the bracket. */
  private items<N extends Node>(item: () => N, joins: (string | undefined)[] | null = null, open: '(' | '[' = '(', from = false, speed = false): { items: N[]; extra: { multiline?: true; tail?: string[]; words?: 'joined' | 'from'; speed?: true } } {
    this.expect(open);
    const close = open === '(' ? ')' : ']';
    let named = false;
    let words: 'joined' | 'from' | null = null;
    // `from` can also be somebody's variable: it is the opening word only when a value follows it directly.
if (from && !this.peek.wrapped && this.opensWith('from')) { this.next(); words = 'from'; }
    const multiline = !!this.peek.wrapped;
    const items: N[] = [];
    const take = (): TriviaItem[] => { const b = this.peek.before; this.peek.before = []; return b; };
    let lead = take(), tail: string[];
    const complain = (list: TriviaItem[]): void => { if (!multiline) for (const c of list) if (c.text) this.report('R1010', {}, c.span); };
    for (;;) {
      complain(lead);
      const lines = lead.map((c) => c.text);
      if (this.is(close)) { tail = tidyLines(lines, { blockStart: items.length === 0, blockEnd: true }); break; }
      const n = item();
      const above = tidyLines(lines, { blockStart: items.length === 0 });
      if (multiline && above.length) n.lead = above;
      items.push(n);
      let after = take();
      const join = joins?.[items.length - 1];
      const joined = !!join && !this.is(',') && (this.is(join) || (this.peek.kind === 'name' && this.peek.value === join));
      if (joined) { this.next(); words ??= 'joined'; if (speed && join === 'at' && this.opensWith('speed')) { this.next(); named = true; } if (this.is(close)) this.expected('@a value'); }
      const comma = joined || this.eat(',');
      if (comma) after = [...after, ...take()];
      const same = after.filter((c, i) => !c.own && after.slice(0, i).every((b) => !b.own));
      lead = after.slice(same.length);
      complain(same);
      if (multiline && same.length) n.trail = same.map((c) => c.text).join(' ');
      if (!comma && !this.is(close)) {
        const t = this.peek;
        if (!t.wrapped) this.expected(open === '(' ? '@"," or ")"' : '@"," or "]"');
        const end = this.tokens[this.at - 1]!.span.end;
        this.report('R1008', { expected: '","', found: '@the end of the line' }, { ...this.tokens[this.at - 1]!.span }, [{ start: end, end, text: ',' }]);
      }
    }
    this.expect(close);
    const wide = multiline && (items.length > 0 || tail.length > 0);
    return { items, extra: { ...(words && !wide ? { words, ...(named ? { speed: true as const } : {}) } : {}), ...(wide ? { multiline: true as const } : {}), ...(wide && tail.length ? { tail } : {}) } };
  }
}

const spelled = (t: Token): { word?: string } => (t.word ? { word: t.word } : {});
