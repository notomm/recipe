// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// One script becomes one C# file for Godot 4 .NET: a Node that acts on the 3D node above it. Numbers, logic, loops, List,
// Dictionary and Vector3 are written in place; what is awkward or could stop the game goes through RecipePrelude.cs, called R.
import {
  analyze, children, eventName, Facts, findFunction, findMember, findMethod, hasErrors, isContainer, isList, plainNumber, RECIPE_VERSION, sealGenerated, stripOptional, walk, withoutBrackets,
  type BinaryOp, type Decl, type Diagnostic, type Expr, type FnNode, type IrDocument, type Node, type OnNode, type Scripts, type Stmt, type Type,
} from '@kitchen-suite/recipe-core';
import { MEMBERS_OF_NODE, TYPES, WORDS } from './taken.ts';

/** Must match Version in RecipePrelude.cs. */
export const PRELUDE_VERSION = 2;

export interface CSharpOptions {
  /** The .recp file name, for the first line. */
  file: string;
  /** The other scripts of the project, for `on Coin.scored(points)`. */
  scripts?: Scripts;
}
export interface CSharpFiles { className: string; /** MoverRecipe.cs: Godot wants the file called like the class. */ fileName: string; source: string }

/** jump_speed becomes JumpSpeed. */
export const pascal = (name: string): string => name.split('_').filter(Boolean).map((p) => p[0]!.toUpperCase() + p.slice(1)).join('').replace(/^(?=\d|$)/, 'X');
const camel = (name: string): string => pascal(name).replace(/^[A-Z]+(?=[A-Z][a-z]|$|\d)|^[A-Z]/, (c) => c.toLowerCase());
const classOf = (script: string): string => `${pascal(script)}Recipe`;
const unique = (name: string, used: (n: string) => boolean): string => { let n = name; for (let i = 2; used(n); i++) n = `${name}${i}`; return n; };
/** What the events of a script are called. Depends on nothing else, because other scripts have to come up with the same names. */
export function eventNames(events: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>(), used = new Set<string>();
  for (const e of events) { const n = unique(pascal(e), (x) => used.has(x) || MEMBERS_OF_NODE.has(x) || TYPES.has(x)); used.add(n); out.set(e, n); }
  return out;
}

export function generateCSharp(doc: IrDocument, options: CSharpOptions): { files: CSharpFiles | null; diagnostics: Diagnostic[] } {
  const analysis = analyze(doc.script, undefined, options.scripts);
  if (hasErrors(analysis.diagnostics)) return { files: null, diagnostics: analysis.diagnostics };
  return { files: new Generator(new Facts(doc.script, analysis, options.scripts), options).run(), diagnostics: [] };
}

const FLOAT: Type = { t: 'float' }, INT: Type = { t: 'int' }, ACTOR: Type = { t: 'actor' };
type Lines = string[];
const tab = (lines: Lines): Lines => lines.map((l) => (l && !l.startsWith('#') ? `    ${l}` : l));
const braces = (lines: Lines): Lines => ['{', ...tab(lines), '}'];
const open = withoutBrackets;
const escape = (s: string): string => [...s].map((c) => (c === '"' || c === '\\' ? `\\${c}` : c === '\n' ? '\\n' : c === '\t' ? '\\t' : c.codePointAt(0)! < 0x20 || c === '\x7f' ? `\\u${c.codePointAt(0)!.toString(16).padStart(4, '0')}` : c)).join('');
const literal = (s: string): string => `"${escape(s)}"`;
const float = (n: number): string => { const s = String(n); return /[.e]/.test(s) ? s : `${s}.0`; };
const isVec = (t: Type): boolean => t.t === 'vec2' || t.t === 'vec3';
/** Types that can be null without a ? of their own. */
const isClass = (t: Type): boolean => t.t === 'text' || t.t === 'actor' || isContainer(t);
const HOOKS = ['OnStart', 'OnTick', 'OnEnd', 'OnOverlap', 'OnOverlapEnd'];

class Generator {
  private readonly f: Facts;
  private readonly o: CSharpOptions;
  private readonly decls: Decl[];
  private readonly early: Set<string>;
  private readonly names = new Map<string, string>();
  private readonly members = new Set<string>();
  private readonly events: Map<string, string>;
  private fn: FnNode | null = null;
  private locals: { name: string; path: string }[] = [];
  private path = '/';
  private blocks = 0;
  private walks = false;

  constructor(f: Facts, o: CSharpOptions) {
    this.f = f; this.o = o; this.decls = f.script.body; this.early = f.changedLater();
    this.events = eventNames(this.decls.flatMap((d) => (d.kind === 'event' ? [d.name] : [])));
    for (const h of [...HOOKS, classOf(f.script.name), ...[...this.events.values()].flatMap((e) => [e, `${e}Anywhere`, `${e}EventHandler`, `EmitSignal${e}`])]) this.members.add(h);
    const used = (n: string): boolean => this.members.has(n) || MEMBERS_OF_NODE.has(n) || TYPES.has(n);
    for (const kind of ['enum', 'const', 'prop', 'fn', 'var']) for (const d of this.decls) if (d.kind === kind && 'name' in d) {
      const n = d.kind === 'var' ? unique(`_${camel(d.name)}`, (x) => this.members.has(x) || x === '_me' || x === '_walk') : unique(pascal(d.name), used);
      this.members.add(n); this.names.set(d.id, n);
    }
  }

  // ------------------------------------------------------------ names and types

  private id(n: Node): string { return `"${n.id}"`; }
  /** A name for something inside a function. C# does not want a name again after a block that used it. */
  private local(name: string): string {
    const n = unique(camel(name), (x) => WORDS.has(x) || this.locals.some((l) => l.name === x && (l.path.startsWith(this.path) || this.path.startsWith(l.path))));
    this.locals.push({ name: n, path: this.path });
    return n;
  }
  private declare(node: Node, name: string, index?: number): string { const n = this.local(name); this.names.set(index === undefined ? node.id : `${node.id}:${index}`, n); return n; }
  private inside<X>(work: () => X): X { const was = this.path; this.path += `${++this.blocks}/`; const x = work(); this.path = was; return x; }
  private enumDecl(name: string): Decl & { kind: 'enum' } { return this.decls.find((d) => d.kind === 'enum' && d.name === name) as Decl & { kind: 'enum' }; }
  private item(name: string): string { return WORDS.has(name) ? `@${name}` : name; }

