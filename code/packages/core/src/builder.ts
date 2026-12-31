// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The builder API: how other programs write Recipe scripts from code. Everything goes through the same codec, checker and
// formatter as a script typed by hand. It has its own version (BUILDER_VERSION) and follows semantic versioning.
import type { AssignOp, BinaryOp, Decl, Expr, IrDocument, New, Node, Param, Script, Stmt, TypeRef } from './ast.ts';
import { analyze, type Analysis } from './checker.ts';
import { decodeValue, encode, isType, makeDocument } from './codec.ts';
import { hasErrors, messageOf, type Diagnostic } from './diagnostics.ts';
import { randomIds, type IdSource } from './ids.ts';
import { parse } from './parse.ts';
import { parseExprTree, parseTree } from './parser.ts';
import { printScript } from './printer.ts';
import { isName, walk } from './spec.ts';
import { commentLines } from './trivia.ts';

export const BUILDER_VERSION = '1.0.0';

/** What a builder call takes as a value: a made expression, a JavaScript value, or (as a string) Recipe code like "speed * dt". */
export type ExprInput = Expr | string | number | boolean | null;
/** A type as Recipe writes it, like "list of float", or as data. */
export type TypeInput = string | TypeRef;

/** Thrown for input that could never be a script, such as a bad name. Type mistakes come back from `build()` instead. */
export class RecipeBuildError extends Error {
  readonly diagnostics: Diagnostic[];
  constructor(message: string, diagnostics: Diagnostic[] = []) { super(message); this.name = 'RecipeBuildError'; this.diagnostics = diagnostics; }
}

// Expressions made before they are put in a script have placeholder IDs; build() gives every node its final one.
const blank = randomIds();
const make = <K extends Node>(fields: New<K>): K => ({ id: blank(), ...fields }) as unknown as K;
const name = (n: string): string => { if (!isName(n)) throw new RecipeBuildError(`"${n}" cannot be used as a name in Recipe`); return n; };

function expr(v: ExprInput): Expr {
  if (typeof v === 'string') {
    const { expr: e, diagnostics } = parseExprTree(v);
    if (!e || hasErrors(diagnostics)) throw new RecipeBuildError(`Not a Recipe value: ${v}\n${diagnostics.map((d) => messageOf(d).text).join('\n')}`, diagnostics);
    return e;
  }
  if (v === null) return x.none();
  if (typeof v === 'boolean') return x.bool(v);
  if (typeof v === 'number') return Number.isInteger(v) ? x.int(v) : x.float(v);
  return v;
}
function type(t: TypeInput): TypeRef {
  if (typeof t !== 'string') { if (!isType(t)) throw new RecipeBuildError('Not a Recipe type'); return t; }
  const { script: s, diagnostics } = parseTree(`script T\nvar t: ${t.replace(/[\r\n]/g, ' ')}`);
  const d = s.body[0];
  if (hasErrors(diagnostics) || d?.kind !== 'var' || !d.type || d.value) throw new RecipeBuildError(`Not a Recipe type: ${t}`, diagnostics);
  return d.type;
}
const negative = (v: number, e: (n: number) => Expr): Expr => (v < 0 || Object.is(v, -0) ? make<Expr & { kind: 'unary' }>({ kind: 'unary', op: '-', value: e(-v) }) : e(v));

