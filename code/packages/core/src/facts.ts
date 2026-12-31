// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// What more than one target needs to know about a checked script, above all where a list has to be copied: in Recipe lists and
// dictionaries are values, in Godot they are shared.
import type { Decl, Expr, Node, Script, Stmt } from './ast.ts';
import { findFunction, findMember, findMethod, type Holder } from './builtins.ts';
import { plainNumber, type Analysis, type Scripts, type SymbolInfo } from './checker.ts';
import { children, walk } from './spec.ts';
import { isList, T, type Type } from './types.ts';

export type FnNode = Decl & { kind: 'fn' };
export type OnNode = Decl & { kind: 'on' };
export const isContainer = (t: Type): boolean => isList(t) || t.t === 'dictionary';
export const stripOptional = (t: Type): Type => (t.t === 'optional' ? t.of : t);

export class Facts {
  readonly script: Script;
  readonly a: Analysis;
  readonly scripts: Scripts | undefined;
  private readonly fns: Map<string, FnNode>;
  private readonly quiet = new Map<string, boolean>();
  private readonly loud = new Map<string, boolean>();
  constructor(script: Script, a: Analysis, scripts?: Scripts) {
    this.script = script; this.a = a; this.scripts = scripts;
    this.fns = new Map(script.body.filter((d): d is FnNode => d.kind === 'fn').map((d) => [d.name, d]));
  }

  typeOf(n: Node): Type { return this.a.types.get(n.id) ?? T.unknown; }
  /** What a name refers to, with the type it was declared with. Undefined for built-in names. */
  symbol(n: Node): SymbolInfo | undefined { return this.a.uses.get(n.id); }
  fn(name: string): FnNode | undefined { return this.fns.get(name); }
  holder(e: Expr): Holder { const t = stripOptional(this.typeOf(e)); return isList(t) ? 'list' : (t.t as Holder); }
  /** The variable an expression is a part of. */
  rootOf(e: Expr): (Expr & { kind: 'ref' }) | null { return e.kind === 'ref' ? e : e.kind === 'index' || e.kind === 'member' ? this.rootOf(e.object) : null; }
  /** Is this name one of the script's own variables, which a function can change while somebody else looks at them? */
  isShared(e: Expr): boolean { const r = this.rootOf(e), s = r && this.symbol(r); return !!s && (s.kind === 'var' || s.kind === 'prop'); }
  /** The values an `on Coin.scored` handler gets, without the sender. */
  heard(d: OnNode): Type[] {
    if (d.of === this.script.name) return (this.script.body.find((x) => x.kind === 'event' && x.name === d.event) as Decl & { kind: 'event' }).params.map((p) => this.typeOf(p));
    return this.scripts!.get(d.of!)!.events.get(d.event)!.map((p) => p.type);
  }

  /** Changes nothing of the script and sends nothing. */
  isQuiet(f: FnNode): boolean {
    let q = this.quiet.get(f.name);
    if (q !== undefined) return q;
    this.quiet.set(f.name, false);
    q = true;
    walk(f, (n) => {
      if (n.kind === 'assign' && (!this.rootOf(n.target) || this.isShared(n.target))) q = false;
      else if (n.kind === 'emit') q = false;
      else if (n.kind === 'call' && this.fns.has(n.name) && !this.isQuiet(this.fns.get(n.name)!)) q = false;
      else if (n.kind === 'method' && findMethod(this.holder(n.object), n.name)?.changes && this.isShared(n.object)) q = false;
    });
    this.quiet.set(f.name, q);
    return q;
  }
  /** Does working out this value do something others can notice? Then its turn matters. */
  acts(e: Node): boolean {
    let hit = false;
    walk(e, (n) => {
      if (n.kind !== 'call' || hit) return;
      const f = this.fns.get(n.name);
      if (!f) { hit = ACTS.has(findFunction(n.name)?.name ?? ''); return; }
      let l = this.loud.get(f.name);
      if (l === undefined) { this.loud.set(f.name, false); l = !this.isQuiet(f) || children(f).some((s) => this.acts(s)); this.loud.set(f.name, l); }
      hit = l;
    });
    return hit;
  }
  /** Stored values that something later in the same line may change, as in `points + double_points()`. They have to be read at
      their turn: most languages only look when they get to the plus. */
  changedLater(): Set<string> {
    const out = new Set<string>();
    walk(this.script, (n) => {
      if (n.kind === 'assign' || (n.kind === 'binary' && ['and', 'or', 'else'].includes(n.op))) return;
      const parts = children(n).flatMap((c) => (n.kind === 'dictionary' ? children(c) : [c])).filter((c): c is Expr => c.kind in EXPRESSIONS);
      parts.forEach((p, i) => {
        const stored = p.kind === 'ref' ? this.isShared(p) : this.isStored(p);
        if (stored && parts.slice(i + 1).some((q) => this.acts(q))) out.add(p.id);
      });
    });
    return out;
  }
  /** A value that costs nothing to look at twice. */
  isPlain(e: Expr): boolean { return ['int', 'float', 'text', 'bool', 'none', 'self', 'ref'].includes(e.kind) || plainNumber(e) !== null || (e.kind === 'member' && e.object.kind === 'ref' && this.symbol(e.object)?.kind === 'enum'); }

