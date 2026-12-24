// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Runs a checked script. Small and direct on purpose: this is what "the script means", not a fast way to run it.
import {
  ALSO_CALLED, analyze, eventName, EVENTS, findMember, findMethod, hasErrors, makeDiagnostic, MEMBERS, messageOf, plainNumber, walk,
  type Analysis, type BinaryOp, type Decl, type Diagnostic, type Expr, type Holder, type IrDocument, type MessageId, type Node, type Scripts, type Stmt, type Type,
} from '@kitchen-suite/recipe-core';
import { functions, listMethods, dictionaryMethods, modulo, readMember, type Context } from './library.ts';
import { add, alive, copy, isActor, isVec, same, scale, show, sub, vec, type Actor, type EnumValue, type Value, type Vec } from './values.ts';
import { World } from './world.ts';

export interface RunnerOptions {
  world?: World;
  self?: Actor;
  /** The other scripts, when this one hears their events. */
  scripts?: Scripts;
  /** Values set in the engine's editor. */
  props?: Record<string, Value>;
  /** A loop that runs more often than this is stopped (R6003). */
  maxLoops?: number;
}
type Signal = 'stop' | 'skip' | { value: Value } | undefined;
type Scope = Map<string, Value>;
class Abort extends Error {}
const MAX_CALLS = 200;

export class Runner {
  readonly world: World;
  readonly self: Actor;
  private readonly name: string;
  readonly errors: Diagnostic[] = [];
  /** `text` is how the event looked when it was sent: an actor may be gone later. */
  readonly emitted: { event: string; args: Value[]; text: string }[] = [];
  private readonly context: Context;
  private readonly analysis: Analysis;
  private readonly decls = new Map<string, Decl>();
  private readonly handlers: (Decl & { kind: 'on' })[];
  private readonly globals: Scope = new Map();
  private readonly enums = new Map<string, EnumValue>();
  private readonly maxLoops: number;
  private scopes: Scope[] = [];
  private calls = 0;
  private known: ReadonlyMap<string, Value> = new Map();

  constructor(doc: IrDocument, o: RunnerOptions = {}) {
    this.analysis = analyze(doc.script, undefined, o.scripts);
    this.name = doc.script.name;
    const bad = this.analysis.diagnostics.find((d) => d.severity === 'error');
    if (hasErrors(this.analysis.diagnostics)) throw new Error(`This script has mistakes, so it cannot run: ${bad!.id} ${messageOf(bad!).text}`);
    this.world = o.world ?? new World();
    this.self = o.self ?? this.world.spawn(doc.script.name);
    this.context = { world: this.world, self: this.self };
    this.maxLoops = o.maxLoops ?? 100_000;
    this.handlers = doc.script.body.filter((d) => d.kind === 'on');
    for (const d of doc.script.body) {
      if (d.kind === 'on') continue;
      this.decls.set(d.name, d);
      if (d.kind === 'enum') for (const i of d.items) this.enums.set(`${d.name}.${i}`, { of: d.name, item: i });
    }
    // Constants, then properties with the editor's values, then variables: a variable that starts from a property sees the
    // value set in the editor.
    const vars = [...this.decls.values()].filter((d) => d.kind === 'const' || d.kind === 'prop' || d.kind === 'var');
    for (const d of vars) this.globals.set(d.name, this.empty(this.analysis.types.get(d.id)!));
    for (const kind of ['const', 'prop', 'var'] as const) for (const d of vars) if (d.kind === kind) {
      const set = kind === 'prop' ? o.props?.[d.name] : undefined;
      if (set !== undefined) this.globals.set(d.name, copy(set));
      else if (d.value) this.top(() => this.globals.set(d.name, copy(this.eval(d.value!))));
    }
  }

  // ------------------------------------------------------------ what a test can do