/** Makes values without writing code: `x.call('log', x.text('hi'))`. Strings passed to these are Recipe code, except in `text`. */
export const x = {
  /** Recipe code as a value: x.code('speed * dt'). */
  code: (source: string): Expr => expr(source),
  int: (v: number): Expr => {
    if (!Number.isSafeInteger(v)) throw new RecipeBuildError(`${v} is not a whole number`);
    return negative(v, (n) => make({ kind: 'int', value: String(n) }));
  },
  float: (v: number): Expr => {
    if (!Number.isFinite(v)) throw new RecipeBuildError(`${v} is not a number Recipe can hold`);
    return negative(v, (n) => make({ kind: 'float', value: decimal(n) }));
  },
  text: (v: string): Expr => make({ kind: 'text', value: v }),
  bool: (v: boolean): Expr => make({ kind: 'bool', value: v }),
  none: (): Expr => make({ kind: 'none' }),
  self: (): Expr => make({ kind: 'self' }),
  ref: (n: string): Expr => make({ kind: 'ref', name: name(n) }),
  call: (n: string, ...args: ExprInput[]): Expr & { kind: 'call' } => make({ kind: 'call', name: name(n), args: args.map(expr) }),
  method: (object: ExprInput, n: string, ...args: ExprInput[]): Expr & { kind: 'method' } => make({ kind: 'method', object: expr(object), name: name(n), args: args.map(expr) }),
  member: (object: ExprInput, n: string): Expr => make({ kind: 'member', object: expr(object), name: name(n) }),
  /** An item of a list or map, counting from 1: item('bag', 1). For arrays, which count from 0, use `at`. */
  item: (object: ExprInput, index: ExprInput): Expr => make({ kind: 'index', object: expr(object), index: expr(index) }),
  at: (object: ExprInput, index: ExprInput): Expr => make({ kind: 'index', square: true, object: expr(object), index: expr(index) }),
  not: (v: ExprInput): Expr => make({ kind: 'unary', op: 'not', value: expr(v) }),
  op: (left: ExprInput, op: BinaryOp, right: ExprInput): Expr => make({ kind: 'binary', op, left: expr(left), right: expr(right) }),
  vec2: (a: ExprInput, b: ExprInput): Expr => x.call('vec2', a, b),
  vec3: (a: ExprInput, b: ExprInput, c: ExprInput): Expr => x.call('vec3', a, b, c),
  /** `rows` writes one item per line, which suits long tables. */
  list: (items: ExprInput[], opts: { rows?: boolean } = {}): Expr => make({ kind: 'list', items: items.map(expr), ...(opts.rows && items.length ? { multiline: true as const } : {}) }),
  /** An array: like a list, but it counts from 0. */
  array: (items: ExprInput[], opts: { rows?: boolean } = {}): Expr => ({ ...x.list(items, opts), array: 'square' }) as Expr,
  dictionary: (entries: [ExprInput, ExprInput][], opts: { rows?: boolean } = {}): Expr =>
    make({ kind: 'dictionary', items: entries.map(([k, v]) => make({ kind: 'pair', key: expr(k), value: expr(v) })), ...(opts.rows && entries.length ? { multiline: true as const } : {}) }),
};

/** A number in plain digits: Recipe has no 1e-7 notation. */
function decimal(v: number): string {
  const s = String(v);
  if (/^\d+\.\d+$/.test(s)) return s;
  if (/^\d+$/.test(s)) return `${s}.0`;
  const [digits, power] = s.split('e') as [string, string];
  const [whole, part = ''] = digits.split('.') as [string, string?];
  const p = Number(power);
  return p < 0 ? `0.${'0'.repeat(-p - 1)}${whole}${part}` : `${whole}${part.padEnd(p, '0')}.0`;
}

type Body = (b: BlockBuilder) => void;

/** Adds lines to a block. Every method returns the builder, so calls can be chained. */
export class BlockBuilder {
  private readonly lines: Stmt[] = [];
  private lead: string[] = [];

  private add(s: Stmt): this { if (this.lead.length) s.lead = this.lead; this.lead = []; this.lines.push(s); return this; }
  /** @internal */
  finish(): { body: Stmt[]; tail?: string[] } { return this.lead.length ? { body: this.lines, tail: this.lead } : { body: this.lines }; }