  isUsed(body: Stmt[], node: string, index?: number): boolean {
    let hit = false;
    for (const b of body) walk(b, (n) => { const u = n.kind === 'ref' && this.a.uses.get(n.id); if (u && u.node === node && u.index === index) hit = true; });
    return hit;
  }

  /** Is this the very list that is stored somewhere, and not one made just now? Then keeping it means copying it. */
  isStored(e: Expr): boolean {
    if (!isContainer(stripOptional(this.typeOf(e)))) return false;
    switch (e.kind) {
      case 'ref': case 'index': return true;
      case 'member': { const m = findMember(this.holder(e.object), e.name)?.name; return m !== 'keys' && (m !== 'values' || isContainer((this.typeOf(e) as { item: Type }).item)); }
      case 'method': return true;
      case 'binary': return e.op === 'else' && (this.isStored(e.left) || this.isStored(e.right));
      default: return false;
    }
  }
  /** `return kept`: a variable of the function itself can go as it is, nobody else has it. */
  returnsStored(e: Expr): boolean { return this.isStored(e) && !(e.kind === 'ref' && this.symbol(e)?.kind === 'local'); }
  /** Handing a list to a function: only a function that changes the script could notice that it is shared. */
  sharesInput(e: Expr, f: FnNode): boolean { return this.isStored(e) && this.isShared(e) && !this.isQuiet(f); }

  /** Can a loop go over the list itself? Not when something inside may change it. */
  loopIsSafe(s: Stmt & { kind: 'each' }): boolean {
    if (s.source.kind !== 'ref') return !this.isStored(s.source) || !this.isShared(s.source);
    const root = s.source.name;
    let safe = true;
    for (const b of s.body) walk(b, (n) => {
      if (n.kind === 'call' && this.fns.has(n.name) && !this.isQuiet(this.fns.get(n.name)!)) safe = false;
      else if (n.kind === 'emit' || (n.kind === 'assign' && this.rootOf(n.target)?.name === root) || (n.kind === 'method' && this.rootOf(n.object)?.name === root && findMethod(this.holder(n.object), n.name)?.changes)) safe = false;
    });
    return safe;
  }
  /** Is every bound of `for i in a to b` a whole number? */
  countsInts(s: Stmt & { kind: 'range' }): boolean { return [s.from, s.to, ...(s.step ? [s.step] : [])].every((e) => this.typeOf(e).t === 'int'); }
  /** Do these lines always return? */
  returns(body: Stmt[]): boolean {
    const s = body.at(-1);
    return s?.kind === 'return' || (s?.kind === 'if' && !!s.otherwise && s.branches.every((b) => this.returns(b.body)) && this.returns(s.otherwise.body)) || (s?.kind === 'match' && !!s.otherwise && s.cases.every((c) => this.returns(c.body)) && this.returns(s.otherwise.body));
  }
  /** Can a variable have this value from the beginning? Only when it depends on nothing that is set later. */
  isFixed(e: Expr): boolean {
    let fixed = true;
    walk(e, (n) => { if (n.kind === 'self' || (n.kind === 'ref' && !['const', 'enum', undefined].includes(this.symbol(n)?.kind)) || ((n.kind === 'call' || n.kind === 'method') && !(n.kind === 'call' && findFunction(n.name)?.fixed && !this.fns.has(n.name)))) fixed = false; });
    return fixed;
  }
}

const EXPRESSIONS: Partial<Record<Node['kind'], true>> = { int: true, float: true, text: true, interp: true, bool: true, none: true, self: true, ref: true, list: true, dictionary: true, call: true, method: true, member: true, index: true, unary: true, binary: true };

/** Built-in functions that do something besides giving a value. */
const ACTS = new Set(['log', 'move', 'look_at', 'go_to', 'go_toward', 'go_away_from', 'walk_with_keys', 'destroy', 'set_text', 'set_visible', 'restart_level']);

/** Takes off one pair of brackets when it goes around everything. For generated code, where texts are in "". */
export function withoutBrackets(c: string): string {
  if (!c.startsWith('(') || !c.endsWith(')')) return c;
  let depth = 0, text = false;
  for (let i = 0; i < c.length - 1; i++) {
    const ch = c[i];
    if (text) { if (ch === '\\') i++; else if (ch === '"') text = false; continue; }
    if (ch === '"') text = true;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return c;
  }
  return c.slice(1, -1);
}