  start(): this { this.world.hearing.push(this); return this.fire('start'); }
  tick(dt: number): this { this.world.time += dt; this.world.dt = dt; return this.fire('tick', undefined, dt); }
  press(action: string): this { this.world.held.add(action); return this.fire('press', action); }
  release(action: string): this { this.world.held.delete(action); return this.fire('release', action); }
  fire(event: string, filter?: string, ...args: Value[]): this {
    if (!EVENTS.has(event)) throw new Error(`No event ${event}`);
    for (const h of this.handlers) if (h.of === undefined && eventName(h.event) === event && h.filter === filter) {
      this.top(() => { this.scopes = [new Map([...this.bare(h), ...h.args.map((a, i): [string, Value] => [a, args[i]!])])]; this.block(h.body); });
    }
    return this;
  }
  /** Another script, or this one, sent an event. */
  hear(script: string, event: string, args: Value[], sender: Actor): void {
    if (!this.self.alive) return;
    for (const h of this.handlers) if (h.of === script && h.event === event) {
      this.top(() => { this.scopes = [new Map([...this.bare(h), ...h.args.map((a, i): [string, Value] => [a, i < args.length ? copy(args[i]!) : sender])])]; this.block(h.body); });
    }
  }
  get(name: string): Value { const v = this.globals.get(name); if (v === undefined) throw new Error(`No variable ${name}`); return v; }
  call(name: string, ...args: Value[]): Value { let out: Value = null; this.top(() => { out = this.callFn(name, args); }); return out; }
  /** The run so far as text, to compare with a run in an engine. */
  trace(): string { return [...this.world.log, ...this.emitted.map((e) => `emit ${e.text}`), ...this.errors.map((e) => `error ${e.id}`)].join('\n'); }

  private top(f: () => void): void {
    // Kept, because an event can come back to a script that is still in the middle of something.
    const { scopes, calls, known } = this;
    this.scopes = []; this.known = new Map();
    try { f(); } catch (e) { if (!(e instanceof Abort)) throw e; } finally { this.scopes = scopes; this.calls = calls; this.known = known; }
  }
  private problem(id: MessageId, n: Node, args: Diagnostic['args'] = {}): void { this.errors.push(makeDiagnostic(id, args, { node: n.id })); }

  /** What a variable of this type holds before it gets a value. */
  private empty(t: Type): Value {
    switch (t.t) {
      case 'float': case 'int': return 0;
      case 'bool': return false;
      case 'text': return '';
      case 'vec2': return vec(0, 0);
      case 'vec3': return vec(0, 0, 0);
      case 'list': case 'array': return [];
      case 'dictionary': return new Map();
      case 'enum': return this.enums.get(`${t.name}.${(this.decls.get(t.name) as Decl & { kind: 'enum' }).items[0]}`)!;
      default: return null;
    }
  }
  private typeOf(n: Node): Type { return this.analysis.types.get(n.id) ?? { t: 'unknown' }; }

  // ------------------------------------------------------------ statements