  /** A comment above the next line. */
  comment(text: string): this { this.lead.push(...commentLines(text)); return this; }
  /** A blank line before the next line. */
  gap(): this { this.lead.push(''); return this; }
  var(n: string, value?: ExprInput, t?: TypeInput): this { return this.add(make<Stmt>({ kind: 'var', name: name(n), ...(t ? { type: type(t) } : {}), ...(value === undefined ? {} : { value: expr(value) }) })); }
  /** set('score', 5) or set('score', 1, '+='). The target is Recipe code: 'self.pos.y', 'items(1)'. */
  set(target: ExprInput, value: ExprInput, op: AssignOp = '='): this { return this.add(make<Stmt>({ kind: 'assign', op, target: expr(target), value: expr(value) })); }
  /** Calls a function: do('log', x.text('hi')), or runs a call made with x: do(x.method('items', 'clear')). */
  do(call: string | (Expr & { kind: 'call' | 'method' }), ...args: ExprInput[]): this { return this.add(make<Stmt>({ kind: 'do', call: typeof call === 'string' ? x.call(call, ...args) : call })); }
  if(cond: ExprInput, then: Body, otherwise?: Body): this { return this.ifs([[cond, then]], otherwise); }
  /** if / elif / elif … / else. */
  ifs(branches: [ExprInput, Body][], otherwise?: Body): this {
    return this.add(make<Stmt>({ kind: 'if', branches: branches.map(([c, b]) => make({ kind: 'branch', cond: expr(c), ...block(b) })), ...(otherwise ? { otherwise: make({ kind: 'otherwise', ...block(otherwise) }) } : {}) }));
  }
  /** each('item', 'bag', …) or each(['i', 'item'], 'bag', …): the position (or the key of a map) comes first. */
  each(names: string | string[], source: ExprInput, body: Body): this { return this.add(make<Stmt>({ kind: 'each', names: [names].flat().map(name), source: expr(source), ...block(body) })); }
  range(n: string, from: ExprInput, to: ExprInput, body: Body, step?: ExprInput): this {
    return this.add(make<Stmt>({ kind: 'range', name: name(n), from: expr(from), to: expr(to), ...(step === undefined ? {} : { step: expr(step) }), ...block(body) }));
  }
  repeat(count: ExprInput, body: Body): this { return this.add(make<Stmt>({ kind: 'repeat', count: expr(count), ...block(body) })); }
  while(cond: ExprInput, body: Body): this { return this.add(make<Stmt>({ kind: 'while', cond: expr(cond), ...block(body) })); }
  match(subject: ExprInput, cases: [ExprInput[], Body][], otherwise?: Body): this {
    return this.add(make<Stmt>({ kind: 'match', subject: expr(subject), cases: cases.map(([v, b]) => make({ kind: 'case', values: v.map(expr), ...block(b) })), ...(otherwise ? { otherwise: make({ kind: 'otherwise', ...block(otherwise) }) } : {}) }));
  }
  stop(): this { return this.add(make<Stmt>({ kind: 'stop' })); }
  skip(): this { return this.add(make<Stmt>({ kind: 'skip' })); }
  return(value?: ExprInput): this { return this.add(make<Stmt>({ kind: 'return', ...(value === undefined ? {} : { value: expr(value) }) })); }
  emit(event: string, ...args: ExprInput[]): this { return this.add(make<Stmt>({ kind: 'emit', event: name(event), args: args.map(expr) })); }
}
function block(f: Body): { body: Stmt[]; tail?: string[] } { const b = new BlockBuilder(); f(b); return b.finish(); }

export interface BuildResult {
  doc: IrDocument;
  /** The text for the .recp file. */
  recp: string;
  /** The text for the .recp.ir.json file next to it. */
  ir: string;
  analysis: Analysis;
  /** Mistakes in names and types. Empty for a script that will build for every target. */
  diagnostics: Diagnostic[];
}

export class ScriptBuilder {
  private readonly scriptName: string;
  private readonly body: Decl[] = [];
  private head: string[] = [];
  private lead: string[] = [];

  constructor(n: string) { this.scriptName = name(n); }