  private cs(t: Type): string {
    switch (t.t) {
      case 'float': return 'double';
      case 'int': case 'bool': return t.t;
      case 'text': return 'string';
      case 'vec2': return 'Vector2';
      case 'vec3': return 'Vector3';
      case 'actor': return 'Node3D?';
      case 'enum': return this.names.get(this.enumDecl(t.name).id)!;
      case 'list': case 'array': return `List<${this.cs(t.item)}>`;
      case 'dictionary': return `Dictionary<${this.cs(t.key).replace(/\?$/, '')}, ${this.cs(t.value)}>`;
      case 'optional': return `${this.cs(t.of).replace(/\?$/, '')}?`;
      case 'nothing': return 'void';
      default: return 'object?';
    }
  }
  /** The type where Godot looks at it: exported properties and signals. Null when Godot cannot hold it. */
  private godot(t: Type): string | null {
    if (isList(t)) return isContainer(t.item) || t.item.t === 'optional' ? null : `Godot.Collections.Array<${this.cs(t.item)}>`;
    if (t.t === 'dictionary') return isContainer(t.value) || t.value.t === 'optional' ? null : `Godot.Collections.Dictionary<${this.cs(t.key).replace(/\?$/, '')}, ${this.cs(t.value)}>`;
    return t.t === 'optional' && t.of.t !== 'actor' ? null : this.cs(t);
  }
  /** `direct`: the type is written right before it, so `new()` will do. */
  private empty(t: Type, direct = false): string {
    switch (t.t) {
      case 'float': return '0.0';
      case 'int': return '0';
      case 'bool': return 'false';
      case 'text': return '""';
      case 'vec2': return 'Vector2.Zero';
      case 'vec3': return 'Vector3.Zero';
      case 'enum': return `${this.cs(t)}.${this.item(this.enumDecl(t.name).items[0]!)}`;
      case 'list': case 'array': case 'dictionary': return direct ? 'new()' : `new ${this.cs(t)}()`;
      default: return 'null';
    }
  }
  /** Copies a list with everything in it. */
  private copy(code: string, t: Type): string {
    if (isList(t) && isContainer(t.item)) { const n = this.inside(() => this.local('item')); return `R.Copy(${open(code)}, ${n} => ${this.copy(n, t.item)})`; }
    if (t.t === 'dictionary' && isContainer(t.value)) { const n = this.inside(() => this.local('item')), v = t.value; return `R.Copy(${open(code)}, ${n} => ${this.copy(n, v)})`; }
    return `R.Copy(${open(code)})`;
  }

  // ------------------------------------------------------------ the file

  run(): CSharpFiles {
    const script = this.f.script, name = classOf(script.name), mark = (n: Node): string => `// @recipe-node: ${n.id}`;
    const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const doc = (lines: string[]): Lines => (lines.length ? [`/// <summary>${lines.map((l) => xml(l.replace(/^#+\s*/, ''))).join(' ')}</summary>`] : []);
    const notes = (d: Node & { lead?: string[]; trail?: string }): Lines => doc([...(d.lead ?? []).filter(Boolean), ...(d.trail ? [d.trail] : [])]);
    const enums: Lines = [], events: Lines = [], consts: Lines = [], props: Lines = [], vars: Lines = [], start: Lines = [], body: Lines = [];
    const block = (d: Node, sign: string, lines: Lines): void => { body.push(...notes(d as Node & { lead?: string[] }), `${sign} ${mark(d)}`, ...braces(lines), ''); };

    for (const d of this.decls) {
      const t = this.f.typeOf(d), n = this.names.get(d.id)!;
      switch (d.kind) {
        case 'enum': enums.push(...notes(d), `public enum ${n} { ${d.items.map((i) => this.item(i)).join(', ')} } ${mark(d)}`); break;
        case 'event': {
          const e = this.events.get(d.name)!, params = d.params.map((p) => this.f.typeOf(p));
          this.locals = [];
          if (params.every((p) => this.godot(p))) events.push(...notes(d), `[Signal] public delegate void ${e}EventHandler(${d.params.map((p, i) => `${this.godot(params[i]!)} ${this.local(p.name)}`).join(', ')}); ${mark(d)}`);
          else events.push(...notes(d), `// Godot has no signal that can carry these values, so other nodes listen to ${e}Anywhere. ${mark(d)}`);
          events.push('/// <summary>The same event of every node with this script, with the 3D node that sent it. Take the listener off again when it goes.</summary>', `public static event Action<${['Node3D', ...params.map((p) => this.cs(p))].join(', ')}>? ${e}Anywhere;`);
          break;
        }
        case 'const': consts.push(...notes(d), `public ${this.isConst(d.value) ? 'const' : 'static readonly'} ${this.cs(t)} ${n} = ${this.keep(d.value, t, true)}; ${mark(d)}`); break;
        case 'prop': {
          const type = this.godot(t), value = d.value ? this.keep(d.value, t, true) : this.empty(t, true);
          const range = d.min && d.max ? `[Export(PropertyHint.Range, "${plainNumber(d.min) ?? 0},${plainNumber(d.max) ?? 0}${t.t === 'float' ? ',0.01' : ''}")] ` : '[Export] ';
          if (isContainer(t) && type) {
            // Godot shows its own kind of list in the editor. The script works with a normal one.
            const own = unique(`_${camel(d.name)}`, (x) => this.members.has(x) || x === '_me' || x === '_walk');
            this.members.add(own);
            const back = t.t === 'dictionary' ? `new(value)` : '[.. value]';
            props.push(...notes(d), `[Export] public ${type} ${n} { get => new(${own}); set => ${own} = ${back}; } ${mark(d)}`, `private ${this.cs(t)} ${own} = ${value};`);
            this.names.set(d.id, own);
          } else props.push(...notes(d), `${type ? range : ''}public ${this.cs(t)} ${n} = ${value}; ${mark(d)}`);
          break;
        }
        case 'var': {
          // A variable that starts from a property has to see the value set in the editor, so it waits for _Ready.
          const now = !d.value || this.f.isFixed(d.value);
          vars.push(...notes(d), `private ${this.cs(t)} ${n} = ${d.value && now ? this.keep(d.value, t, true) : this.empty(t, true)}; ${mark(d)}`);
          if (d.value && !now) start.push(`${n} = ${this.keep(d.value, t)}; ${mark(d)}`);
          break;
        }
        default:
      }
    }
    for (const d of this.decls) if (d.kind === 'fn') {
      this.fn = d; this.locals = [];
      const info = this.f.a.fns.get(d.name)!;
      // C# only takes simple values here, and only at the end. Our own calls always write every input.
      const simple = d.params.map((_, i) => d.params.slice(i).every((p) => p.value && this.isConst(p.value)));
      const params = d.params.map((p, i) => `${this.cs(info.params[i]!)} ${this.declare(p, p.name)}${simple[i] ? ` = ${this.put(p.value!, info.params[i]!)}` : ''}`).join(', ');
      block(d, `public ${this.cs(info.returns)} ${this.names.get(d.id)}(${params})`, [...this.body(d), ...(info.returns.t !== 'nothing' && !this.f.returns(d.body) ? [`return ${this.empty(info.returns)};`] : [])]);
      this.fn = null;
    }

    const on = (e: string): OnNode[] => this.decls.filter((d): d is OnNode => d.kind === 'on' && d.of === undefined && eventName(d.event) === e);
    const enter: Lines = [], ticks: Lines = [], leave: Lines = [], ends: Lines = [];
    const handler = (d: OnNode, called: string, given: [string, Type][], first: (args: string[]) => Lines = () => []): void => {
      this.locals = [];
      const args = given.map(([g], i) => (d.args[i] === undefined ? this.local(g) : this.declare(d, d.args[i], i)));
      block(d, `private void ${called}(${given.map(([, t], i) => `${this.cs(t)} ${args[i]}`).join(', ')})`, [...first(args), ...this.body(d)]);
    };
    const method = (name_: string): string => { const n = unique(name_, (x) => this.members.has(x) || MEMBERS_OF_NODE.has(x)); this.members.add(n); return n; };
    for (const d of on('start')) { handler(d, 'OnStart', []); start.push('OnStart();'); }
    for (const e of ['press', 'release'] as const) for (const d of on(e)) {
      const n = method(`On${pascal(e)}${pascal(d.filter!.replace(/[^A-Za-z0-9_]+/g, '_'))}`);
      handler(d, n, []);
      ticks.push(`if (Input.IsActionJust${e === 'press' ? 'Pressed' : 'Released'}(${literal(d.filter!)})) ${n}();`);
    }
    for (const d of on('tick')) { handler(d, 'OnTick', [['delta', FLOAT]]); ticks.push('OnTick(delta);'); }
    for (const d of on('end')) { handler(d, 'OnEnd', []); ends.push('OnEnd();'); }
    const touch = (['overlap', 'overlap_end'] as const).map((e) => { const [d] = on(e), n = e === 'overlap' ? 'OnOverlap' : 'OnOverlapEnd'; if (d) handler(d, n, [['other', ACTOR]]); return d ? n : 'null'; });
    if (on('overlap').length || on('overlap_end').length) start.unshift(`R.Touch(_me, ${touch.join(', ')});`);
    for (const d of this.decls) if (d.kind === 'on' && d.of !== undefined) {
      const types = this.f.heard(d), own = d.of === script.name;
      const theirs = own ? this.events : eventNames(this.o.scripts!.get(d.of)!.events.keys());
      const n = method(`On${pascal(d.of)}${pascal(d.event)}`), sender = types.length;
      handler(d, n, [...types.map((t, i): [string, Type] => [`value${i + 1}`, t]), ['sender', ACTOR]], (args) => [`if (!R.Alive(_me) || !R.Alive(${args[sender]})) return;`]);
      // The event has the sender first, so that it is easy to find for people who write C#.
      const last = body.lastIndexOf(body.findLast((l) => l.startsWith(`private void ${n}(`))!), sign = /\((.*)\)/.exec(body[last]!)![1]!.split(', ');
      const params: string[] = [];
      for (const s of sign) if (params.length && (params.at(-1)!.match(/</g)?.length ?? 0) > (params.at(-1)!.match(/>/g)?.length ?? 0)) params.push(`${params.pop()}, ${s}`); else params.push(s);
      body[last] = body[last]!.replace(/\(.*\)/, `(${[params.pop()!.replace('Node3D? ', 'Node3D '), ...params].join(', ')})`);
      const where = `${own ? '' : `${classOf(d.of)}.`}${theirs.get(d.event)}Anywhere`;
      enter.push(`${where} += ${n};`); leave.push(`${where} -= ${n};`);
    }

    const actions = [...new Set(this.actions())];
    const hooks: Lines = [];
    const hook = (sign: string, lines: Lines): void => { hooks.push(sign, ...braces(lines), ''); };
    hook('public override void _EnterTree()', ['_me = R.ActorOf(this)!;', ...enter]);
    const ready = [...(actions.length ? [`R.NeedActions(${actions.map(literal).join(', ')});`] : []), ...start];
    if (ready.length) hook('public override void _Ready()', ready);
    if (ticks.length) hook('public override void _PhysicsProcess(double delta)', ticks);
    if (ends.length || leave.length) hook('public override void _ExitTree()', [...ends, ...leave]);
    const inner = [enums, events, consts, props, [...vars, '/// <summary>The 3D node this script belongs to.</summary>', 'private Node3D _me = null!;', ...(this.walks ? ['private readonly R.Walk _walk = new();'] : [])]].filter((s) => s.length).flatMap((s) => [...s, '']);
    while (body.at(-1) === '') body.pop();
    if (!body.length) hooks.pop();
    const text = [
      '#nullable enable', '#pragma warning disable CS8629 // The checker of Recipe already knows that a value is there.', 'using System;', 'using System.Collections.Generic;', 'using Godot;', 'using R = RecipePrelude;', '',
      ...doc((script.lead ?? []).filter(Boolean)), '[GlobalClass]', `public partial class ${name} : Node`, ...braces([...inner, ...hooks, ...body]), '',
    ].join('\n');
    return { className: name, fileName: `${name}.cs`, source: sealGenerated(text, { file: this.o.file, recipeVersion: RECIPE_VERSION, comment: '//' }) };
  }

