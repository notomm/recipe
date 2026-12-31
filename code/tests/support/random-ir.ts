// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Random trees, made from the node table. They follow the shape rules of the IR but not the type rules: any tree that has a
// spelling must survive the round trip, sensible or not.
import {
  ALSO_WORDS, ASSIGN_OPS, BINARY_OPS, HABIT_WORDS, KEYWORDS, loadable, needsParens, SPEC, UNARY_OPS,
  type AnyNode, type Category, type ChildField, type Expr, type IrDocument, type Node, type ScalarField, type TypeRef,
} from './core.ts';

export class RandomIr {
  private readonly random: () => number;
  private count = 0;
  private budget = 0;
  constructor(random: () => number) { this.random = random; }

  int(n: number): number { return Math.floor(this.random() * n); }
  chance(p: number): boolean { return this.random() < p; }
  pick<T>(xs: readonly T[]): T { return xs[this.int(xs.length)]!; }

  document(size = 60): IrDocument {
    this.budget = size;
    this.count = 0;
    const script = this.node('script', 0) as unknown as IrDocument['script'];
    const nodes: IrDocument['layout']['nodes'] = {};
    for (let i = 1; i <= this.count; i++) if (this.chance(0.3)) {
      nodes[`n${i}`] = {
        x: this.int(4000) - 2000, y: this.random() * 100, ...(this.chance(0.2) ? { color: '#a1B2c3' } : {}), ...(this.chance(0.2) ? { collapsed: true as const } : {}),
        ...(this.chance(0.2) ? { note: this.string() } : {}),
      };
    }
    const frames = Array.from({ length: this.int(3) }, (_, i) => ({ id: `f${i}`, x: 0, y: i, w: 300, h: 200, text: this.string() }));
    return loadable({ format: 'recipe-ir', version: 1, script, layout: { nodes, frames, ...(this.chance(0.5) ? { view: { x: 1, y: 2.5, zoom: 0.75 } } : {}) } });
  }

  private name(): string {
    const n = this.pick(['a', 'speed', 'Hero', '_x', 'item2', 'is_on', 'tag', 'dt', 'vec3', 'log', 'move_to', 'lerp', 'insert', 'smooth_to', 'at', 'by', 'times', 'range', 'from', 'dist', 'go_to', 'speed', 'constructor', '__proto__', 'toString', 'if_', 'onx']);
    return KEYWORDS.has(n) || Object.hasOwn(ALSO_WORDS, n) || Object.hasOwn(HABIT_WORDS, n) ? 'z' : n;
  }
  private string(): string {
    return Array.from({ length: this.int(7) }, () => this.pick(['a', ' ', '"', '\\', '{', '}', '#', '\n', '\r', '\t', "'", 'é', '日', '🍳', '\u2028', '\u0000', '\ud800', '//', '{x}', '\\n', ')', ' \u00a0'])).join('');
  }
  private lines(): string[] { return Array.from({ length: 1 + this.int(3) }, () => this.pick(['', '# note', '#', '#x', '# "quote" { ( [', '# var x = 1', '#\ttab', '# 日本'])); }
  private type(level = 0): TypeRef {
    const r = level > 3 ? 0 : this.int(10);
    const brackets = this.chance(0.5) ? { brackets: true as const } : {};
    if (r === 7) return { t: this.pick(['list', 'array'] as const), item: this.type(level + 1), ...brackets };
    if (r === 8) return { t: 'dictionary', key: this.type(level + 1), value: this.type(level + 1), ...brackets, ...(this.chance(0.3) ? { word: 'table' } : {}) };
    if (r === 9) { const of = this.type(level + 1); return of.t === 'optional' ? of : { t: 'optional', of }; }
    if (r === 5) return this.pick([{ t: 'float', word: 'decimal' }, { t: 'int', word: 'whole' }] as const);
    if (r === 6) return { t: 'enum', name: 'State' };
    return { t: this.pick(['float', 'int', 'bool', 'text', 'vec2', 'vec3', 'actor'] as const) };
  }
  private scalar(f: ScalarField): unknown {
    switch (f.scalar) {
      case 'flag': return true;
      case 'choice': return this.pick(f.choices!);
      case 'name': return this.name();
      case 'names': return Array.from({ length: this.int(3) }, () => this.name());
      case 'names1': return Array.from({ length: 1 + this.int(3) }, () => this.name());
      case 'string': return this.string();
      case 'bool': return this.chance(0.5);
      case 'int-text': return this.pick(['0', '7', '1_000', '007', '99999999999']);
      case 'float-text': return this.pick(['0.5', '1.0', '10_0.2_5', '3.14159', '20%', '0.5%']);
      case 'type': return this.type();
      case 'assign-op': return this.pick(ASSIGN_OPS);
      case 'binary-op': return this.pick(BINARY_OPS);
      case 'unary-op': return this.pick(UNARY_OPS);
      default: throw new Error(f.scalar);
    }
  }

