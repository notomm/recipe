// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Works out the type of everything and finds mistakes. Works on the tree, so scripts from text, from the node view and from
// the builder API get the same checks. Spans are added when the tree came from text.
import type { BinaryOp, Decl, Expr, Node, Script, Stmt, TypeRef } from './ast.ts';
import { CONSTANTS, eventName, EVENTS, findEvent, findFunction, findMember, findMethod, FUNCTIONS, MEMBERS, METHODS, type Builtin, type Holder, type SigType } from './builtins.ts';
import { makeDiagnostic, type Diagnostic, type Span, type TextEdit } from './diagnostics.ts';
import { ALSO_TYPES, SIMPLE_TYPES, walk } from './spec.ts';
import type { MessageId } from './strings/en.ts';
import {
  canBeKey, fits, hasDefault, hasUnknown, isList, itemRead, join, listOf, mapOf, optional, sameType, T, typeText, type Type,
} from './types.ts';

export type SymbolKind = 'const' | 'prop' | 'var' | 'fn' | 'event' | 'enum' | 'param' | 'local' | 'loop';
export interface SymbolInfo { name: string; kind: SymbolKind; type: Type; /** The node that declares it. */ node: string; /** `for a, b in`: which name. */ index?: number }
export interface FnInfo { params: Type[]; returns: Type }

export interface Analysis {
  diagnostics: Diagnostic[];
  /** The type of every expression, and of every const, prop, var and param node. */
  types: Map<string, Type>;
  /** What each name refers to: from the ID of a ref, call or emit node to its declaration. Builtins are not in it. */
  uses: Map<string, SymbolInfo>;
  fns: Map<string, FnInfo>;
  /** Names at the edge of the script. */
  symbols: Map<string, SymbolInfo>;
}
/** What other scripts can see of a script: its events and the types they send. */
export interface Outline { name: string; events: ReadonlyMap<string, { name: string; type: Type }[]> }
/** The other scripts of a project, by name. Without it, `on Coin.scored` is taken on trust. */
export type Scripts = ReadonlyMap<string, Outline>;
export type SpanSource = (id: string) => { span: Span; name?: Span; type?: Span } | undefined;

interface Sym extends SymbolInfo { order: number; used: boolean; decl: Node; /** For a loop position: the kind of list it counts in, and its name. */ counts?: { t: 'list' | 'array'; name: string } }
type Facts = { yes: Sym[]; no: Sym[] };
const NO_FACTS: Facts = { yes: [], no: [] };

/** Checks a script. `spans` finds the text position of a node (from `parse`). */
export function analyze(script: Script, spans?: SpanSource, scripts?: Scripts): Analysis {
  // Types flow both ways between functions, so a few rounds run until nothing changes; only the last one reports.
  let learned = new Learned();
  for (let round = 0; ; round++) {
    const pass = new Checker(script, learned, spans, scripts);
    pass.run();
    if (round >= 20 || pass.next.key() === learned.key()) { pass.finish(); return pass.result; }
    learned = pass.next;
  }
}

export function outline(script: Script): Outline {
  const { types } = analyze(script);
  return { name: script.name, events: new Map(script.body.filter((d) => d.kind === 'event').map((d) => [d.name, d.params.map((p) => ({ name: p.name, type: types.get(p.id) ?? T.unknown }))])) };
}

/** Types worked out from how things are used. Keys are node IDs. */
class Learned {
  params = new Map<string, Type>();
  returns = new Map<string, Type>();
  vars = new Map<string, Type>();
  assigned = new Map<string, Type>();
  add(where: 'params' | 'returns' | 'assigned', id: string, t: Type): void {
    const old = this[where].get(id);
    this[where].set(id, old ? (join(old, t) ?? old) : t);
  }
  key(): string { return JSON.stringify([this.params, this.returns, this.vars, this.assigned].map((m) => [...m].map(([k, t]) => [k, typeText(t)]))); }
}

class Checker {
  next = new Learned();
  result: Analysis;
  private readonly script: Script;
  private readonly learned: Learned;
  private readonly spans: SpanSource | undefined;
  private readonly scripts: Scripts | undefined;
  private top = new Map<string, Sym>();
  private scopes: Map<string, Sym>[] = [];
  /** Names known not to be none at this point. */
  private sure = new Set<Sym>();
  private fn: (Decl & { kind: 'fn' }) | null = null;
  private returned = false;
  private loops: { stops: boolean }[] = [];
  private touched = new Map<string, Set<string>>();
  /** Set while checking the starting value of a variable at the edge of the script. */
  private initOrder = Infinity;

  constructor(script: Script, learned: Learned, spans?: SpanSource, scripts?: Scripts) {
    this.script = script; this.learned = learned; this.spans = spans; this.scripts = scripts;
    this.result = { diagnostics: [], types: new Map(), uses: new Map(), fns: new Map(), symbols: new Map() };
  }

  // ------------------------------------------------------------ reporting

  private report(id: MessageId, args: Diagnostic['args'], n: Node, at: 'node' | 'name' | 'type' = 'node', fix?: (s: Span) => TextEdit[]): void {
    const s = this.spans?.(n.id), span = s && (at === 'node' ? s.span : (s[at] ?? s.span));
    if (this.result.diagnostics.some((d) => d.id === id && d.node === n.id && d.span?.start === span?.start)) return; // types are looked at more than once
    this.result.diagnostics.push(makeDiagnostic(id, args, { node: n.id, ...(span ? { span, ...(fix ? { fix: fix(span) } : {}) } : {}) }));
  }
  private missing(what: string, name: string, choices: Iterable<string>, n: Node, at: 'name' | 'type' = 'name'): void {
    const want = closest(name, choices);
    if (want) this.report('R2002', { what, name, want }, n, at, (s) => [{ start: s.start, end: s.end, text: want }]);
    else this.report('R2001', { what, name }, n, at);
  }

  // ------------------------------------------------------------ the script

  run(): void {
    this.script.body.forEach((d, order) => {
      if (d.kind === 'on') return;
      this.isFree(d.name, d, this.top);
      if (this.top.has(d.name)) return;
      this.top.set(d.name, { name: d.name, kind: d.kind, type: T.unknown, node: d.id, order, used: false, decl: d });
    });
    this.findTouched();
    for (const d of this.script.body) this.declare(d);
    for (const d of this.script.body) this.declaration(d);
  }

  finish(): void {
    for (const s of this.top.values()) {
      this.result.symbols.set(s.name, info(s));
      if (s.kind === 'var' && !s.used && !s.name.startsWith('_')) this.report('R4001', { name: s.name }, s.decl, 'name');
    }
    this.result.diagnostics.sort((a, b) => (a.span?.start ?? 0) - (b.span?.start ?? 0));
  }