  /** Input actions written out in the script, so missing ones can get their usual keys. */
  private actions(): string[] {
    const out: string[] = [];
    walk(this.f.script, (n) => {
      if (n.kind === 'on' && n.filter !== undefined) out.push(n.filter);
      if (n.kind === 'call' && !this.f.fn(n.name) && ['held', 'axis', 'direction_from_keys', 'walk_with_keys'].includes(findFunction(n.name)?.name ?? '')) for (const a of n.args) if (a.kind === 'text') out.push(a.value);
    });
    return out;
  }
  private isConst(e: Expr): boolean { return ['int', 'float', 'text', 'bool', 'none'].includes(e.kind) || plainNumber(e) !== null || (e.kind === 'member' && e.object.kind === 'ref' && this.f.symbol(e.object)?.kind === 'enum'); }

  // ------------------------------------------------------------ statements

  private body(d: FnNode | OnNode): Lines {
    const out: Lines = [];
    // Variables made without `var` belong to the whole function.
    walk(d, (n) => { if (n.kind === 'var' && n.bare) { const t = this.f.typeOf(n); out.push(`${this.cs(t)} ${this.declare(n, n.name)} = ${this.empty(t, true)};`); } });
    return [...out, ...this.block(d.body)];
  }
  private block(body: Stmt[]): Lines {
    return body.flatMap((s) => {
      const lines = this.statement(s);
      if (lines.length) lines[0] = `${lines[0]} // @recipe-node: ${s.id}`;
      return [...(s.lead ?? []).filter(Boolean).map((l) => `// ${l.replace(/^#+\s*/, '')}`), ...lines];
    });
  }
  private nested(body: Stmt[], first: () => Lines = () => []): Lines { return this.inside(() => { const f = first(); return braces([...f, ...this.block(body)]); }); }