  private kindFor(want: Category, only?: string[]): Node['kind'] {
    let kinds = (Object.keys(SPEC) as Node['kind'][]).filter((k) => SPEC[k].is.includes(want) && (!only || only.includes(k)));
    if (this.budget <= 0 && want === 'expr' && !only) kinds = ['int', 'float', 'text', 'bool', 'none', 'self', 'ref'];
    if (want === 'decl' && this.chance(0.4)) kinds = ['fn', 'on']; // most of a script is inside blocks
    return this.pick(kinds);
  }

  /** `plain`: inside a text, where everything has to stay on one line. */
  private node(want: Category, depth: number, opts: { only?: string[]; item?: boolean; plain?: boolean } = {}): AnyNode {
    this.budget--;
    const kind = this.kindFor(want, opts.only), spec = SPEC[kind];
    const n: AnyNode = { id: `n${++this.count}`, kind };
    const own = want !== 'expr' && want !== 'pair' && want !== 'param';
    if ((own || opts.item) && this.chance(0.25)) n['lead'] = this.lines();
    if ((own || opts.item) && this.chance(0.2)) n['trail'] = this.pick(['# end', '#', '# a "b" {c}']);
    const wide = !!spec.items && !opts.plain && this.chance(0.3);
    if (wide) n['multiline'] = true;
    for (const f of spec.fields) {
      if (f.optional && this.chance(0.5)) continue;
      if ('scalar' in f) { n[f.name] = this.scalar(f); continue; }
      n[f.name] = this.children(kind, f, depth, wide && spec.items === f.name, !!opts.plain);
    }
    if (spec.tail && (spec.items ? wide : own) && this.chance(0.2)) n['tail'] = this.lines();
    this.repair(n);
    if (want === 'expr' && this.chance(0.1)) n['paren'] = true;
    return n;
  }

  private children(kind: Node['kind'], f: ChildField, depth: number, item: boolean, plain: boolean): unknown {
    const only = kind === 'do' ? ['call', 'method'] : kind === 'assign' && f.name === 'target' ? ['ref', 'member', 'index'] : undefined;
    const make = (): AnyNode => this.node(f.child, depth + 1, { ...(only ? { only } : {}), item, plain: plain || kind === 'interp' });
    if (!f.many) return make();
    const most = this.budget <= 0 || depth > 12 ? 0 : kind === 'script' ? 8 : f.flow ? 5 : 3;
    return Array.from({ length: (f.min ?? 0) + this.int(most + 1) }, make);
  }

  /** Rules between the fields of one node. */
  private repair(n: AnyNode): void {
    if (n.kind === 'call' && n['name'] === 'range') n['name'] = 'z';
    if (n.kind === 'prop' && !n['min'] !== !n['max']) { delete n['min']; delete n['max']; }
    if (n.kind === 'if') { const first = (n['branches'] as AnyNode[])[0]!; delete first['lead']; delete first['trail']; }
    if (n.kind === 'interp') {
      const parts: AnyNode[] = [];
      for (const p of n['parts'] as AnyNode[]) {
        delete p['paren'];
        if (p.kind === 'text' && (!p['value'] || parts.at(-1)?.kind === 'text')) continue;
        parts.push(p);
      }
      if (parts.every((p) => p.kind === 'text')) parts.push({ id: `n${++this.count}`, kind: 'ref', name: 'extra' });
      n['parts'] = parts;
    }
    for (const slot of ['left', 'right', 'object', 'value'] as const) {
      const c = n[slot] as (Expr & { paren?: true }) | undefined;
      if (c && typeof c === 'object' && !Array.isArray(c) && c.paren && needsParens(n as unknown as Node, slot, c)) delete c.paren;
    }
  }
}