  private isFree(name: string, n: Node, scope: Map<string, Sym>): boolean {
    // A variable may be called `angle` or `distance` like a function; only functions and events compete with the built-in ones.
    const calls = n.kind === 'fn' || n.kind === 'event';
    if ((calls && (name === 'range' || !!findFunction(name))) || CONSTANTS.has(name) || (SIMPLE_TYPES as readonly string[]).includes(name) || Object.hasOwn(ALSO_TYPES, name)) { this.report('R2004', { name }, n, 'name'); return false; }
    if (scope.has(name) || this.lookup(name)) { this.report('R2003', { name }, n, 'name'); return false; }
    // `var state: State` is fine: a type and a variable never meet.
    if (n.kind !== 'enum') this.capitals(name, [scope, ...this.scopes, this.top].flatMap((names) => [...names.values()].filter((x) => x.kind !== 'enum').map((x) => x.name)), n, 'name');
    return true;
  }
  /** `apple` and `Apple` are two names here and one in Unreal. */
  private capitals(name: string, others: Iterable<string>, n: Node, at: 'name' | 'node', id: 'R4010' | 'R4011' = 'R4010'): void {
    for (const other of others) if (other !== name && other.toLowerCase() === name.toLowerCase()) { this.report(id, { name, other }, n, at); return; }
  }
  private lookup(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) { const s = this.scopes[i]!.get(name); if (s) return s; }
    return this.scopes.length ? this.top.get(name) : undefined;
  }

  /** Which script variables each function can change, directly or through functions it calls. */
  private findTouched(): void {
    const calls = new Map<string, Set<string>>();
    for (const d of this.script.body) if (d.kind === 'fn') {
      const sets = new Set<string>(), to = new Set<string>();
      walk(d, (n) => { if (n.kind === 'assign' && n.target.kind === 'ref') sets.add(n.target.name); if (n.kind === 'call') to.add(n.name); });
      this.touched.set(d.name, sets);
      calls.set(d.name, to);
    }
    for (let changed = true; changed;) {
      changed = false;
      for (const [name, to] of calls) for (const c of to) for (const v of this.touched.get(c) ?? []) {
        const mine = this.touched.get(name)!;
        if (!mine.has(v)) { mine.add(v); changed = true; }
      }
    }
  }

  /** Types that are written down, or known from the round before. */
  private declare(d: Decl): void {
    if (d.kind === 'on') return;
    const sym = this.top.get(d.name)!;
    if (sym.decl !== d) return;
    if (d.kind === 'enum') sym.type = { t: 'enum', name: d.name };
    else if (d.kind === 'const' || d.kind === 'prop' || d.kind === 'var') sym.type = d.type ? this.typeOf(d.type, d) : (this.learned.vars.get(d.id) ?? T.unknown);
    else if (d.kind === 'fn') {
      const params = d.params.map((p) => (p.type ? this.typeOf(p.type, p) : (this.learned.params.get(p.id) ?? T.unknown)));
      const returns = d.returns ? this.typeOf(d.returns, d) : (this.learned.returns.get(d.id) ?? T.nothing);
      this.result.fns.set(d.name, { params, returns });
    }
  }

  private typeOf(t: TypeRef, n: Node): Type {
    switch (t.t) {
      case 'enum': {
        const s = this.top.get(t.name);
        if (s?.kind === 'enum') { s.used = true; return t; }
        this.missing('@type', t.name, [...SIMPLE_TYPES, ...[...this.top.values()].filter((x) => x.kind === 'enum').map((x) => x.name)], n, 'type');
        return T.unknown;
      }
      case 'list': case 'array': return { t: t.t, item: this.typeOf(t.item, n) };
      case 'dictionary': {
        const key = this.typeOf(t.key, n);
        if (!canBeKey(key)) this.report('R3020', { type: typeText(key) }, n, 'type');
        return mapOf(key, this.typeOf(t.value, n));
      }
      case 'optional': return optional(this.typeOf(t.of, n));
      default: return { t: t.t };
    }
  }

  private declaration(d: Decl): void {
    this.sure = new Set();
    this.scopes = [new Map()];
    switch (d.kind) {
      case 'const': case 'prop': case 'var': {
        this.initOrder = this.script.body.indexOf(d);
        const type = this.variable(d);
        this.initOrder = Infinity;
        const sym = this.top.get(d.name)!;
        if (sym.decl === d) { this.next.vars.set(d.id, type); if (!d.type) sym.type = type; }
        if (d.kind !== 'var' && d.value) this.fixedValue(d.value, d.kind, this.script.body.indexOf(d));
        if (d.kind === 'prop') this.range(d, type);
        break;
      }
      case 'enum': {
        const seen = new Set<string>();
        for (const i of d.items) { if (seen.has(i)) this.report('R2003', { name: i }, d); else this.capitals(i, seen, d, 'node'); seen.add(i); }
        break;
      }
      case 'event': this.params(d); break;
      case 'fn': {
        this.params(d);
        this.fn = d;
        this.returned = false;
        const ends = this.body(d, d);
        const info = this.result.fns.get(d.name);
        if (info && this.top.get(d.name)!.decl === d) {
          const gives = d.returns ? info.returns : (this.next.returns.get(d.id) ?? T.nothing);
          if (gives.t === 'none') this.report('R3004', { name: d.name }, d, 'name');
          if (gives.t !== 'nothing' && !ends) this.report('R3015', { name: d.name }, d, 'name');
          if (gives.t === 'unknown' && !this.result.diagnostics.length) this.report('R3004', { name: d.name }, d, 'name');
        }
        this.fn = null;
        break;
      }
      case 'on': this.handler(d); break;
    }
    this.scopes = [];
  }

  /** `on Coin.scored(points)`: the names and types that event brings, or null when they are not known. */
  private heard(d: Decl & { kind: 'on' }, of: string): { name: string; type: Type }[] | null {
    if (d.filter !== undefined) this.report('R2011', { name: `${of}.${d.event}` }, d, 'name');
    let events = this.scripts?.get(of)?.events;
    if (of === this.script.name) events = new Map(this.script.body.filter((x) => x.kind === 'event').map((x) => [x.name, x.params.map((p) => ({ name: p.name, type: p.type ? this.typeOf(p.type, p) : T.unknown }))]));
    else if (this.scripts && !events) { this.report('R2016', { name: of, event: d.event }, d, 'name'); return null; }
    if (!events) return null;
    const found = events.get(d.event);
    if (!found) { this.report('R2017', { script: of, name: d.event, list: [...events.keys()].join(', ') || '-' }, d, 'name'); return null; }
    if (of !== this.script.name) for (const p of found) { const e = enumIn(p.type); if (e) { this.report('R2018', { script: of, name: d.event, type: e }, d, 'name'); return null; } }
    return [...found, { name: 'sender', type: T.actor }];
  }
  private handler(d: Decl & { kind: 'on' }): void {
    if (d.of !== undefined) {
      const brings = this.heard(d, d.of), name = `${d.of}.${d.event}`;
      if (brings && d.args.length > brings.length) this.report('R2012', { name, want: brings.length, found: d.args.length }, d);
      if (this.script.body.find((o) => o.kind === 'on' && o.of === d.of && o.event === d.event) !== d) this.report('R2009', { name }, d, 'name');
      d.args.forEach((a, i) => this.define(a, 'param', brings?.[i]?.type ?? T.unknown, d, i));
      this.body(d, d);
      return;
    }
    const e = findEvent(d.event);
    if (!e) this.report('R2008', { name: d.event, list: [...EVENTS.keys()].join(', ') }, d, 'name');
    else {
      if (e.filter && !d.filter) this.report('R2010', { name: d.event }, d, 'name');
      if (!e.filter && d.filter !== undefined) this.report('R2011', { name: d.event }, d, 'name');
      if (d.args.length > e.args.length) this.report('R2012', { name: d.event, want: e.args.length, found: d.args.length }, d);
      const twin = this.script.body.find((o) => o.kind === 'on' && o.of === undefined && eventName(o.event) === eventName(d.event) && o.filter === d.filter);
      if (twin !== d) this.report('R2009', { name: d.event }, d, 'name');
    }
    d.args.forEach((name, i) => this.define(name, 'param', e?.args[i]?.type ?? T.unknown, d, i));
    this.body(d, d);
  }

  private params(d: Decl & { kind: 'fn' | 'event' }): void {
    const given = d.kind === 'fn' && this.top.get(d.name)?.decl === d ? this.result.fns.get(d.name)!.params : null;
    let optionalSeen = false;
    d.params.forEach((p, i) => {
      let type = given ? given[i]! : p.type ? this.typeOf(p.type, p) : T.unknown;
      if (p.value) {
        optionalSeen = true;
        const v = this.expr(p.value, p.type ? type : undefined);
        if (p.type) this.expectType(v, type, p.value);
        else { type = v; this.next.add('params', p.id, v); }
        this.fixedValue(p.value, 'value', Infinity);
      } else if (optionalSeen) this.report('R3032', { name: p.name }, p);
      if (hasUnknown(type) && !p.type) this.report('R3004', { name: p.name }, p);
      this.result.types.set(p.id, type);
      if (d.kind === 'fn') this.define(p.name, 'param', type, p);
      else if (d.params.findIndex((o) => o.name === p.name) !== i) this.report('R2003', { name: p.name }, p); // an event has no body, so its names only label its values
    });
  }

  /** The type of a const, prop or var line. */
  private variable(d: (Decl | Stmt) & { kind: 'const' | 'prop' | 'var' }): Type {
    let type: Type = d.type ? this.typeOf(d.type, d) : T.unknown;
    if (d.value) {
      const v = this.expr(d.value, d.type ? type : undefined);
      if (d.type) this.expectType(v, type, d.value);
      else {
        type = v;
        // `var timer = 0` that later gets 0.5 is a float; `var target = none` is whatever it is given later.
        const later = this.learned.assigned.get(d.id);
        if (later && ((v.t === 'int' && later.t === 'float') || v.t === 'none')) type = v.t === 'none' ? optional(later) : later;
        if (v.t === 'nothing') { this.noValue(d.value); type = T.unknown; }
        else if (type.t === 'none') { this.report('R3004', { name: d.name }, d, 'name'); type = T.unknown; }
        else if (isEmptyBracket(d.value)) this.report('R3005', { what: `@${d.value.kind as 'list' | 'dictionary'}`, want: d.value.kind === 'list' ? `var ${d.name}: ${d.value.array ? 'array' : 'list'}(int)` : `var ${d.name}: dictionary(text: int)` }, d);
      }
    } else if (!d.type) this.report('R3004', { name: d.name }, d, 'name');
    if (d.type?.t === 'actor') { this.report('R3018', {}, d, 'name'); type = optional(T.actor); }
    this.result.types.set(d.id, type);
    return type;
  }

  private range(d: Decl & { kind: 'prop' }, type: Type): void {
    if (!d.min || !d.max) return;
    this.expr(d.min);
    this.expr(d.max);
    if (type.t !== 'float' && type.t !== 'int') { if (type.t !== 'unknown') this.report('R3029', { name: d.name, type: typeText(type) }, d, 'name'); return; }
    const low = plainNumber(d.min), high = plainNumber(d.max), start = d.value && plainNumber(d.value);
    if (low === null) this.report('R3019', { what: '@prop' }, d.min);
    if (high === null) this.report('R3019', { what: '@prop' }, d.max);
    if (low === null || high === null) return;
    if (type.t === 'int') for (const e of [d.min, d.max]) this.expectType(this.expr(e), type, e);
    if (low > high) this.report('R3030', { name: d.name }, d);
    else if (typeof start === 'number' && (start < low || start > high)) this.report('R4005', { name: d.name }, d.value!);
  }

  /** Constants and property defaults are written into the engine's class definition, so they cannot run game code. */
  private fixedValue(e: Expr, what: 'const' | 'prop' | 'value', order: number): void {
    const bad = (n: Expr): void => this.report('R3019', { what: `@${what}` }, n);
    const visit = (n: Expr): void => {
      switch (n.kind) {
        case 'ref': {
          const s = this.top.get(n.name);
          if (s && s.kind !== 'const' && s.kind !== 'enum') bad(n);
          else if (s?.kind === 'const' && s.order >= order) this.report('R2013', { name: n.name }, n);
          return;
        }
        case 'call': if (findFunction(n.name)?.fixed) n.args.forEach(visit); else bad(n); return;
        case 'self': case 'method': case 'index': case 'interp': bad(n); return;
        case 'list': n.items.forEach(visit); return;
        case 'dictionary': n.items.forEach((p) => { visit(p.key); visit(p.value); }); return;
        case 'member': visit(n.object); return;
        case 'unary': visit(n.value); return;
        case 'binary': visit(n.left); visit(n.right); return;
        default:
      }
    };
    visit(e);
  }

  // ------------------------------------------------------------ names

  private define(name: string, kind: SymbolKind, type: Type, n: Node, index?: number, scope = this.scopes.at(-1)!): Sym {
    const sym: Sym = { name, kind, type, node: n.id, order: 0, used: false, decl: n, ...(index === undefined ? {} : { index }) };
    if (this.isFree(name, n, scope)) scope.set(name, sym);
    return sym;
  }
  /** `heatlh = 5` makes a new variable. Fine when it is meant, so this only asks, and only for names long enough to be sure. */
  private looksLikeTypo(s: Stmt & { kind: 'var' }): void {
    const others = this.names((x) => x.kind !== 'fn' && x.kind !== 'event' && x.kind !== 'enum').filter((n) => n.length > 3 && n.toLowerCase() !== s.name.toLowerCase() && !n.startsWith(s.name) && !s.name.startsWith(n) && n.replace(/\d+$/, '') !== s.name.replace(/\d+$/, ''));
    const want = s.name.length > 3 ? closest(s.name, others) : null;
    if (want && distance(s.name, want, 3) <= (s.name.length > 6 ? 2 : 1)) this.report('R4009', { name: s.name, want }, s, 'name', (x) => [{ start: x.start, end: x.end, text: want }]);
  }
  /** Reports a name nobody declared here. A variable of another function gets its own explanation. */
  private notHere(name: string, n: Node): boolean {
    for (const d of this.script.body) {
      if (d.kind !== 'fn' && d.kind !== 'on') continue;
      let there = false;
      walk(d, (x) => { if (x.kind === 'var' && x.name === name) there = true; });
      if (there) { this.report('R2015', { name, where: d.kind === 'fn' ? d.name : `"on ${d.of ? `${d.of}.` : ''}${d.event}"` }, n); return true; }
    }
    return false;
  }
  private use(name: string, n: Node): Sym | null {
    const s = this.lookup(name);
    if (!s) return null;
    s.used = true;
    this.result.uses.set(n.id, info(s));
    return s;
  }
  private names(filter: (s: Sym) => boolean): string[] {
    return [...this.top.values(), ...this.scopes.flatMap((s) => [...s.values()])].filter(filter).map((s) => s.name);
  }

  // ------------------------------------------------------------ statements

  /** Checks the lines of a block. True when the code after the block can never run. */
  private body(owner: Node & { body: Stmt[]; tail?: string[] }, header: Node): boolean {
    if (!owner.body.length) this.report('R4003', {}, header);
    this.scopes.push(new Map());
    let ends = false, told = false;
    for (const s of owner.body) {
      if (ends && !told) { this.report('R4002', {}, s); told = true; }
      ends = this.statement(s) || ends;
    }
    const left = this.scopes.pop()!;
    for (const s of [...left.values(), ...(this.scopes.length === 1 ? this.scopes[0]!.values() : [])]) if (s.kind === 'local' && !s.used && !s.name.startsWith('_')) this.report('R4001', { name: s.name }, s.decl, 'name');
    return ends;
  }

  private statement(s: Stmt): boolean {
    switch (s.kind) {
      case 'var': {
        const type = this.variable(s);
        if (s.bare) this.looksLikeTypo(s);
        // A bare variable belongs to the whole function. Made inside a block, an actor may still be missing after it.
        const nested = s.bare && this.scopes.length > 2 && type.t === 'actor';
        const sym = this.define(s.name, 'local', nested ? optional(type) : type, s, undefined, s.bare ? this.scopes[0] : undefined);
        if (nested) { this.result.types.set(s.id, sym.type); this.sure.add(sym); }
        if (type.t === 'optional' && s.value && this.isSure(s.value)) this.sure.add(sym);
        return false;
      }
      case 'assign': this.assign(s); return false;
      case 'do': this.expr(s.call); return false;
      case 'return': this.returns(s); return true;
      case 'stop': case 'skip': {
        const loop = this.loops.at(-1);
        if (!loop) this.report('R3016', { word: `"${s.kind}"` }, s);
        else if (s.kind === 'stop') loop.stops = true;
        return true;
      }
      case 'emit': {
        const e = this.use(s.event, s);
        if (e?.kind === 'event') {
          const params = (e.decl as Decl & { kind: 'event' }).params;
          this.args(s.event, s.args, params.map((p) => (p.type ? this.typeOf(p.type, p) : T.unknown)), 0, s);
        } else { this.missing('@event', s.event, this.names((x) => x.kind === 'event'), s); s.args.forEach((a) => this.expr(a)); }
        return false;
      }
      case 'if': {
        const outs: Set<Sym>[] = [];
        for (const b of s.branches) {
          const facts = this.condition(b.cond);
          const before = this.sure;
          this.sure = new Set([...before, ...facts.yes]);
          if (!this.body(b, b === s.branches[0] ? s : b)) outs.push(this.sure);
          this.sure = new Set([...before, ...facts.no]);
        }
        if (!s.otherwise || !this.body(s.otherwise, s.otherwise)) outs.push(this.sure);
        this.sure = new Set([...(outs[0] ?? [])].filter((x) => outs.every((o) => o.has(x))));
        return outs.length === 0;
      }
      case 'match': return this.match(s);
      case 'while': {
        const forever = s.cond.kind === 'bool' && s.cond.value;
        const loop = this.loop(s, () => this.condition(s.cond).yes);
        if (forever && !loop.stops && !this.returned) this.report('R4006', {}, s);
        return forever && !loop.stops;
      }
      case 'repeat': this.expectType(this.expr(s.count), T.int, s.count); this.loop(s, () => []); return false;
      case 'range': {
        const ends = [s.from, s.to, ...(s.step ? [s.step] : [])].map((e) => { const t = this.expr(e); this.expectType(t, T.float, e); return t; });
        if (s.step && plainNumber(s.step) === 0) this.report('R3017', {}, s.step);
        const type = ends.every((t) => t.t === 'int') ? T.int : ends.some((t) => t.t === 'float') ? T.float : T.unknown;
        this.loop(s, () => { this.define(s.name, 'loop', type, s); return []; });
        return false;
      }
      case 'each': {
        const type = this.expr(s.source);
        const types: Type[] = [];
        if (isList(type)) { if (s.names.length > 2) this.report('R3022', { found: s.names.length }, s, 'name'); types.push(...(s.names.length === 1 ? [type.item] : [T.int, type.item])); }
        else if (type.t === 'dictionary') { if (s.names.length !== 2) this.report('R3023', {}, s, 'name'); types.push(type.key, type.value); }
        else if (type.t === 'optional') this.mightBeNone(s.source);
        else if (type.t !== 'unknown') this.report('R3021', { type: typeText(type) }, s.source);
        this.loop(s, () => {
          s.names.forEach((n, i) => {
            const sym = this.define(n, 'loop', types[i] ?? T.unknown, s, i);
            if (isList(type) && i === 0 && s.names.length === 2) sym.counts = { t: type.t as 'list' | 'array', name: s.source.kind === 'ref' ? s.source.name : `@${type.t as 'list' | 'array'}` };
          });
          return [];
        });
        return false;
      }
    }
  }

  private loop(s: Stmt & { body: Stmt[] }, enter: () => Sym[]): { stops: boolean } {
    // The body can run again after its own changes, so a check made before the loop only counts if the body leaves it alone.
    const changed = new Set<string>();
    walk(s, (n) => {
      if (n.kind === 'assign' && n.target.kind === 'ref') changed.add(n.target.name);
      if (n.kind === 'var' && n.bare) changed.add(n.name);
      if (n.kind === 'call') for (const v of this.touched.get(n.name) ?? []) changed.add(v);
    });
    this.sure = new Set([...this.sure].filter((x) => !changed.has(x.name)));
    const after = this.sure, loop = { stops: false };
    this.scopes.push(new Map());
    this.sure = new Set([...after, ...enter()]);
    this.loops.push(loop);
    this.body(s, s);
    this.loops.pop();
    this.scopes.pop();
    this.sure = after;
    return loop;
  }

  private match(s: Stmt & { kind: 'match' }): boolean {
    const type = this.expr(s.subject), before = this.sure;
    if (type.t === 'optional') this.mightBeNone(s.subject);
    else if (!['int', 'text', 'bool', 'enum', 'unknown'].includes(type.t)) this.report('R3027', { type: typeText(type) }, s.subject);
    const seen = new Set<string>(), outs: Set<Sym>[] = [];
    for (const c of s.cases) {
      for (const v of c.values) {
        this.expectType(this.expr(v), type.t === 'optional' ? T.unknown : type, v);
        const key = fixedKey(v);
        if (key === null) this.report('R3025', {}, v);
        else if (seen.has(key)) this.report('R3026', {}, v);
        else seen.add(key);
      }
      this.sure = new Set(before);
      if (!this.body(c, c)) outs.push(this.sure);
    }
    this.sure = new Set(before);
    let all = !!s.otherwise;
    if (s.otherwise) { if (!this.body(s.otherwise, s.otherwise)) outs.push(this.sure); }
    else {
      const values = type.t === 'enum' ? ((this.top.get(type.name)?.decl as Decl & { kind: 'enum' })?.items ?? []).map((i) => `${type.name}.${i}`) : type.t === 'bool' ? ['true', 'false'] : null;
      const left = values?.filter((v) => !seen.has(v));
      if (left?.length) this.report('R4004', { list: left.join(', ') }, s);
      all = !!left && left.length === 0;
      if (!all) outs.push(this.sure);
    }
    this.sure = new Set([...(outs[0] ?? before)].filter((x) => outs.every((o) => o.has(x))));
    return all && outs.length === 0;
  }

  private returns(s: Stmt & { kind: 'return' }): void {
    this.returned = true;
    if (!this.fn) { if (s.value) { this.report('R3024', { what: '@"on" block' }, s.value); this.expr(s.value); } return; }
    const want = this.fn.returns ? this.result.fns.get(this.fn.name)?.returns : undefined;
    const got = s.value ? this.expr(s.value, want) : T.nothing;
    if (s.value && got.t === 'nothing') return this.noValue(s.value);
    if (want) { if (s.value) this.expectType(got, want, s.value); else this.report('R3014', { name: this.fn.name, want: typeText(want), found: '@nothing' }, s); return; }
    const old = this.next.returns.get(this.fn.id);
    if (old && (old.t === 'nothing') !== (got.t === 'nothing') || (old && !join(old, got))) {
      this.report('R3014', { name: this.fn.name, want: old!.t === 'nothing' ? '@nothing' : typeText(old!), found: got.t === 'nothing' ? '@nothing' : typeText(got) }, s);
    } else this.next.add('returns', this.fn.id, got);
  }

  private assign(s: Stmt & { kind: 'assign' }): void {
    const target = s.target;
    if (target.kind === 'ref') {
      const sym = this.lookup(target.name);
      if (!sym) {
        const want = closest(target.name, this.names((x) => x.kind === 'var' || x.kind === 'prop' || x.kind === 'local'));
        if (this.notHere(target.name, target)) { this.expr(s.value); return; }
        if (want) this.missing('@variable', target.name, [want], target);
        else this.report('R2005', { name: target.name }, target);
        this.expr(s.value);
        return;
      }
      const wasUsed = sym.used;
      this.use(target.name, target);
      if (s.op === '=') sym.used = wasUsed; // only setting a variable is not using it
      this.canChange(sym, target);
      const type = this.expr(s.value, s.op === '=' ? sym.type : undefined);
      this.result.types.set(target.id, sym.type);
      let got = type;
      if (s.op !== '=') got = this.operator(s.op[0] as BinaryOp, this.sure.has(sym) && sym.type.t === 'optional' ? sym.type.of : sym.type, type, s, target, s.value);
      if (got.t === 'nothing') this.noValue(s.value);
      const decl = sym.decl;
      if ((decl.kind === 'var' || decl.kind === 'prop') && !decl.type) this.next.add('assigned', decl.id, got);
      this.expectType(got, sym.type, s.value);
      if (s.op === '=') { if (got.t !== 'optional' && got.t !== 'none' && got.t !== 'unknown' || this.isSure(s.value)) this.sure.add(sym); else this.sure.delete(sym); }
      return;
    }
    if (target.kind !== 'index' && target.kind !== 'member') { this.report('R3035', {}, target); return; }
    const want = this.place(target);
    const value = this.expr(s.value, s.op === '=' ? want : undefined);
    const got = s.op === '=' ? value : this.operator(s.op[0] as BinaryOp, want, value, s, target, s.value);
    this.expectType(got, want, s.value);
  }

  private canChange(sym: Sym, n: Node): void {
    if (sym.kind === 'param') this.report('R3012', { name: sym.name }, n);
    else if (sym.kind === 'const') this.report('R3011', { name: sym.name }, n);
    else if (sym.kind === 'loop') this.report('R3034', { name: sym.name }, n);
    else if (sym.kind === 'fn' || sym.kind === 'event' || sym.kind === 'enum') this.report('R3035', {}, n);
  }

  /** The type of something that is about to be changed: `items[1]`, `pos.x`, `self.pos.y`. */
  private place(e: Expr & { kind: 'index' | 'member' }): Type {
    if (e.kind === 'index') {
      const holder = this.expr(e.object), read = this.index(e, holder);
      if (holder.t !== 'optional' && holder.t !== 'unknown') this.checkPlace(e.object);
      // Writing puts in the item itself; for a map that is also how an entry is made.
      const item = holder.t === 'dictionary' ? holder.value : isList(holder) ? holder.item : read;
      this.result.types.set(e.id, item);
      return item;
    }
    const t = this.expr(e);
    this.checkPlace(e);
    return t;
  }
  /** Can this be changed? Its types are already known. */
  private checkPlace(e: Expr): void {
    if (e.kind === 'ref') { const s = this.lookup(e.name); if (s) this.canChange(s, e); }
    else if (e.kind === 'index') {
      const h = this.result.types.get(e.object.id);
      if (h?.t === 'dictionary') this.report('R3035', {}, e); else this.checkPlace(e.object);
    } else if (e.kind === 'member') {
      const h = this.result.types.get(e.object.id) ?? T.unknown;
      if (h.t === 'unknown' || h.t === 'optional') return;
      if (!(h.t in MEMBERS) || !findMember(h.t as Holder, e.name)?.canSet) this.report('R3035', {}, e, 'name');
      else if (h.t !== 'actor') this.checkPlace(e.object);
    } else this.report('R3035', {}, e);
  }

  // ------------------------------------------------------------ expressions

  private expr(e: Expr, want?: Type): Type {
    const t = this.typeOfExpr(e, want);
    this.result.types.set(e.id, t);
    return t;
  }

  /** `want` is the type the place asks for. It only matters for brackets: list(1, 2) can be a list of float. */
  private typeOfExpr(e: Expr, want?: Type): Type {
    switch (e.kind) {
      case 'int': if (Number(e.value.replaceAll('_', '')) > 2147483647) this.report('R3028', { name: e.value }, e); return T.int;
      case 'float': return T.float;
      case 'text': return T.text;
      case 'bool': return T.bool;
      case 'none': return T.none;
      case 'self': return T.actor;
      case 'interp': for (const p of e.parts) if (this.expr(p).t === 'nothing') this.noValue(p); return T.text;
      case 'ref': return this.ref(e);
      case 'list': {
        const place = want?.t === 'optional' ? want.of : want, item = place && isList(place) ? place.item : undefined;
        return { t: e.array ? 'array' : 'list', item: this.items(e.items, item, 'list', e) };
      }
      case 'dictionary': {
        const m = want?.t === 'dictionary' ? want : want?.t === 'optional' && want.of.t === 'dictionary' ? want.of : undefined;
        const key = this.items(e.items.map((p) => p.key), m?.key, 'dictionary', e), value = this.items(e.items.map((p) => p.value), m?.value, 'dictionary', e);
        if (!canBeKey(key)) this.report('R3020', { type: typeText(key) }, e);
        const texts: string[] = [];
        for (const { key: k } of e.items) if (k.kind === 'text') { this.capitals(k.value, texts, k, 'node', 'R4011'); texts.push(k.value); }
        return mapOf(key, value);
      }
      case 'call': return this.call(e);
      case 'method': return this.method(e);
      case 'member': return this.member(e);
      case 'index': return this.index(e, this.expr(e.object));
      case 'unary': {
        if (e.op === 'not') { this.condition(e.value); return T.bool; }
        const t = this.expr(e.value);
        if (t.t === 'optional') { this.mightBeNone(e.value); return t.of; }
        if (['float', 'int', 'vec2', 'vec3', 'unknown'].includes(t.t)) return t;
        this.report('R3001', { want: 'float', found: typeText(t) }, e.value);
        return T.unknown;
      }
      case 'binary': return this.binary(e);
    }
  }

  private items(es: Expr[], want: Type | undefined, what: 'list' | 'dictionary', owner: Expr): Type {
    if (want && !hasUnknown(want)) { for (const x of es) this.expectType(this.expr(x, want), want, x); return want; }
    let type: Type = T.unknown;
    for (const x of es) {
      const t = this.expr(x);
      if (t.t === 'nothing') { this.noValue(x); continue; }
      const both = join(type, t);
      if (both) type = both;
      else { this.report('R3006', { what: `@${what}`, left: typeText(type), right: typeText(t) }, x); break; }
    }
    if (type.t === 'none') { this.report('R3004', { name: `@${what}` }, owner); return T.unknown; }
    return type;
  }

  private ref(e: Expr & { kind: 'ref' }): Type {
    const c = CONSTANTS.get(e.name);
    if (c) return c.type;
    const s = this.use(e.name, e);
    if (!s) {
      if (findFunction(e.name)) this.report('R2006', { name: e.name }, e);
      else if (!this.notHere(e.name, e)) this.missing('@variable', e.name, [...this.names((x) => x.kind !== 'fn' && x.kind !== 'event'), ...CONSTANTS.keys()], e);
      return T.unknown;
    }
    if (s.kind === 'fn') { this.report('R2006', { name: e.name }, e); return T.unknown; }
    if (s.kind === 'enum') { this.report('R2014', { name: e.name, want: `${e.name}.${(s.decl as Decl & { kind: 'enum' }).items[0]}` }, e); return T.unknown; }
    if (s.kind === 'event') { this.report('R2001', { what: '@variable', name: e.name }, e); return T.unknown; }
    if (s.kind === 'var' && s.order >= this.initOrder) this.report('R2013', { name: e.name }, e);
    return s.type.t === 'optional' && this.sure.has(s) ? s.type.of : s.type;
  }

  private call(e: Expr & { kind: 'call' }): Type {
    const b = this.lookup(e.name) ? undefined : findFunction(e.name);
    if (b) return this.builtin(b, e.args, e, {});
    const s = this.use(e.name, e);
    const f = s?.kind === 'fn' ? this.result.fns.get(e.name) : undefined;
    if (!s || !f) {
      if (s) this.report('R2007', { name: e.name }, e, 'name');
      else this.missing('@function', e.name, [...FUNCTIONS.keys(), ...this.names((x) => x.kind === 'fn')], e);
      e.args.forEach((a) => this.expr(a));
      return T.unknown;
    }
    const params = (s.decl as Decl & { kind: 'fn' }).params;
    const got = this.args(e.name, e.args, f.params, params.filter((p) => p.value).length, e);
    got.forEach((t, i) => { const p = params[i]; if (p && !p.type && t.t !== 'nothing') this.next.add('params', p.id, t); });
    const changes = this.touched.get(e.name);
    if (changes?.size) this.sure = new Set([...this.sure].filter((x) => !(x.kind === 'var' || x.kind === 'prop') || !changes.has(x.name)));
    return f.returns;
  }

  /** Checks the values of a call against the types it takes. The last `free` of them may be left out. */
  private args(name: string, args: Expr[], params: Type[], free: number, n: Node): Type[] {
    if (args.length > params.length || args.length < params.length - free) {
      this.report('R3007', { name, want: free ? `${params.length - free}-${params.length}` : params.length, found: args.length }, n, 'name');
    }
    return args.map((a, i) => { const t = this.expr(a, params[i]); if (params[i]) this.expectType(t, params[i], a); return t; });
  }

  private builtin(b: Builtin, args: Expr[], n: Expr, holes: Partial<Record<string, Type>>): Type {
    const least = b.params.filter((p) => !p.optional).length;
    if (args.length > b.params.length || args.length < least) this.report('R3007', { name: b.name, want: least === b.params.length ? least : `${least}-${b.params.length}`, found: args.length }, n, 'name');
    const fill = (t: SigType): Type | undefined => ('hole' in t ? holes[t.hole] : t);
    const generic: { t: Type; e: Expr }[] = [];
    let hole: 'N' | 'V' | 'D' | null = null;
    args.forEach((a, i) => {
      const p = b.params[i]?.type;
      const t = this.expr(a, p && fill(p));
      if (t.t === 'nothing') { this.noValue(a); return; }
      if (!p) return;
      if ('hole' in p && p.hole === 'place') {
        if (t.t === 'optional') this.mightBeNone(a);
        else if (!['actor', 'vec3', 'unknown'].includes(t.t)) this.report('R3001', { want: 'actor', found: typeText(t) }, a);
        return;
      }
      if ('hole' in p && (p.hole === 'N' || p.hole === 'V' || p.hole === 'D')) { hole = p.hole; generic.push({ t, e: a }); }
      else if (!('hole' in p && p.hole === 'any')) this.expectType(t, fill(p) ?? T.unknown, a);
    });
    let same: Type = T.unknown;
    for (const { t, e } of generic) {
      if (t.t === 'optional') { this.mightBeNone(e); continue; }
      const allowed = hole === 'N' ? ['float', 'int'] : hole === 'V' ? ['float', 'int', 'vec2', 'vec3'] : ['vec2', 'vec3'];
      const both: Type | null = t.t === 'unknown' ? same : allowed.includes(t.t) ? join(same, t) : null;
      if (both) same = both;
      else this.report('R3001', { want: same.t === 'unknown' ? (hole === 'D' ? 'vec3' : 'float') : typeText(same), found: typeText(t) }, e);
    }
    if ('hole' in b.returns && (b.returns.hole === 'N' || b.returns.hole === 'V' || b.returns.hole === 'D')) return b.returns.hole === 'V' && same.t === 'int' ? T.float : same;
    return fill(b.returns) ?? T.unknown;
  }

  private holder(e: Expr, t: Type): Holder | null {
    if (t.t === 'optional') { this.mightBeNone(e); return null; }
    if (t.t === 'nothing') { this.noValue(e); return null; }
    return isList(t) ? 'list' : t.t !== 'unknown' && Object.hasOwn(MEMBERS, t.t) ? (t.t as Holder) : null;
  }
  private holesOf(t: Type): Partial<Record<string, Type>> {
    return isList(t) ? { item: t.item, 'item-read': itemRead(t.item), items: t } : t.t === 'dictionary' ? { key: t.key, value: t.value, keys: listOf(t.key), values: listOf(t.value) } : { same: t };
  }

  private method(e: Expr & { kind: 'method' }): Type {
    const on = this.expr(e.object), h = this.holder(e.object, on);
    const b = h && findMethod(h, e.name);
    if (!h || !b) {
      if (h || !['unknown', 'optional', 'nothing'].includes(on.t)) this.noMember(on, e.name, h ? [...METHODS[h].keys(), ...MEMBERS[h].keys()] : [], e);
      e.args.forEach((a) => this.expr(a));
      return T.unknown;
    }
    if (b.changes) this.checkPlace(e.object);
    if (b.name === 'join' && isList(on) && on.item.t !== 'text' && on.item.t !== 'unknown') this.report('R3001', { want: 'list of text', found: typeText(on) }, e.object);
    if (b.name === 'sort' && isList(on) && !['float', 'int', 'text', 'unknown'].includes(on.item.t)) this.report('R3001', { want: 'list of float', found: typeText(on) }, e.object);
    const at = b.name === 'insert' ? e.args[1] : b.name === 'remove_at' ? e.args[0] : undefined;
    if (at && isList(on)) this.position(at, on, e.object);
    return this.builtin(b, e.args, e, this.holesOf(on));
  }

  private member(e: Expr & { kind: 'member' }): Type {
    if (e.object.kind === 'ref') {
      const s = this.lookup(e.object.name);
      if (s?.kind === 'enum') {
        this.use(e.object.name, e.object);
        this.result.types.set(e.object.id, s.type);
        const items = (s.decl as Decl & { kind: 'enum' }).items;
        if (!items.includes(e.name)) this.noMember(s.type, e.name, items, e);
        return s.type;
      }
    }
    const on = this.expr(e.object), h = this.holder(e.object, on);
    if (!h) { if (!['unknown', 'optional', 'nothing'].includes(on.t)) this.noMember(on, e.name, [], e); return T.unknown; }
    const m = findMember(h, e.name);
    if (!m) { this.noMember(on, e.name, [...MEMBERS[h].keys(), ...METHODS[h].keys()], e); return T.unknown; }
    return 'hole' in m.type ? (this.holesOf(on)[m.type.hole] ?? T.unknown) : m.type;
  }
  private noMember(on: Type, name: string, choices: string[], n: Expr): void {
    const want = closest(name, choices);
    if (want) this.report('R3009', { type: typeText(on), name, want }, n, 'name', (s) => [{ start: s.start, end: s.end, text: want }]);
    else this.report('R3008', { type: typeText(on), name }, n, 'name');
  }

  private index(e: Expr & { kind: 'index' }, on: Type): Type {
    if (on.t === 'dictionary') { this.expectType(this.expr(e.index, on.key), on.key, e.index); return optional(on.value); }
    const i = this.expr(e.index);
    if (isList(on)) {
      this.expectType(i, T.int, e.index);
      const array = on.t === 'array';
      if (array !== !!e.square) this.report(array ? 'R3037' : 'R3036', { name: e.object.kind === 'ref' ? e.object.name : `@${on.t as 'list' | 'array'}` }, e, 'node', () => this.otherBrackets(e, array));
      else this.position(e.index, on, e.object);
      return itemRead(on.item);
    }
    if (on.t === 'optional') this.mightBeNone(e.object);
    else if (on.t !== 'unknown') this.report('R3008', { type: typeText(on), name: '[ ]' }, e);
    return T.unknown;
  }