  private add(d: Decl, block = false): this {
    // The usual layout: a blank line around blocks and before the first declaration, none between simple ones.
    const last = this.body.at(-1);
    const gap = !last || block || last.kind === 'fn' || last.kind === 'on';
    const lead = gap && this.lead[0] !== '' ? ['', ...this.lead] : this.lead;
    if (lead.length) d.lead = lead;
    this.lead = [];
    this.body.push(d);
    return this;
  }
  /** Comment lines at the very top of the file. */
  header(text: string): this { this.head.push(...commentLines(text)); return this; }
  /** A comment above the next declaration. */
  comment(text: string): this { this.lead.push(...commentLines(text)); return this; }
  const(n: string, value: ExprInput, t?: TypeInput): this { return this.add(make<Decl>({ kind: 'const', name: name(n), ...(t ? { type: type(t) } : {}), value: expr(value) })); }
  /** A value the engine's editor shows. `range` limits it there. */
  prop(n: string, value?: ExprInput, opts: { type?: TypeInput; range?: [number, number] } = {}): this {
    return this.add(make<Decl>({
      kind: 'prop', name: name(n), ...(opts.type ? { type: type(opts.type) } : {}), ...(value === undefined ? {} : { value: expr(value) }),
      ...(opts.range ? { min: expr(opts.range[0]), max: expr(opts.range[1]) } : {}),
    }));
  }
  var(n: string, value?: ExprInput, t?: TypeInput): this { return this.add(make<Decl>({ kind: 'var', name: name(n), ...(t ? { type: type(t) } : {}), ...(value === undefined ? {} : { value: expr(value) }) })); }
  enum(n: string, ...items: string[]): this { if (!items.length) throw new RecipeBuildError('An enum needs at least one value'); return this.add(make<Decl>({ kind: 'enum', name: name(n), items: items.map(name) })); }
  event(n: string, params: Record<string, TypeInput> = {}): this { return this.add(make<Decl>({ kind: 'event', name: name(n), params: parameters(params) })); }
  /** fn('heal', { amount: 'float' }, (b) => …, 'float'). A parameter can also be { type, value } to give it a default. */
  fn(n: string, params: Record<string, TypeInput | { type?: TypeInput; value: ExprInput }>, body: Body, returns?: TypeInput): this {
    return this.add(make<Decl>({ kind: 'fn', name: name(n), params: parameters(params), ...(returns ? { returns: type(returns) } : {}), ...block(body) }), true);
  }
  /** on('tick', (b) => …, { args: ['dt'] }) or on('press', (b) => …, { filter: 'jump' }). `of` hears another script: on('scored', …, { of: 'Coin' }). */
  on(event: string, body: Body, opts: { args?: string[]; filter?: string; of?: string } = {}): this {
    return this.add(make<Decl>({ kind: 'on', ...(opts.of === undefined ? {} : { of: name(opts.of) }), event: name(event), ...(opts.filter === undefined ? {} : { filter: opts.filter }), args: (opts.args ?? []).map(name), ...block(body) }), true);
  }

  /**
   * Finishes the script. Pass `previous` (the document of the last export) to keep node positions, and `ids` for repeatable
   * output. Throws only for input that has no spelling in Recipe; look at `diagnostics` for everything else.
   */
  build(opts: { ids?: IdSource; previous?: IrDocument } = {}): BuildResult {
    const raw = structuredCopy({ kind: 'script', id: '', name: this.scriptName, body: this.body, ...(this.head.length ? { lead: this.head } : {}), ...(this.lead.length ? { tail: this.lead } : {}) }) as unknown as Script;
    const fresh = randomIds();
    const seen = new Set<string>();
    walk(raw, (n) => { do n.id = fresh(); while (seen.has(n.id)); seen.add(n.id); });
    const { doc, diagnostics } = decodeValue({ ...makeDocument(raw) });
    if (!doc) throw new RecipeBuildError(diagnostics.map((d) => messageOf(d).text).join('\n'), diagnostics);
    // Through text and back: what is returned is exactly what reading the .recp file gives.
    const recp = printScript(doc.script);
    const again = parse(recp, opts);
    const analysis = analyze(again.doc.script, (id) => again.spans.get(id));
    return { doc: again.doc, recp, ir: encode(again.doc), analysis, diagnostics: analysis.diagnostics };
  }
}
function parameters(ps: Record<string, TypeInput | { type?: TypeInput; value: ExprInput }>): Param[] {
  return Object.entries(ps).map(([n, p]) => {
    if (typeof p === 'object' && 'value' in p && !('t' in p)) return make<Param>({ kind: 'param', name: name(n), ...(p.type ? { type: type(p.type) } : {}), value: expr(p.value) });
    return make<Param>({ kind: 'param', name: name(n), type: type(p as TypeInput) });
  });
}
const structuredCopy = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

/** Starts a new script. */
export const script = (n: string): ScriptBuilder => new ScriptBuilder(n);