  private statement(s: Stmt): Lines {
    switch (s.kind) {
      case 'var': {
        // The value first: `var x = ...` cannot use the new name.
        const t = this.f.typeOf(s), value = s.value ? this.keep(s.value, t, true) : this.empty(t, true);
        return [s.bare ? `${this.names.get(s.id)} = ${value};` : `${this.cs(t)} ${this.declare(s, s.name)} = ${value};`];
      }
      case 'assign': return this.assign(s);
      case 'do': return this.act(s.call);
      case 'stop': return ['break;'];
      case 'skip': return ['continue;'];
      case 'return': { if (!s.value) return ['return;']; const t = this.f.a.fns.get(this.fn!.name)!.returns; return [`return ${this.f.returnsStored(s.value) ? this.keep(s.value, t, true) : this.put(s.value, t, true)};`]; }
      case 'emit': {
        const params = (this.decls.find((d) => d.kind === 'event' && d.name === s.event) as Decl & { kind: 'event' }).params, types = params.map((p) => this.f.typeOf(p)), e = this.events.get(s.event)!;
        const first: Lines = [], args = s.args.map((a, i) => {
          const code = this.keep(a, types[i]!);
          if (this.f.isPlain(a) && !isContainer(types[i]!) && !s.args.some((x) => this.f.acts(x))) return code;
          const n = this.local(params[i]!.name); first.push(`${this.cs(types[i]!)} ${n} = ${code};`); return n;
        });
        // A script variable could be changed by whoever listens first.
        const held = args.map((a, i) => { if (!/^_\w+$/.test(a) || a === '_me') return a; const n = this.local(params[i]!.name); first.push(`${this.cs(types[i]!)} ${n} = ${a};`); return n; });
        const signal = types.every((t) => this.godot(t)) ? [`EmitSignal(${[`SignalName.${e}`, ...held.map((a, i) => { const t = types[i]!; return isContainer(t) ? `new ${this.godot(t)}(${a})` : t.t === 'enum' ? `(int)${a}` : stripOptional(t).t === 'actor' ? `R.Hand(${a})` : a; })].join(', ')});`] : [];
        return [...first, ...signal, `${e}Anywhere?.Invoke(${['_me', ...held].join(', ')});`];
      }
      case 'if': return [...s.branches.flatMap((b, i) => [`${i ? 'else if' : 'if'} (${open(this.expr(b.cond))})`, ...this.nested(b.body)]), ...(s.otherwise ? ['else', ...this.nested(s.otherwise.body)] : [])];
      case 'match': return this.match(s);
      case 'while': { const n = this.local('rounds'); return [`for (int ${n} = 1; ${open(this.expr(s.cond))} && !R.TooLong(${n}, ${this.id(s)}); ${n}++)`, ...this.nested(s.body)]; }
      case 'repeat': return this.inside(() => {
        const n = this.local('round');
        if (plainNumber(s.count) !== null) return [`for (int ${n} = 0; ${n} < ${this.expr(s.count)}; ${n}++)`, ...this.nested(s.body)];
        const m = this.local('rounds');
        return [`for (int ${n} = 0, ${m} = ${open(this.expr(s.count))}; ${n} < ${m}; ${n}++)`, ...this.nested(s.body)];
      });
      case 'range': return this.range(s);
      case 'each': return this.each(s);
    }
  }

  private match(s: Stmt & { kind: 'match' }): Lines {
    if (!s.cases.length && !s.otherwise) return [`_ = ${open(this.expr(s.subject))};`];
    const t = this.f.typeOf(s.subject), values = s.cases.map((c) => c.values.map((v) => this.put(v, t))), all = values.flat();
    // `break` means something else inside a switch, and a switch takes every value only once.
    let stops = false;
    const look = (n: Node): void => { if (n.kind === 'stop') stops = true; if (!['while', 'repeat', 'range', 'each'].includes(n.kind)) for (const k of children(n)) look(k); };
    for (const b of [...s.cases.map((c) => c.body), ...(s.otherwise ? [s.otherwise.body] : [])]) b.forEach(look);
    if (!stops && s.cases.every((c) => c.values.every((v) => this.isConst(v))) && new Set(all).size === all.length) {
      const arm = (labels: Lines, body: Stmt[]): Lines => [...labels, ...this.nested(body).slice(0, -1), ...(this.f.returns(body) || body.at(-1)?.kind === 'skip' ? [] : ['    break;']), '}'];
      return [`switch (${open(this.expr(s.subject))})`, ...braces([...s.cases.flatMap((c, i) => arm(values[i]!.map((v) => `case ${v}:`), c.body)), ...(s.otherwise ? arm(['default:'], s.otherwise.body) : [])])];
    }
    const n = this.local('subject');
    return [`${this.cs(t)} ${n} = ${open(this.expr(s.subject))};`, ...s.cases.flatMap((c, i) => [`${i ? 'else if' : 'if'} (${values[i]!.map((v) => `${n} == ${v}`).join(' || ')})`, ...this.nested(c.body)]), ...(s.otherwise ? (s.cases.length ? ['else', ...this.nested(s.otherwise.body)] : this.nested(s.otherwise.body)) : [])];
  }

  private range(s: Stmt & { kind: 'range' }): Lines {
    return this.inside(() => {
      const t = this.f.countsInts(s) ? INT : FLOAT, step = s.step ? plainNumber(s.step) : 1;
      if (t.t === 'int' && step !== null && step !== 0) {
        const from = open(this.expr(s.from)), fixed = plainNumber(s.to), to = open(this.expr(s.to));
        const n = this.declare(s, s.name), last = fixed !== null ? '' : this.local('last');
        return [`for (int ${n} = ${from}${last ? `, ${last} = ${to}` : ''}; ${n} ${step > 0 ? '<=' : '>='} ${last || to}; ${step === 1 ? `${n}++` : step === -1 ? `${n}--` : step > 0 ? `${n} += ${step}` : `${n} -= ${-step}`})`, ...this.nested(s.body)];
      }
      // Counted, not added up, so 0 to 1 step 0.1 does not drift.
      const type = this.cs(t), from = this.put(s.from, t), to = this.put(s.to, t), by = s.step ? this.put(s.step, t) : t.t === 'int' ? '1' : '1.0';
      const out: Lines = [], outer = this.path; this.path = outer.replace(/\d+\/$/, '');
      const a = this.local('first'), b = this.local('last'), c = this.local('step'); this.path = outer;
      out.push(`${type} ${a} = ${from}, ${b} = ${to}, ${c} = ${by};`);
      const i = this.local('round'), m = this.local('rounds');
      out.push(`for (int ${i} = 0, ${m} = R.Rounds(${a}, ${b}, ${c}, ${this.id(s)}); ${i} < ${m}; ${i}++)`, ...this.nested(s.body, () => (this.f.isUsed(s.body, s.id) ? [`${type} ${this.declare(s, s.name)} = ${a} + ${c} * ${i};`] : [])));
      return out;
    });
  }

  /** The loop goes over the list as it was at the start. The copy is left out when nothing inside can change the list. */
  private each(s: Stmt & { kind: 'each' }): Lines {
    const t = this.f.typeOf(s.source), uses = s.names.map((_, i) => this.f.isUsed(s.body, s.id, i));
    let source = open(this.expr(s.source));
    if (!this.f.loopIsSafe(s) && this.f.isStored(s.source)) source = this.copy(source, t);
    const live = (type: Type, code: string): string => (type.t === 'actor' ? `R.Live(${code})` : code);
    if (t.t === 'dictionary') return this.inside(() => {
      const e = this.local('entry');
      return [`foreach (var ${e} in ${source})`, ...this.nested(s.body, () => s.names.flatMap((n, i) => (uses[i] ? [`${this.cs(i ? t.value : t.key)} ${this.declare(s, n, i)} = ${live(i ? t.value : t.key, `${e}.${i ? 'Value' : 'Key'}`)};`] : [])))];
    });
    const item = (t as { item: Type }).item;
    if (s.names.length === 1) return this.inside(() => {
      if (item.t === 'actor') { const n = this.local('item'); return [`foreach (Node3D? ${n} in ${source})`, ...this.nested(s.body, () => (uses[0] ? [`Node3D? ${this.declare(s, s.names[0]!, 0)} = R.Live(${n});`] : []))]; }
      return [`foreach (${this.cs(item)} ${this.declare(s, s.names[0]!, 0)} in ${source})`, ...this.nested(s.body)];
    });
    const out: Lines = [];
    if (!/^\w+$/.test(source) || (this.f.isShared(s.source) && !this.f.loopIsSafe(s))) { const n = this.local('items'); out.push(`${this.cs(t)} ${n} = ${source};`); source = n; }
    return [...out, ...this.inside(() => {
      const i = this.declare(s, s.names[0]!, 0), zero = t.t === 'array';
      return [`for (int ${i} = ${zero ? 0 : 1}; ${i} ${zero ? '<' : '<='} ${source}.Count; ${i}++)`, ...this.nested(s.body, () => (uses[1] ? [`${this.cs(item)} ${this.declare(s, s.names[1]!, 1)} = ${live(item, `${source}[${zero ? i : `${i} - 1`}]`)};`] : []))];
    })];
  }