/** Checks a position: not before the first item, and not counted in a list that starts elsewhere. */
  private position(i: Expr, on: Type, owner: Expr): void {
    const n = plainNumber(i), array = on.t === 'array';
    if (n !== null && n < (array ? 0 : 1)) this.report(array ? 'R3038' : 'R3013', { found: n }, i);
    const from = i.kind === 'ref' ? this.lookup(i.name)?.counts : undefined;
    if (from && from.t !== on.t) this.report('R4008', { name: (i as { name: string }).name, from: from.name, base: array ? 1 : 0, to: owner.kind === 'ref' ? owner.name : `@${on.t as 'list' | 'array'}`, other: array ? 0 : 1 }, i);
  }
  /** The edits that turn bag[0] into bag(1), or row(1) into row[0]. */
  private otherBrackets(e: Expr & { kind: 'index' }, square: boolean): TextEdit[] {
    const whole = this.spans?.(e.id)?.span, inner = this.spans?.(e.index.id)?.span;
    if (!whole || !inner) return [];
    const n = plainNumber(e.index), edits = [{ start: inner.start - 1, end: inner.start, text: square ? '[' : '(' }, { start: whole.end - 1, end: whole.end, text: square ? ']' : ')' }];
    return n === null ? edits : [edits[0]!, { start: inner.start, end: inner.end, text: String(square ? Math.max(0, n - 1) : n + 1) }, edits[1]!];
  }

  private binary(e: Expr & { kind: 'binary' }): Type {
    if (e.op === 'and' || e.op === 'or') { this.condition(e); return T.bool; }
    const left = this.expr(e.left);
    if (e.op === 'else') {
      const inner = left.t === 'optional' ? left.of : left;
      const right = this.expr(e.right, inner);
      if (left.t === 'nothing') { this.noValue(e.left); return right; }
      if (left.t !== 'optional' && left.t !== 'none' && left.t !== 'unknown') this.report('R4007', {}, e.right);
      const both = left.t === 'none' ? right : join(inner, right);
      if (!both || right.t === 'nothing') { this.expectType(right, inner, e.right); return inner; }
      return both;
    }
    return this.operator(e.op, left, this.expr(e.right), e, e.left, e.right);
  }

  private operator(op: BinaryOp, l: Type, r: Type, n: Node, le: Expr, re: Expr): Type {
    if (l.t === 'nothing') { this.noValue(le); l = T.unknown; }
    if (r.t === 'nothing') { this.noValue(re); r = T.unknown; }
    if (op === '+' && (l.t === 'text' || r.t === 'text')) return T.text; // joins anything to a text, written the way log writes it
    const compare = op === '==' || op === '!=' || op === '<' || op === '<=' || op === '>' || op === '>=';
    if (op === '==' || op === '!=') {
      const both = join(l, r), plain = both?.t === 'optional' ? both.of : both;
      if (!plain || isList(plain) || plain.t === 'dictionary') this.wrong(op, l, r, n);
      return T.bool;
    }
    if (l.t === 'optional') { this.mightBeNone(le); l = l.of; }
    if (r.t === 'optional') { this.mightBeNone(re); r = r.of; }
    if (l.t === 'unknown' || r.t === 'unknown') {
      if (compare) return T.bool;
      const known = l.t === 'unknown' ? r : l;
      return op === '/' && (known.t === 'int' || known.t === 'float') && l.t !== 'unknown' ? T.float : T.unknown;
    }
    const number = (t: Type): boolean => t.t === 'float' || t.t === 'int', vector = (t: Type): boolean => t.t === 'vec2' || t.t === 'vec3';
    if (number(l) && number(r)) return compare ? T.bool : op === '/' ? T.float : l.t === 'int' && r.t === 'int' ? T.int : T.float;
    if (!compare) {
      if ((op === '+' || op === '-') && vector(l) && sameType(l, r)) return l;
      if ((op === '*' || op === 'of' || op === '/') && vector(l) && number(r)) return l;
      if ((op === '*' || op === 'of') && number(l) && vector(r)) return r;
    }
    this.wrong(op, l, r, n);
    return compare ? T.bool : T.unknown;
  }
  private wrong(op: string, l: Type, r: Type, n: Node): void { this.report('R3002', { op: op === '==' ? '=' : op, left: typeText(l), right: typeText(r) }, n); }

  /** Checks a condition and says which names are known not to be none when it is true, and when it is false. */
  private condition(e: Expr): Facts {
    if (e.kind === 'unary' && e.op === 'not') { const f = this.condition(e.value); this.result.types.set(e.id, T.bool); return { yes: f.no, no: f.yes }; }
    if (e.kind === 'binary' && (e.op === 'and' || e.op === 'or')) {
      const l = this.condition(e.left), before = this.sure;
      this.sure = new Set([...before, ...(e.op === 'and' ? l.yes : l.no)]);
      const r = this.condition(e.right);
      this.sure = before;
      this.result.types.set(e.id, T.bool);
      return e.op === 'and' ? { yes: [...l.yes, ...r.yes], no: [] } : { yes: [], no: [...l.no, ...r.no] };
    }
    const t = this.expr(e);
    if (t.t !== 'bool' && t.t !== 'unknown') {
      const name = e.kind === 'ref' ? e.name : 'x';
      this.report('R3033', { found: typeText(t), want: t.t === 'optional' ? `${name} != none` : t.t === 'text' ? `${name} != ""` : `${name} > 0` }, e);
    }
    if (e.kind === 'binary' && (e.op === '==' || e.op === '!=')) {
      const side = e.right.kind === 'none' ? e.left : e.left.kind === 'none' ? e.right : null;
      const s = side?.kind === 'ref' ? this.lookup(side.name) : undefined;
      if (s) return e.op === '!=' ? { yes: [s], no: [] } : { yes: [], no: [s] };
    }
    return NO_FACTS;
  }

  private isSure(e: Expr): boolean { const t = this.result.types.get(e.id); return !!t && t.t !== 'optional' && t.t !== 'none' && t.t !== 'unknown' && t.t !== 'nothing'; }
  private mightBeNone(e: Expr): void { this.report('R3010', { name: e.kind === 'ref' ? e.name : 'x' }, e); }
  private noValue(e: Expr): void { this.report('R3031', { name: e.kind === 'call' || e.kind === 'method' ? e.name : '@This line' }, e); }

  private expectType(got: Type, want: Type, n: Expr): void {
    if (got.t === 'nothing') return this.noValue(n);
    if (fits(got, want)) return;
    if (got.t === 'optional' && fits(got.of, want)) return this.mightBeNone(n);
    this.report('R3001', { want: typeText(want), found: typeText(got) }, n);
  }
}