  private block(body: Stmt[]): Signal {
    this.scopes.push(new Map());
    try {
      for (const s of body) { const r = this.run(s); if (r) return r; }
      return undefined;
    } finally { this.scopes.pop(); }
  }
  /** Variables made without `var` belong to the whole function and start empty. */
  private bare(d: Decl): [string, Value][] {
    const out: [string, Value][] = [];
    walk(d, (n) => { if (n.kind === 'var' && n.bare) out.push([n.name, this.empty(this.typeOf(n))]); });
    return out;
  }
  private find(name: string): Scope {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i]!.has(name)) return this.scopes[i]!;
    return this.globals;
  }

  private run(s: Stmt): Signal {
    switch (s.kind) {
      case 'var': (s.bare ? this.scopes[0]! : this.scopes.at(-1)!).set(s.name, s.value ? copy(this.eval(s.value)) : this.empty(this.typeOf(s))); return;
      case 'assign': {
        let v = this.eval(s.value);
        // Each position in the target is worked out once, also when the old value is read first: a(next()) += 1.
        const place: string[] = [], positions: Expr[] = [];
        for (let t: Expr = s.target; ; t = t.object) { place.push(t.id); if (t.kind === 'index') positions.unshift(t.index); if (t.kind !== 'index' && t.kind !== 'member') break; }
        const known = positions.map((p): [string, Value] => [p.id, this.eval(p)]), before = this.errors.length, outer = this.known;
        this.known = new Map(known);
        if (s.op !== '=') {
          const old = s.target.kind === 'index' ? this.item(s.target, true) : this.eval(s.target);
          // The place does not exist: reported once, and nothing happens.
          if (this.errors.length === before) v = this.binary(s.op[0] as BinaryOp, old, v, s, this.typeOf(s.target).t === 'int');
        }
        if (this.errors.slice(before).every((e) => !place.includes(e.node ?? ''))) this.store(s.target, copy(v));
        this.known = outer;
        // Writing to a part of an item looks the item up twice; the problem is still one problem.
        this.errors.splice(before, Infinity, ...this.errors.slice(before).filter((e, i, all) => all.findIndex((x) => x.id === e.id && x.node === e.node) === i));
        return;
      }
      case 'do': this.eval(s.call); return;
      case 'stop': case 'skip': return s.kind;
      case 'return': return { value: s.value ? copy(this.eval(s.value)) : null };
      case 'emit': { const args = s.args.map((a) => copy(this.eval(a))); this.emitted.push({ event: s.event, args, text: `${s.event}(${args.map(show).join(', ')})` });
        // Heard at once, by everyone, before the next line runs.
        if (++this.calls > MAX_CALLS) { this.problem('R6004', s); throw new Abort(); }
        for (const r of [...this.world.hearing]) r.hear(this.name, s.event, args, this.self);
        this.calls--;
        return;
      }
      case 'if':
        for (const b of s.branches) if (this.eval(b.cond)) return this.block(b.body);
        return s.otherwise && this.block(s.otherwise.body);
      case 'match': {
        const v = this.eval(s.subject);
        for (const c of s.cases) if (c.values.some((x) => same(this.eval(x), v))) return this.block(c.body);
        return s.otherwise && this.block(s.otherwise.body);
      }
      case 'while': return this.loop(s, () => (this.eval(s.cond) ? [] : null));
      case 'repeat': { const n = this.eval(s.count) as number; let i = 0; return this.loop(s, () => (i++ < n ? [] : null)); }
      case 'range': {
        const from = this.eval(s.from) as number, to = this.eval(s.to) as number, step = s.step ? (this.eval(s.step) as number) : 1;
        if (step === 0) { this.problem('R6007', s); return; }
        // Counted, not added up, so 0 to 1 step 0.1 does not drift.
        let i = 0;
        const count = Math.floor((to - from) / step + 1e-9);
        return this.loop(s, () => (i <= count ? [[s.name, from + step * i++]] : null));
      }
      case 'each': {
        // The loop goes over the list as it was at the start, so adding and removing inside it is safe.
        const source = this.eval(s.source);
        const rows: Value[][] = source instanceof Map ? [...source].map(([k, v]) => [k, copy(v)]) : (source as Value[]).map((v, i) => (s.names.length === 1 ? [copy(v)] : [i + this.first(s.source), copy(v)]));
        let i = 0;
        return this.loop(s, () => (i < rows.length ? rows[i++]!.map((v, k) => [s.names[k]!, v]) : null));
      }
    }
  }
  private loop(s: Stmt & { body: Stmt[] }, next: () => [string, Value][] | null): Signal {
    for (let n = 0; ; n++) {
      const names = next();
      if (!names) return undefined;
      if (n >= this.maxLoops) { this.problem('R6003', s, { max: this.maxLoops }); return undefined; }
      this.scopes.push(new Map(names));
      const r = this.block(s.body);
      this.scopes.pop();
      if (r === 'stop') return undefined;
      if (r && r !== 'skip') return r;
    }
  }

  private store(t: Expr, v: Value): void {
    if (t.kind === 'ref') { this.find(t.name).set(t.name, v); return; }
    if (t.kind === 'member') {
      const on = this.eval(t.object);
      if (isActor(on)) { if (this.exists(on, t)) on.pos = v as Vec; }
      else if (isVec(on)) this.store(t.object, { ...on, [t.name]: v } as Vec);
      return;
    }
    if (t.kind !== 'index') return;
    const on = this.eval(t.object), at = this.eval(t.index);
    if (on instanceof Map) on.set(at, v);
    else if (Array.isArray(on) && this.inside(on, at as number, t, this.first(t.object))) on[(at as number) - this.first(t.object)] = v;
  }

  // ------------------------------------------------------------ expressions

  /** Where a list starts counting: 1, or 0 for an array. In the engine, memory always starts at 0. */
  private memberName(e: Expr & { kind: 'member' }): string {
    const t = this.typeOf(e.object).t, holder = t === 'array' ? 'list' : t;
    return (Object.hasOwn(MEMBERS, holder) ? findMember(holder as Holder, e.name)?.name : undefined) ?? e.name;
  }
  private holder(e: Expr): Holder { const t = this.typeOf(e); return t.t === 'array' ? 'list' : (t.t === 'optional' ? t.of.t : t.t) as Holder; }
  private first(list: Node): number { return this.typeOf(list).t === 'array' ? 0 : 1; }

  private inside(l: Value[], i: number, n: Node, first = 1): boolean {
    if (i >= first && i < l.length + first) return true;
    this.problem('R6001', n, { index: i, count: l.length });
    return false;
  }
  private exists(a: Actor, n: Node): boolean { if (!a.alive) this.problem('R6006', n); return a.alive; }
  /** Reading past the end reports a problem and gives the empty value, so one bad index does not stop the game. */
  private item(e: Expr & { kind: 'index' }, orEmpty = false): Value {
    const on = this.eval(e.object), at = this.eval(e.index), type = this.typeOf(e);
    if (on instanceof Map) return on.get(at) ?? (orEmpty ? this.empty(type) : null);
    return this.inside(on as Value[], at as number, e, this.first(e.object)) ? (on as Value[])[(at as number) - this.first(e.object)]! : this.empty(type);
  }
  private end(l: Value[], i: number, e: Expr): Value { return this.inside(l, i, e) ? l[i - 1]! : this.empty(this.typeOf(e)); }

  private eval(e: Expr): Value {
    const known = this.known.get(e.id);
    if (known !== undefined) return known;
    switch (e.kind) {
      case 'int': case 'float': return plainNumber(e)!;
      case 'text': case 'bool': return e.value;
      case 'none': return null;
      case 'self': return this.self;
      case 'interp': return e.parts.map((p) => { return written(this.eval(p)); }).join('');
      case 'ref': {
        if (e.name === 'PI') return Math.PI;
        if (e.name === 'UP') return this.world.up;
        if (e.name === 'RIGHT') return this.world.right;
        if (e.name === 'FORWARD') return this.world.forward;
        return this.find(e.name).get(e.name)!;
      }
      case 'list': return e.items.map((i) => copy(this.eval(i)));
      case 'dictionary': return new Map(e.items.map((p) => [this.eval(p.key), copy(this.eval(p.value))]));
      case 'call': {
        const name = own(ALSO_CALLED.functions, e.name), f = Object.hasOwn(functions, name) ? functions[name] : undefined, args = e.args.map((a) => this.eval(a));
        return f ? (f(this.context, ...args) ?? null) : this.callFn(e.name, args, e);
      }
      case 'method': return this.method(e);
      case 'member': {
        const value = this.enums.get(e.object.kind === 'ref' ? `${e.object.name}.${e.name}` : '');
        if (value) return value;
        const on = this.eval(e.object), name = this.memberName(e);
        if (Array.isArray(on) && name === 'first') return this.end(on, 1, e);
        if (Array.isArray(on) && name === 'last') return this.end(on, on.length, e);
        if (isActor(on) && !this.exists(on, e)) return this.empty(this.typeOf(e));
        return readMember(on, name);
      }
      case 'index': return this.item(e);
      case 'unary': { const v = this.eval(e.value); return e.op === 'not' ? !v : isVec(v) ? scale(v, -1) : -(v as number); }
      case 'binary': {
        const l = this.eval(e.left);
        if (e.op === 'and') return l && this.eval(e.right);
        if (e.op === 'or') return l || this.eval(e.right);
        if (e.op === 'else') return alive(l) ?? this.eval(e.right);
        return this.binary(e.op, l, this.eval(e.right), e, this.typeOf(e).t === 'int');
      }
    }
  }

  private binary(op: BinaryOp, l: Value, r: Value, n: Node, int: boolean): Value {
    if (op === '==') return same(l, r);
    if (op === '!=') return !same(l, r);
    if (op === '+' && (typeof l === 'string' || typeof r === 'string')) return written(l) + written(r);
    if ((op === '/' || op === '%') && r === 0) { this.problem('R6002', n); return isVec(l) ? scale(l, 0) : 0; }
    if (isVec(l)) {
      if (op === '*' || op === 'of') return scale(l, r as number);
      if (op === '/') return scale(l, 1 / (r as number));
      return op === '+' ? add(l, r as Vec) : sub(l, r as Vec);
    }
    if (isVec(r)) return scale(r, l as number);
    const a = l as number, b = r as number;
    switch (op) {
      case '<': return a < b;
      case '<=': return a <= b;
      case '>': return a > b;
      case '>=': return a >= b;
      case '/': return a / b;
      case '%': return modulo(a, b);
      default: {
        const v = op === '+' ? a + b : op === '-' ? a - b : a * b;
        if (int && v !== (v | 0)) { this.problem('R6005', n); return v | 0; }
        return v;
      }
    }
  }

  private method(e: Expr & { kind: 'method' }): Value {
    // Like an assignment: the inputs first, then the place that changes. A question goes from left to right.
    const changes = !!findMethod(this.holder(e.object), e.name)?.changes, early = changes ? e.args.map((a) => this.eval(a)) : null;
    const on = this.eval(e.object), args = early ?? e.args.map((a) => this.eval(a));
    if (typeof on === 'string') return on.includes(args[0] as string);
    if (isActor(on)) return this.exists(on, e) && on.tags.includes(args[0] as string);
    if (on instanceof Map) return dictionaryMethods[e.name]!(this.context, on, ...args) ?? null;
    const l = on as Value[], first = this.first(e.object);
    if (e.name === 'find') { const i = l.findIndex((q) => same(q, args[0]!)); return i < 0 ? null : i + first; }
    if (own(ALSO_CALLED.methods, e.name) === 'pick_random') return l.length ? l[Math.floor(this.world.random() * l.length)]! : this.end(l, 1, e);
    if (e.name === 'remove_at') { const at = args[0] as number; if (this.inside(l, at, e, first)) l.splice(at - first, 1); return null; }
    if (e.name === 'insert') {
      const at = args[1] as number;
      if (at === l.length + first || this.inside(l, at, e, first)) l.splice(at - first, 0, copy(args[0]!));
      return null;
    }
    return listMethods[e.name]!(this.context, l, ...args) ?? null;
  }

  private callFn(name: string, args: Value[], at?: Node): Value {
    const f = this.decls.get(name) as Decl & { kind: 'fn' };
    if (++this.calls > MAX_CALLS) { this.problem('R6004', at ?? f); throw new Abort(); }
    const scopes = this.scopes;
    this.scopes = [new Map([...this.bare(f), ...f.params.map((p, i): [string, Value] => [p.name, copy(args[i] ?? (p.value ? this.eval(p.value) : null))])])];
    const r = this.block(f.body);
    this.scopes = scopes;
    this.calls--;
    return typeof r === 'object' ? r.value : null;
  }
}

const own = (names: Record<string, string>, n: string): string => (Object.hasOwn(names, n) ? names[n]! : n);
const written = (v: Value): string => (typeof v === 'string' ? v : show(alive(v)));