  private assign(s: Stmt & { kind: 'assign' }): Lines {
    const t = s.target.kind === 'ref' ? this.f.symbol(s.target)!.type : this.f.typeOf(s.target), inner = stripOptional(t), vt = this.f.typeOf(s.value), op = s.op[0] as BinaryOp;
    const part = this.isPart(s.target);
    const write = (place: string, value: string, type: Type): Lines => {
      if (s.op === '=') return [`${place} = ${value};`];
      if ((op === '+' || op === '-' || op === '*') && inner.t !== 'text' && t.t !== 'optional') return [`${place} ${s.op} ${value};`];
      const old = t.t === 'optional' ? (isClass(inner) ? `${place}!` : `${place}.Value`) : place, out = open(this.binary(op, old, inner, value, type, s, plainNumber(s.value)));
      return [`${place} = ${part ? `(float)(${out})` : out};`];
    };
    const type = s.op === '=' ? t : inner.t === 'float' && vt.t === 'int' ? FLOAT : vt, quick = s.op !== '=' && '+-*'.includes(op) && inner.t !== 'text' && t.t !== 'optional';
    // What the value turns into when it goes straight into a vector or one of its parts, which have fewer digits.
    const narrow = part && (s.op === '=' || quick) ? (c: string): string => single(c, s.value, this.f.typeOf(s.value)) : quick && isVec(inner) && !isVec(vt) ? (c: string): string => single(c, s.value, vt) : null;
    let code = s.op === '=' ? this.keep(s.value, t, s.target.kind === 'ref') : quick ? this.put(s.value, type) : this.as(s.value, type);
    let held = false;
    const out: Lines = [], hold = (): void => { const v = this.local('value'); out.push(`${this.cs(type)} ${v} = ${open(code)};`); code = v; held = true; };
    if (s.target.kind === 'ref') {
      // C# reads the old value first, Recipe works out the new one first.
      if (s.op !== '=' && this.f.acts(s.value)) hold();
      return [...out, ...write(this.names.get(this.f.symbol(s.target)!.node)!, !narrow ? code : held && type.t === 'float' ? `(float)${code}` : narrow(code), type)];
    }
    // The value first, then the place: working out the value may change the list, and a problem in it has to show either way.
    if (this.f.acts(s.value) || (this.f.acts(s.target) && !this.f.isPlain(s.value)) || (s.op !== '=' && !this.f.isPlain(s.value)) || /"n[0-9a-z]{9}"[,)]/.test(code)) hold();
    const value = !narrow ? code : held && type.t === 'float' ? `(float)${code}` : narrow(code);
    if (s.target.kind === 'index' && this.f.typeOf(s.target.object).t === 'dictionary') {
      const on = this.f.typeOf(s.target.object) as Type & { t: 'dictionary' }, target = s.target;
      return [...out, ...this.at(s.target.object, (d) => {
        const key = this.simple(target.index, on.key), place = `${d}[${key.code}]`, old = `${d}.GetValueOrDefault(${key.code}, ${this.empty(on.value)})`;
        return [...key.first, s.op === '=' ? `${place} = ${value};` : `${place} = ${open(this.binary(op, old, stripOptional(on.value), code, type, s, plainNumber(s.value)))};`];
      })];
    }
    return [...out, ...this.at(s.target, (place) => write(place, value, type))];
  }
  /** x of a vector: 32 bits in Godot. */
  private isPart(e: Expr): boolean { return e.kind === 'member' && isVec(stripOptional(this.f.typeOf(e.object))) && this.f.typeOf(e).t === 'float'; }
  /** A value that is written more than once gets a name, unless it is short. */
  private simple(e: Expr, t: Type): { first: Lines; code: string } {
    const code = this.put(e, t);
    if (this.f.isPlain(e)) return { first: [], code };
    const n = this.local('place');
    return { first: [`${this.cs(t)} ${n} = ${code};`], code: n };
  }

  /** Finds the place an expression stands for and hands it to `use`. Places that do not exist are reported and skipped. A vector
      in a list or of an actor cannot be changed in part, so it is taken out, changed and put back. */
  private at(e: Expr, use: (place: string) => Lines): Lines {
    if (e.kind === 'member') {
      const on = stripOptional(this.f.typeOf(e.object));
      if (on.t !== 'actor') {
        const name = e.name.toUpperCase();
        if (e.object.kind === 'ref') { const optional = this.f.symbol(e.object)!.type.t === 'optional', p = this.names.get(this.f.symbol(e.object)!.node)!; if (!optional) return use(`${p}.${name}`); }
        return this.at(e.object, (p) => { const n = this.local('whole'); return [`${this.cs(on)} ${n} = ${p}${e.object.kind === 'ref' ? '.Value' : ''};`, ...use(`${n}.${name}`), `${p} = ${n};`]; });
      }
      if (e.object.kind === 'self') return use('_me.GlobalPosition');
      const who = this.simple(e.object, { t: 'optional', of: ACTOR });
      return [...who.first, `if (R.Exists(${who.code}, ${this.id(e)}))`, ...this.inside(() => braces(use(`${who.code}.GlobalPosition`)))];
    }
    if (e.kind === 'index') {
      const on = this.f.typeOf(e.object), i = this.simple(e.index, on.t === 'dictionary' ? on.key : INT), n = plainNumber(e.index);
      if (on.t === 'dictionary') return this.at(e.object, (p) => [...i.first, ...use(`${p}[${i.code}]`)]);
      return this.at(e.object, (p) => [...i.first, `if (R.Inside(${p}, ${i.code}, ${on.t === 'array' ? 0 : 1}, ${this.id(e)}))`, ...this.inside(() => braces(use(`${p}[${on.t === 'array' ? i.code : n !== null ? n - 1 : `${i.code} - 1`}]`)))]);
    }
    return use(e.kind === 'ref' && this.f.symbol(e) ? this.name(e) : this.value(e));
  }
  private name(e: Node): string { const s = this.f.symbol(e)!; return this.names.get(s.index === undefined ? s.node : `${s.node}:${s.index}`) ?? this.names.get(s.node)!; }

  // ------------------------------------------------------------ expressions

  /** A value on its own, where no outer brackets are needed. `direct`: the type is written right before it. */
  private put(e: Expr, want: Type, direct = false): string { return direct && want.t !== 'optional' && (e.kind === 'list' || e.kind === 'dictionary') ? this.literal(e, want, true) : open(this.as(e, want)); }
  /** A value that will be stored: lists are copied, unless they were made just now. */
  private keep(e: Expr, want: Type, direct = false): string {
    if (e.kind === 'list' || e.kind === 'dictionary') return this.put(e, want, direct);
    const code = this.put(e, want);
    if (!this.f.isStored(e)) return code;
    const t = this.f.typeOf(e);
    return t.t === 'optional' ? this.copy(`${this.atom(code)}!`, t.of) : this.copy(code, t);
  }

  /** The value, turned into the type its place needs. */
  private as(e: Expr, want: Type): string {
    const got = this.f.typeOf(e), w = stripOptional(want);
    if (e.kind === 'none') return 'null';
    if (e.kind === 'binary' && e.op === 'else') return this.otherwise(e, want.t === 'optional' ? got : want);
    if (got.t === 'int' && w.t === 'float') { const n = plainNumber(e); return n !== null ? float(n) : this.expr(e); }
    if (e.kind === 'list' || e.kind === 'dictionary') return this.literal(e, isContainer(w) ? w : got);
    // An actor may be gone since it was stored.
    if (stripOptional(got).t === 'actor' && e.kind === 'ref' && ['var', 'prop'].includes(this.f.symbol(e)?.kind ?? '')) return `R.Live(${this.expr(e)})`;
    return this.expr(e);
  }
  private literal(e: Expr & { kind: 'list' | 'dictionary' }, want: Type, direct = false): string {
    const items = e.kind === 'list' ? e.items.map((i) => this.keep(i, (want as { item: Type }).item)) : e.items.map((p) => { const { key, value } = want as Type & { t: 'dictionary' }; return `[${this.put(p.key, key)}] = ${this.keep(p.value, value)}`; });
    return `new${direct ? '' : ` ${this.cs(want)}`}()${items.length ? ` { ${items.join(', ')} }` : ''}`;
  }

  private expr(e: Expr): string {
    const code = this.value(e), t = this.f.typeOf(e);
    // C# reads everything at its turn, but a list that is changed later in the line is still the same list.
    if (!this.early.has(e.id) || !isContainer(stripOptional(t))) return code;
    return this.copy(t.t === 'optional' ? `${code}!` : code, stripOptional(t));
  }
  private value(e: Expr): string {
    const t = this.f.typeOf(e);
    switch (e.kind) {
      case 'int': return e.value.replaceAll('_', '').replace(/^0+(?=\d)/, '');
      case 'float': return float(plainNumber(e)!);
      case 'text': return literal(e.value);
      case 'bool': return String(e.value);
      case 'none': return 'null';
      case 'self': return '_me';
      case 'interp': return `$"${e.parts.map((p) => (p.kind === 'text' ? escape(p.value).replace(/[{}]/g, '$&$&') : `{${this.shown(p)}}`)).join('')}"`;
      case 'ref': {
        const s = this.f.symbol(e);
        if (!s) return ({ PI: 'Mathf.Pi', UP: 'Vector3.Up', RIGHT: 'Vector3.Right', FORWARD: 'Vector3.Forward' } as Record<string, string>)[e.name]!;
        const n = this.name(e);
        return s.type.t === 'optional' && t.t !== 'optional' && t.t !== 'none' && s.type.of.t !== 'actor' ? (isClass(s.type.of) ? `${n}!` : `${n}.Value`) : n;
      }
      case 'list': case 'dictionary': return this.as(e, t);
      case 'call': return this.call(e);
      case 'method': return this.method(e);
      case 'member': return this.member(e);
      case 'index': {
        const on = this.f.typeOf(e.object), o = open(this.expr(e.object));
        if (on.t === 'dictionary') { const code = `R.${isClass(on.value) || on.value.t === 'optional' ? 'GetOrNull' : 'Get'}(${o}, ${this.put(e.index, on.key)})`; return on.value.t === 'actor' ? `R.Live(${code})` : code; }
        const code = `R.At(${o}, ${open(this.expr(e.index))}, ${on.t === 'array' ? 0 : 1}, ${this.id(e)}${this.missing(on)})`;
        return (on as { item: Type }).item.t === 'actor' ? `R.Live(${code})` : code;
      }
      case 'unary': return e.op === 'not' ? `!${this.atom(this.expr(e.value))}` : `(-${this.expr(e.value)})`;
      case 'binary': {
        if (e.op === 'and' || e.op === 'or') return `(${this.expr(e.left)} ${e.op === 'and' ? '&&' : '||'} ${this.expr(e.right)})`;
        if (e.op === 'else') return this.otherwise(e, t);
        if (e.op === '==' || e.op === '!=') return this.equal(e.left, e.right, e.op);
        const lt = this.f.typeOf(e.left), rt = this.f.typeOf(e.right);
        let l = this.expr(e.left), r = this.expr(e.right);
        if (isVec(lt) && !isVec(rt) && e.op !== '/') r = single(r, e.right, rt);
        if (isVec(rt) && !isVec(lt)) l = single(l, e.left, lt);
        return this.binary(e.op, l, lt, r, rt, e, plainNumber(e.right));
      }
    }
  }
  /** Brackets around anything that is not already one piece. */
  private atom(c: string): string {
    if (/^@?[\w.]+!?$/.test(c) || /^"(?:[^"\\]|\\.)*"$/.test(c) || (c.startsWith('(') && open(c) !== c)) return c;
    // name(...): one piece when the bracket that opens first closes last.
    const m = /^(?:new )?[\w.<>?]+(?=\()/.exec(c);
    return m && open(c.slice(m[0].length)) !== c.slice(m[0].length) ? c : `(${c})`;
  }
  /** What a list of texts or lists gives when there is no such item. */
  private missing(list: Type): string { const item = (list as { item: Type }).item; return isContainer(item) || item.t === 'text' ? `, ${this.empty(item, true)}` : ''; }

  private shown(e: Expr): string {
    const t = this.f.typeOf(e);
    return t.t === 'text' ? (e.kind === 'text' ? literal(e.value) : open(this.expr(e)).includes('"') || /[?:]/.test(this.expr(e)) ? `(${open(this.expr(e))})` : open(this.expr(e))) : t.t === 'int' ? `${this.atom(this.expr(e))}` : e.kind === 'none' ? '"none"' : `R.Show(${open(this.expr(e))})`;
  }
  private equal(l: Expr, r: Expr, op: '==' | '!='): string {
    if (l.kind === 'none' && r.kind === 'none') return String(op === '==');
    const none = l.kind === 'none' ? r : r.kind === 'none' ? l : null, lt = this.f.typeOf(l), rt = this.f.typeOf(r), not = op === '==' ? '' : '!';
    if (none) {
      const s = none.kind === 'ref' ? this.f.symbol(none) : undefined, t = s?.type ?? this.f.typeOf(none), c = s ? this.name(none) : this.expr(none);
      if (stripOptional(t).t === 'actor') return `${op === '==' ? '!' : ''}R.Alive(${open(c)})`;
      return t.t === 'optional' ? `(${c} ${op} null)` : String(op === '!=');
    }
    if (stripOptional(lt).t === 'actor' || stripOptional(rt).t === 'actor') return `(R.Live(${open(this.expr(l))}) ${op} R.Live(${open(this.expr(r))}))`;
    if (isContainer(stripOptional(lt))) return `${not}R.Same(${this.put(l, lt)}, ${this.put(r, lt)})`;
    return `(${this.expr(l)} ${op} ${this.expr(r)})`;
  }

  private binary(op: BinaryOp, l: string, lt: Type, r: string, rt: Type, n: Node, constant: number | null): string {
    const both = (c: string, t: Type): string => (t.t !== 'int' ? c : /^-?\d+$/.test(c) ? `${c}.0` : `(double)${this.atom(c)}`);
    if (op === '+' && (lt.t === 'text' || rt.t === 'text')) {
      const text = (c: string, t: Type, side: 'left' | 'right'): string => (t.t === 'text' ? c : n.kind === 'binary' ? this.shown(n[side]) : n.kind === 'assign' && side === 'right' ? this.shown(n.value) : `R.Show(${c})`);
      return `(${text(l, lt, 'left')} + ${text(r, rt, 'right')})`;
    }
    if (op === '/') {
      if (isVec(lt)) return constant ? `(${l} / ${/[.e]/.test(r) ? r.replace(/(\d)(\)?)$/, '$1f$2') : r})` : `R.Div(${open(l)}, ${open(r)}, ${this.id(n)})`;
      return constant ? `(${l} / ${both(r, rt)})` : `R.Div(${open(l)}, ${open(r)}, ${this.id(n)})`;
    }
    if (op === '%') return constant ? `Mathf.PosMod(${open(l)}, ${lt.t === 'int' && rt.t === 'int' ? open(r) : open(both(r, rt))})` : `R.Mod(${open(l)}, ${open(r)}, ${this.id(n)})`;
    return `(${l} ${op === 'of' ? '*' : op} ${r})`;
  }

  /** x else y. The second value is only worked out when it is needed. */
  private otherwise(e: Expr & { kind: 'binary' }, want: Type): string {
    const lt = this.f.typeOf(e.left);
    if (lt.t !== 'optional') return this.as(e.left.kind === 'none' ? e.right : e.left, want);
    const l = lt.of.t === 'actor' ? `R.Live(${open(this.expr(e.left))})` : this.as(e.left, { t: 'optional', of: stripOptional(want) });
    return `(${l} ?? ${this.as(e.right, want)})`;
  }

  private member(e: Expr & { kind: 'member' }): string {
    if (e.object.kind === 'ref' && this.f.symbol(e.object)?.kind === 'enum') return `${this.name(e.object)}.${this.item(e.name)}`;
    const h = this.f.holder(e.object), name = findMember(h, e.name)!.name, o = this.expr(e.object), a = this.atom(o), on = stripOptional(this.f.typeOf(e.object));
    switch (h) {
      case 'vec2': case 'vec3': return name === 'length' ? `${a}.Length()` : name === 'direction' ? `${a}.Normalized()` : `${a}.${name.toUpperCase()}`;
      case 'list': {
        if (name === 'count') return `${a}.Count`;
        if (name === 'is_empty') return `(${a}.Count == 0)`;
        const code = name === 'first' ? `R.At(${open(o)}, 1, 1, ${this.id(e)}${this.missing(on)})` : `R.Last(${open(o)}, ${this.id(e)}${this.missing(on)})`;
        return (on as { item: Type }).item.t === 'actor' ? `R.Live(${code})` : code;
      }
      case 'dictionary': return name === 'count' ? `${a}.Count` : name === 'is_empty' ? `(${a}.Count == 0)` : `R.${pascal(name)}(${open(o)})`;
      case 'text': return name === 'length' ? `R.Length(${open(o)})` : name === 'is_empty' ? `(${o} == "")` : name === 'uppercase' ? `${a}.ToUpperInvariant()` : `${a}.ToLowerInvariant()`;
      case 'actor':
        if (e.object.kind === 'self') return name === 'pos' ? '_me.GlobalPosition' : name === 'forward' ? 'R.Forward(_me)' : '_me.Name.ToString()';
        return `R.${name === 'pos' ? 'Pos' : name === 'forward' ? 'Forward' : 'NameOf'}(${open(o)}, ${this.id(e)})`;
    }
  }

  private method(e: Expr & { kind: 'method' }): string {
    const h = this.f.holder(e.object), name = findMethod(h, e.name)!.name, o = open(this.expr(e.object)), on = stripOptional(this.f.typeOf(e.object));
    if (h === 'text') return `${this.atom(o)}.Contains(${open(this.expr(e.args[0]!))})`;
    if (h === 'actor') return `R.HasTag(${o}, ${open(this.expr(e.args[0]!))}, ${this.id(e)})`;
    if (on.t === 'dictionary') return `${this.atom(o)}.ContainsKey(${this.put(e.args[0]!, on.key)})`;
    const item = (on as { item: Type }).item;
    switch (name) {
      case 'has': return stripOptional(item).t === 'actor' || isContainer(item) ? `(R.Find(${o}, ${this.put(e.args[0]!, item)}, 0) != null)` : `${this.atom(o)}.Contains(${this.put(e.args[0]!, item)})`;
      case 'find': return `R.Find(${o}, ${this.put(e.args[0]!, item)}, ${on.t === 'array' ? 0 : 1})`;
      case 'pick_random': { const c = `R.Pick(${o}, ${this.id(e)}${this.missing(on)})`; return item.t === 'actor' ? `R.Live(${c})` : c; }
      default: return `R.Join(${o}, ${open(this.expr(e.args[0]!))})`;
    }
  }

  /** A call on a line of its own. This is where lists and dictionaries are changed. */
  private act(c: Expr & { kind: 'call' | 'method' }): Lines {
    const line = (code: string, call: boolean): Lines => [call ? `${open(code)};` : `_ = ${open(code)};`];
    if (c.kind === 'call') return line(this.call(c), !!this.f.fn(c.name) || this.f.typeOf(c).t === 'nothing' || this.f.acts(c));
    const b = findMethod(this.f.holder(c.object), c.name)!;
    if (!b.changes) return line(this.expr(c), false);
    const on = stripOptional(this.f.typeOf(c.object)), item: Type = on.t === 'dictionary' ? on.value : (on as { item: Type }).item, out: Lines = [];
    // The inputs first, then the place: working them out may change the list.
    const args = c.args.map((a, i) => {
      const t = on.t === 'dictionary' ? on.key : b.name === 'remove_at' || (b.name === 'insert' && i === 1) ? INT : item, code = b.name === 'add' || b.name === 'insert' ? this.keep(a, t) : this.put(a, t);
      if (!this.f.acts(a) && (!this.f.acts(c.object) || plainNumber(a) !== null)) return code;
      const n = this.local('value'); out.push(`${this.cs(t)} ${n} = ${code};`); return n;
    });
    const first = on.t === 'array' ? 0 : 1;
    return [...out, ...this.at(c.object, (p) => {
      switch (b.name) {
        case 'add': return [`${p}.Add(${args[0]});`];
        case 'insert': return [`R.Insert(${p}, ${args.join(', ')}, ${first}, ${this.id(c)});`];
        case 'remove': return [`R.Remove(${p}, ${args[0]});`];
        case 'remove_at': return [`R.RemoveAt(${p}, ${args[0]}, ${first}, ${this.id(c)});`];
        case 'sort': case 'shuffle': return [`R.${pascal(b.name)}(${p});`];
        default: return [`${p}.${pascal(b.name)}();`];
      }
    })];
  }

  private call(e: Expr & { kind: 'call' }): string {
    const own = this.f.symbol(e) && this.f.fn(e.name);
    if (own) {
      const types = this.f.a.fns.get(e.name)!.params;
      return `${this.names.get(own.id)}(${types.map((t, i) => { const a = e.args[i] ?? own.params[i]!.value!; return this.f.sharesInput(a, own) ? this.keep(a, t) : this.put(a, t); }).join(', ')})`;
    }
    const b = findFunction(e.name)!, t = this.f.typeOf(e), x = e.args.map((a) => this.put(a, this.f.typeOf(a))), f = e.args.map((a) => this.put(a, FLOAT)), scalar = t.t === 'float' || t.t === 'int';
    const v = e.args.map((a) => (isContainer(this.f.typeOf(a)) ? '' : open(single(this.as(a, this.f.typeOf(a)), a, this.f.typeOf(a)))));
    /** A place is an actor or a point. */
    const place = (i: number): string => { const a = e.args[i]!; return stripOptional(this.f.typeOf(a)).t === 'actor' ? (a.kind === 'self' ? '_me.GlobalPosition' : `R.Pos(${open(this.expr(a))}, ${this.id(e)})`) : x[i]!; };
    const step = (i: number): string => { const n = plainNumber(e.args[i]!); return n !== null && n >= 0 ? (scalar ? f[i]! : v[i]!) : scalar ? `Mathf.Max(0.0, ${f[i]})` : `(float)Mathf.Max(0.0, ${f[i]})`; };
    const g = t.t === 'int' ? x : f, a0 = !x.length ? '' : this.early.has(e.args[0]!.id) && isVec(this.f.typeOf(e.args[0]!)) ? `R.Now(${x[0]})` : this.atom(x[0]!);
    switch (b.name) {
      case 'abs': case 'min': case 'max': case 'clamp': return `Mathf.${pascal(b.name)}(${g.join(', ')})`;
      case 'sign': return `Mathf.Sign(${f[0]})`;
      case 'floor': case 'ceil': case 'round': return `R.${pascal(b.name)}(${f[0]})`;
      case 'root': return `Mathf.Sqrt(${plainNumber(e.args[0]!) !== null && plainNumber(e.args[0]!)! >= 0 ? f[0] : `Mathf.Max(0.0, ${f[0]})`})`;
      case 'pow': return `Mathf.Pow(${f.map((c, i) => (i ? c : `(double)${this.atom(c)}`)).join(', ')})`;
      case 'sin': case 'cos': return `Mathf.${pascal(b.name)}(Mathf.DegToRad((double)${this.atom(f[0]!)}))`;
      case 'angle': return `Mathf.RadToDeg(Mathf.Atan2((double)${this.atom(f[0]!)}, ${f[1]}))`;
      case 'lerp': return scalar ? `Mathf.Lerp((double)${this.atom(f[0]!)}, ${f[1]}, ${f[2]})` : `${a0}.Lerp(${x[1]}, ${v[2]})`;
      case 'vec2': return `new Vector2(${v.join(', ')})`;
      case 'vec3': return `new Vector3(${v.join(', ')})`;
      case 'dist': return `${a0}.DistanceTo(${x[1]})`;
      case 'dot': case 'cross': return `${a0}.${pascal(b.name)}(${x[1]})`;
      case 'angle_between': return `R.AngleBetween(${x.join(', ')})`;
      case 'same_way': return `(R.AngleBetween(${x.join(', ')}) <= R.SameWay)`;
      case 'opposite_way': return `(R.AngleBetween(${x.join(', ')}) >= 180.0 - R.SameWay)`;
      case 'move_to': return scalar ? `Mathf.MoveToward((double)${this.atom(f[0]!)}, ${f[1]}, ${step(2)})` : `${a0}.MoveToward(${x[1]}, ${step(2)})`;
      case 'smooth_to': { const w = `R.EaseAmount(${f[2]}, ${f[3] ?? 'R.FrameTime(this)'})`; return scalar ? `Mathf.Lerp((double)${this.atom(f[0]!)}, ${f[1]}, ${w})` : `${a0}.Lerp(${x[1]}, (float)${w})`; }
      case 'flat': case 'from_ground': case 'to_ground': return `R.${pascal(b.name)}(${x[0]})`;
      case 'meters': return this.as(e.args[0]!, FLOAT);
      case 'rand': return `R.Rand(${f.join(', ')})`;
      case 'rand_int': return `R.RandInt(${x.join(', ')})`;
      case 'chance': return `R.Chance(${f[0]})`;
      case 'log': return `R.Write(${this.written(e.args[0]!)})`;
      case 'time': return 'R.Time()';
      case 'held': return `Input.IsActionPressed(${x[0]})`;
      case 'axis': return `R.Axis(${x.join(', ')})`;
      case 'direction_from_keys': return `R.DirectionFromKeys(${x.join(', ')})`;
      case 'move': return `R.Move(_me, ${x[0]})`;
      case 'look_at': return `R.LookAt(_me, ${place(0)})`;
      case 'go_to': this.walks = true; return `R.GoTo(_me, _walk, ${place(0)}, ${f[1]}, ${f[2] ?? 'R.FrameTime(this)'})`;
      case 'go_toward': case 'go_away_from': return `R.${pascal(b.name)}(_me, ${place(0)}, ${f[1]}, R.FrameTime(this))`;
      case 'walk_with_keys': return `R.WalkWithKeys(_me, ${x.slice(0, 4).join(', ')}, ${f[4]}, R.FrameTime(this))`;
      case 'distance_to': return `R.DistanceTo(_me, ${place(0)})`;
      case 'is_near': return `(R.DistanceTo(_me, ${place(0)}) <= ${f[1]})`;
      case 'is_facing': return `R.IsFacing(_me, ${place(0)})`;
      case 'nav_path': return `R.NavPath(_me, ${x.join(', ')})`;
      case 'grid_path': return `R.GridPath(${x.join(', ')})`;
      case 'find': return `R.FindTag(this, ${x[0]})`;
      case 'find_all': return `R.FindAll(this, ${x[0]})`;
      case 'destroy': return `R.Destroy(${x[0]})`;
      case 'set_text': return `R.SetText(${x[0]}, ${this.written(e.args[1]!)})`;
      case 'set_visible': return `R.SetVisible(${x[0]}, ${x[1]})`;
      case 'restart_level': return 'R.RestartLevel(this)';
      default: throw new Error(`No C# version of ${b.name}`);
    }
  }

  /** Any value as the text that a script would write. */
  private written(e: Expr): string {
    return this.f.typeOf(e).t === 'text' ? open(this.expr(e)) : e.kind === 'none' ? '"none"' : `R.Show(${open(this.expr(e))})`;
  }
}

/** A number for a vector, which only takes 32 bits. */
function single(code: string, e: Expr, t: Type): string {
  const n = plainNumber(e), f = stripOptional(t).t === 'float' ? 'f' : '';
  if (n !== null) return n < 0 ? `(${n}${f})` : `${n}${f}`;
  if (!f) return code;
  if (e.kind === 'member' && /^[xyz]$/.test(e.name)) return code;
  return `(float)${/^[\w.]+$/.test(code) || (code.startsWith('(') && open(code) !== code) ? code : `(${open(code)})`}`;
}