const info = (s: Sym): SymbolInfo => ({ name: s.name, kind: s.kind, type: s.type, node: s.node, ...(s.index === undefined ? {} : { index: s.index }) });
const isEmptyBracket = (e: Expr): boolean => (e.kind === 'list' || e.kind === 'dictionary') && e.items.length === 0;

/** The value of `5`, `0.5` or `-5`; null for anything else. */
export function plainNumber(e: Expr): number | null {
  if (e.kind === 'int' || e.kind === 'float') return e.value.endsWith('%') ? Number(e.value.slice(0, -1).replaceAll('_', '')) / 100 : Number(e.value.replaceAll('_', ''));
  if (e.kind === 'unary' && e.op === '-') { const n = plainNumber(e.value); return n === null ? null : -n; }
  return null;
}
/** A key for values allowed in `case`, equal for equal values. */
function fixedKey(e: Expr): string | null {
  const n = plainNumber(e);
  if (n !== null) return String(n);
  if (e.kind === 'text') return JSON.stringify(e.value);
  if (e.kind === 'bool') return String(e.value);
  if (e.kind === 'member' && e.object.kind === 'ref') return `${e.object.name}.${e.name}`;
  return null;
}

/** The choice that looks most like a mistyped name, if any is close enough. */
export function closest(name: string, choices: Iterable<string>): string | null {
  let best: string | null = null, score = Math.max(1, Math.floor(name.length / 3)) + 1;
  for (const c of choices) {
    if (c === name) continue;
    const d = distance(name.toLowerCase(), c.toLowerCase(), score);
    if (d < score) { best = c; score = d; }
  }
  return best;
}
/** Edits needed to turn a into b, counting a swap of two neighbours as one. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) >= limit) return limit;
  let prev2: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let d = Math.min(row[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      row.push(d);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]!;
}
export { hasDefault };

/** The name of the first enum inside a type. */
function enumIn(t: Type): string | null {
  if (t.t === 'enum') return t.name;
  if (isList(t)) return enumIn(t.item);
  if (t.t === 'dictionary') return enumIn(t.key) ?? enumIn(t.value);
  return t.t === 'optional' ? enumIn(t.of) : null;
}
