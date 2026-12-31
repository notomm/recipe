// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// One script becomes one typed GDScript file, a Node that acts on the 3D node above it. Numbers, logic, loops, Array, Dictionary
// and Vector3 are written in place; what is awkward or could stop the game goes through recipe_prelude.gd, called R.
import {
  analyze, eventName, Facts, findFunction, findMember, findMethod, hasErrors, isContainer, isList, plainNumber, RECIPE_VERSION, sealGenerated, stripOptional, walk, withoutBrackets,
  type BinaryOp, type Decl, type Diagnostic, type Expr, type FnNode, type IrDocument, type Node, type OnNode, type Scripts, type Stmt, type Type,
} from '@kitchen-suite/recipe-core';
import { TAKEN, TAKEN_TYPES } from './taken.ts';

/** Must match VERSION in recipe_prelude.gd. */
export const PRELUDE_VERSION = 2;

export interface GodotOptions {
  /** The .recp file name, for the first line. */
  file: string;
  /** The other scripts of the project, for `on Coin.scored(points)`. */
  scripts?: Scripts;
}
export interface GodotFiles { className: string; /** mover_recipe.gd */ fileName: string; source: string }

/** Mover becomes mover, JumpPad becomes jump_pad. */
const snake = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').toLowerCase();
/** What an event is called in Godot. */
export const signalOf = (event: string): string => free(event);
export const fileNameOf = (script: string): string => `${snake(script)}_recipe.gd`;
const classOf = (script: string): string => `${script.replace(/_/g, '').replace(/^./, (c) => c.toUpperCase())}Recipe`;

export function generateGodot(doc: IrDocument, options: GodotOptions): { files: GodotFiles | null; diagnostics: Diagnostic[] } {
  const analysis = analyze(doc.script, undefined, options.scripts);
  if (hasErrors(analysis.diagnostics)) return { files: null, diagnostics: analysis.diagnostics };
  return { files: new Generator(new Facts(doc.script, analysis, options.scripts), options).run(), diagnostics: [] };
}

const FLOAT: Type = { t: 'float' }, INT: Type = { t: 'int' }, ACTOR: Type = { t: 'actor' };
const TYPE_IDS: Partial<Record<Type['t'], string>> = { float: 'TYPE_FLOAT', int: 'TYPE_INT', enum: 'TYPE_INT', bool: 'TYPE_BOOL', text: 'TYPE_STRING', vec2: 'TYPE_VECTOR2', vec3: 'TYPE_VECTOR3', list: 'TYPE_ARRAY', array: 'TYPE_ARRAY', dictionary: 'TYPE_DICTIONARY' };
type Lines = string[];
const tab = (lines: Lines): Lines => lines.map((l) => (l ? `\t${l}` : l));
const open = withoutBrackets;
const literal = (s: string): string => `"${[...s].map((c) => (c === '"' || c === '\\' ? `\\${c}` : c === '\n' ? '\\n' : c === '\t' ? '\\t' : c.codePointAt(0)! < 0x20 || c === '\x7f' ? `\\u${c.codePointAt(0)!.toString(16).padStart(4, '0')}` : c)).join('')}"`;
const float = (n: number): string => { const s = String(n); return /[.e]/.test(s) ? s : `${s}.0`; };
/** Names of the generated script itself. */
const OWN = new Set(['_me', 'R', '_walk', '_on_start', '_on_tick', '_on_end', '_on_overlap', '_on_overlap_end']);
/** Words of the language. Items of an enum may have any other name. */
const WORDS = new Set('and as assert await break breakpoint class class_name const continue elif else enum extends false for func if in is namespace not null or pass preload return self signal static super trait true var void while yield'.split(' '));
const itemOf = (name: string): string => (WORDS.has(name.replace(/_+$/, '')) ? `${name}_` : name);
const taken = (name: string): boolean => TAKEN.has(name) || TAKEN_TYPES.has(name) || OWN.has(name);
/** A name Godot already has gets a _ behind it. So does that name with a _ of its own, so the two stay different. Depends on
    nothing else, because other scripts have to come up with the same name for an event. */
const free = (name: string): string => (taken(name.replace(/(?<=.)_+$/, '')) || taken(name) ? `${name}_` : name);

class Generator {
  private readonly f: Facts;
  private readonly o: GodotOptions;
  private readonly decls: Decl[];
  private readonly words = new Set<string>();
  private readonly early: Set<string>;
  private fn: FnNode | null = null;
  private walks = false;

  constructor(f: Facts, o: GodotOptions) {
    this.f = f; this.o = o; this.decls = f.script.body; this.early = f.changedLater();
    walk(f.script, (n) => { if ('name' in n && typeof n.name === 'string') this.words.add(n.name); if (n.kind === 'each') n.names.forEach((x) => this.words.add(x)); if (n.kind === 'on') n.args.forEach((x) => this.words.add(x)); });
  }

  // ------------------------------------------------------------ names and types

  private enumName(name: string): string { return TAKEN_TYPES.has(name) ? `${this.f.script.name}${name}` : name; }
  private temp(name: string): string { let n = name; for (let i = 2; this.words.has(n) || taken(n); i++) n = `${name}_${i}`; this.words.add(n); return n; }
  private id(n: Node): string { return `"${n.id}"`; }

  /** The type as GDScript writes it. `inside` an Array or Dictionary, where nested types cannot be written out. */
  private gd(t: Type, inside = false): string {
    switch (t.t) {
      case 'float': case 'int': case 'bool': return t.t;
      case 'text': return 'String';
      case 'vec2': return 'Vector2';
      case 'vec3': return 'Vector3';
      case 'actor': return 'Node3D';
      case 'enum': return this.enumName(t.name);
      case 'list': case 'array': return inside || t.item.t === 'optional' ? 'Array' : `Array[${this.gd(t.item, true)}]`;
      case 'dictionary': return inside ? 'Dictionary' : `Dictionary[${this.gd(t.key, true)}, ${this.gd(t.value, true)}]`;
      case 'optional': return t.of.t === 'actor' ? 'Node3D' : 'Variant';
      case 'nothing': return 'void';
      default: return 'Variant';
    }
  }
  private empty(t: Type, direct = false): string {
    switch (t.t) {
      case 'float': return '0.0';
      case 'int': return '0';
      case 'bool': return 'false';
      case 'text': return '""';
      case 'vec2': return 'Vector2.ZERO';
      case 'vec3': return 'Vector3.ZERO';
      case 'enum': { const e = this.decls.find((d) => d.kind === 'enum' && d.name === t.name) as Decl & { kind: 'enum' }; return `${this.enumName(t.name)}.${itemOf(e.items[0]!)}`; }
      case 'list': case 'array': case 'dictionary': return direct ? (t.t === 'dictionary' ? '{}' : '[]') : this.typed(t.t === 'dictionary' ? '{}' : '[]', t);
      default: return 'null';
    }
  }
  /** A list literal that knows its type even where nothing around it says so. */
  private typed(code: string, t: Type): string {
    const one = (x: Type): string => (x.t === 'actor' ? 'TYPE_OBJECT, "Node3D", null' : `${TYPE_IDS[x.t] ?? 'TYPE_NIL'}, "", null`);
    if (isList(t) && t.item.t !== 'optional') return `Array(${code}, ${one(t.item)})`;
    if (t.t === 'dictionary') return `Dictionary(${code}, ${one(t.key)}, ${one(t.value)})`;
    return code;
  }

  // ------------------------------------------------------------ the file

  run(): GodotFiles {
    const script = this.f.script, name = classOf(script.name), mark = (n: Node): string => `# @recipe-node: ${n.id}`;
    const notes = (d: Node & { lead?: string[]; trail?: string }): Lines => [...(d.lead ?? []).filter(Boolean), ...(d.trail ? [d.trail] : [])].map((l) => `## ${l.replace(/^#+\s*/, '')}`);
    const head: Lines = [], enums: Lines = [], events: Lines = [], consts: Lines = [], props: Lines = [], vars: Lines = [], start: Lines = [], body: Lines = [];
    const block = (out: Lines, d: Node, sign: string, lines: Lines): void => { out.push(...notes(d as Node & { lead?: string[] }), `${sign} ${mark(d)}`, ...tab(lines.length ? lines : ['pass']), '', ''); };

    for (const d of this.decls) {
      const t = this.f.typeOf(d);
      switch (d.kind) {
        case 'enum': enums.push(...notes(d), `enum ${this.enumName(d.name)} { ${d.items.map(itemOf).join(', ')} } ${mark(d)}`); break;
        case 'event': events.push(...notes(d), `signal ${free(d.name)}${d.params.length ? `(${d.params.map((p) => `${free(p.name)}: ${this.gd(this.f.typeOf(p))}`).join(', ')})` : ''} ${mark(d)}`); break;
        case 'const': consts.push(...notes(d), `${this.isConst(d.value) ? 'const' : 'static var'} ${free(d.name)}: ${this.gd(t)} = ${this.put(d.value, t, true)} ${mark(d)}`); break;
        case 'prop': {
          const range = d.min && d.max ? `_range(${this.put(d.min, t)}, ${this.put(d.max, t)})` : '';
          props.push(...notes(d), `${t.t === 'optional' && t.of.t !== 'actor' ? '' : `@export${range} `}var ${free(d.name)}: ${this.gd(t)} = ${d.value ? this.keep(d.value, t, true) : this.empty(t, true)} ${mark(d)}`);
          break;
        }
        case 'var': {
          // A variable that starts from a property has to see the value set in the editor, so it waits for _ready.
          const now = !d.value || this.f.isFixed(d.value);
          vars.push(...notes(d), `var ${free(d.name)}: ${this.gd(t)} = ${d.value && now ? this.keep(d.value, t, true) : this.empty(t, true)} ${mark(d)}`);
          if (d.value && !now) start.push(`${free(d.name)} = ${this.keep(d.value, t, true)} ${mark(d)}`);
          break;
        }
        case 'fn': {
          this.fn = d;
          const info = this.f.a.fns.get(d.name)!;
          const params = d.params.map((p, i) => `${free(p.name)}: ${this.gd(info.params[i]!)}${p.value ? ` = ${this.put(p.value, info.params[i]!, true)}` : ''}`).join(', ');
          block(body, d, `func ${free(d.name)}(${params}) -> ${this.gd(info.returns)}:`, [...this.body(d), ...(info.returns.t !== 'nothing' && !this.f.returns(d.body) ? [`return ${this.empty(info.returns, true)}`] : [])]);
          this.fn = null;
          break;
        }
        case 'on':
      }
    }

    const on = (e: string): OnNode[] => this.decls.filter((d): d is OnNode => d.kind === 'on' && d.of === undefined && eventName(d.event) === e);
    const ready: Lines = [], ticks: Lines = [], ends: Lines = [];
    const handler = (d: OnNode, called: string, given: [string, Type][], first: Lines = []): void => {
      // A name with _ in front tells GDScript that it is not used on purpose.
      const args = given.map(([g, t], i) => { const n = d.args[i]; return `${n === undefined ? `_${g}` : this.f.isUsed(d.body, d.id, i) ? free(n) : `_${n}`}: ${this.gd(t)}`; });
      block(body, d, `func ${called}(${args.join(', ')}) -> void:`, [...first, ...this.body(d)]);
    };
    for (const d of on('start')) { handler(d, '_on_start', []); start.push('_on_start()'); }
    for (const e of ['press', 'release'] as const) for (const d of on(e)) {
      const n = this.temp(`_on_${e}_${d.filter!.replace(/[^A-Za-z0-9_]+/g, '_')}`);
      handler(d, n, []);
      ticks.push(`if R.${e === 'press' ? 'pressed' : 'released'}(${literal(d.filter!)}):`, `\t${n}()`);
    }
    for (const d of on('tick')) { handler(d, '_on_tick', [['delta', FLOAT]]); ticks.push('_on_tick(delta)'); }
    for (const d of on('end')) { handler(d, '_on_end', []); ends.push('_on_end()'); }
    const touch = (['overlap', 'overlap_end'] as const).map((e) => { const [d] = on(e); if (d) handler(d, `_on_${e}`, [['other', ACTOR]]); return d ? `_on_${e}` : 'Callable()'; });
    if (on('overlap').length || on('overlap_end').length) ready.push(`R.touch(_me, ${touch.join(', ')})`);
    for (const d of this.decls) if (d.kind === 'on' && d.of !== undefined) {
      const n = this.temp(`_on_${snake(d.of)}_${d.event}`), types = this.f.heard(d), who = d.args[types.length];
      const sender = who === undefined ? '_sender' : free(who);
      const given: [string, Type][] = [...types.map((t, i): [string, Type] => [`value_${i + 1}`, t]), ['sender', ACTOR]];
      const args = given.map(([g, t], i) => { const a = d.args[i]; return `${i === types.length ? sender : a === undefined ? `_${g}` : this.f.isUsed(d.body, d.id, i) ? free(a) : `_${a}`}: ${this.gd(t)}`; });
      block(body, d, `func ${n}(${args.join(', ')}) -> void:`, [`if not R.alive(_me) or not R.alive(${sender}):`, '\treturn', ...this.body(d)]);
      ready.push(`R.hear(self, ${literal(d.of)}, ${literal(free(d.event))}, ${n})`);
    }

    head.push(`class_name ${name}`, 'extends Node');
    head.push(...(script.lead ?? []).filter(Boolean).map((l) => `## ${l.replace(/^#+\s*/, '')}`));
    const sections = [
      head, ['const R := preload("recipe_prelude.gd")'], enums, events, consts, props,
      [...vars, '## The 3D node this script belongs to.', 'var _me: Node3D', ...(this.walks ? ['var _walk := R.Walk.new()'] : [])],
    ].filter((s) => s.length).map((s) => s.join('\n')).join('\n\n');
    const hooks: Lines = [];
    const hook = (sign: string, lines: Lines): void => { hooks.push(sign, ...tab(lines), '', ''); };
    if (events.length) hook('func _init() -> void:', [`add_to_group(${literal(`recipe:${script.name}`)})`]);
    const actions = [...new Set(this.actions())];
    hook('func _ready() -> void:', ['_me = R.actor_of(self)', ...(actions.length ? [`R.need_actions([${actions.map(literal).join(', ')}])`] : []), ...ready, ...start]);
    if (ticks.length) hook(`func _physics_process(${on('tick').length ? 'delta' : '_delta'}: float) -> void:`, ticks);
    if (ends.length) hook('func _exit_tree() -> void:', ends);
    const text = `${sections}\n\n\n${[...hooks, ...body].join('\n').trimEnd()}\n`;
    return { className: name, fileName: fileNameOf(script.name), source: sealGenerated(text, { file: this.o.file, recipeVersion: RECIPE_VERSION, comment: '#' }) };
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
  private isConst(e: Expr): boolean {
    let simple = true;
    walk(e, (n) => { if (['call', 'method', 'index', 'interp', 'binary', 'member'].includes(n.kind) && !(n.kind === 'call' && ['vec2', 'vec3'].includes(n.name)) && !(n.kind === 'binary' && ['+', '-', '*'].includes(n.op) && this.f.typeOf(n).t !== 'text') && !(n.kind === 'member' && this.f.typeOf(n).t === 'enum')) simple = false; if (n.kind === 'ref') { const s = this.f.symbol(n), d = s && this.decls.find((x) => x.id === s.node); if (d?.kind === 'const' && !this.isConst(d.value)) simple = false; } });
    return simple;
  }

  // ------------------------------------------------------------ statements

  private body(d: FnNode | OnNode): Lines {
    const out: Lines = [];
    // Variables made without `var` belong to the whole function.
    walk(d, (n) => { if (n.kind === 'var' && n.bare) { const t = this.f.typeOf(n); out.push(`var ${free(n.name)}: ${this.gd(t)} = ${this.empty(t, true)}`); } });
    return [...out, ...this.block(d.body)];
  }
  private block(body: Stmt[]): Lines {
    return body.flatMap((s) => {
      const lines = this.statement(s);
      if (lines.length) lines[0] = `${lines[0]} # @recipe-node: ${s.id}`;
      return [...(s.lead ?? []).filter(Boolean).map((l) => `# ${l.replace(/^#+\s*/, '')}`), ...lines];
    });
  }
  private nested(body: Stmt[]): Lines { const b = this.block(body); return tab(b.length ? b : ['pass']); }

  private statement(s: Stmt): Lines {
    switch (s.kind) {
      case 'var': {
        const t = this.f.typeOf(s), value = s.value ? this.keep(s.value, t, true) : this.empty(t, true);
        return [s.bare ? `${free(s.name)} = ${value}` : `var ${free(s.name)}: ${this.gd(t)} = ${value}`];
      }
      case 'assign': return this.assign(s);
      case 'do': return this.act(s.call);
      case 'stop': return ['break'];
      case 'skip': return ['continue'];
      case 'return': { if (!s.value) return ['return']; const t = this.f.a.fns.get(this.fn!.name)!.returns; return [`return ${this.f.returnsStored(s.value) ? this.keep(s.value, t, true) : this.put(s.value, t, true)}`]; }
      case 'emit': {
        const params = (this.decls.find((d) => d.kind === 'event' && d.name === s.event) as Decl & { kind: 'event' }).params;
        // Godot hands a variable of the script to every listener as it is at that moment. When an answer can come back and change it, a copy goes out.
        const first: Lines = [], answers = this.decls.some((d) => d.kind === 'on' && d.of !== undefined);
        const args = s.args.map((a, i) => { const t = this.f.typeOf(params[i]!); if (answers && a.kind === 'ref' && this.f.isShared(a)) { const n = this.temp('value'); first.push(`var ${n}: ${this.gd(t)} = ${this.keep(a, t)}`); return n; } return this.keep(a, t); });
        return [...first, `${free(s.event)}.emit(${args.join(', ')})`];
      }
      case 'if': return [...s.branches.flatMap((b, i) => [`${i ? 'elif' : 'if'} ${open(this.expr(b.cond))}:`, ...this.nested(b.body)]), ...(s.otherwise ? ['else:', ...this.nested(s.otherwise.body)] : [])];
      case 'match': {
        if (!s.cases.length && !s.otherwise) return [`${this.temp('_unused')} = ${this.expr(s.subject)}`];
        const t = this.f.typeOf(s.subject);
        return [`match ${open(this.expr(s.subject))}:`, ...tab([...s.cases.flatMap((c) => [`${c.values.map((v) => this.put(v, t)).join(', ')}:`, ...this.nested(c.body)]), ...(s.otherwise ? ['_:', ...this.nested(s.otherwise.body)] : [])])];
      }
      case 'while': { const n = this.temp('rounds'); return [`var ${n}: int = 0`, `while ${open(this.expr(s.cond))}:`, ...tab([`${n} += 1`, `if R.too_long(${n}, ${this.id(s)}):`, '\tbreak']), ...this.nested(s.body).filter((l) => l !== '\tpass')]; }
      case 'repeat': return [`for ${this.temp('_round')}: int in ${open(this.expr(s.count))}:`, ...this.nested(s.body)];
      case 'range': return this.range(s);
      case 'each': return this.each(s);
    }
  }

  private range(s: Stmt & { kind: 'range' }): Lines {
    const t = this.f.countsInts(s) ? INT : FLOAT, step = s.step ? plainNumber(s.step) : 1, name = this.f.isUsed(s.body, s.id) ? free(s.name) : `_${s.name}`;
    if (t.t === 'int' && step !== null && step !== 0) {
      const last = plainNumber(s.to), side = step > 0 ? 1 : -1;
      return [`for ${name}: int in range(${open(this.expr(s.from))}, ${last !== null ? last + side : `${this.expr(s.to)} ${side > 0 ? '+' : '-'} 1`}${step === 1 ? '' : `, ${step}`}):`, ...this.nested(s.body)];
    }
    // Counted, not added up, so 0 to 1 step 0.1 does not drift.
    const type = this.gd(t), a = this.temp('first'), b = this.temp('last'), by = this.temp('step'), i = this.temp(name.startsWith('_') ? '_round' : 'round');
    return [`var ${a}: ${type} = ${this.put(s.from, t)}`, `var ${b}: ${type} = ${this.put(s.to, t)}`, `var ${by}: ${type} = ${s.step ? this.put(s.step, t) : t.t === 'int' ? '1' : '1.0'}`,
      `for ${i}: int in R.rounds(${a}, ${b}, ${by}, ${this.id(s)}):`, ...(name.startsWith('_') ? [] : [`\tvar ${name}: ${type} = ${a} + ${by} * ${i}`]), ...this.nested(s.body)];
  }

  /** The loop goes over the list as it was at the start. The copy is left out when nothing inside can change the list. */
  private each(s: Stmt & { kind: 'each' }): Lines {
    const t = this.f.typeOf(s.source), out: Lines = [], uses = s.names.map((_, i) => this.f.isUsed(s.body, s.id, i));
    let source = open(this.expr(s.source));
    if (!this.f.loopIsSafe(s) && this.f.isStored(s.source)) source = `${this.atom(source)}.duplicate(true)`;
    const local = (name: string, type: Type, from: string): string => `\tvar ${free(name)}: ${this.gd(type)} = ${type.t === 'actor' ? `R.live(${from})` : from}`;
    const hold = (): void => { if (!/^\w+$/.test(source)) { const n = this.temp('items'); out.push(`var ${n}: ${this.gd(t)} = ${source}`); source = n; } };
    if (t.t === 'dictionary') {
      hold();
      const key = uses[0] || uses[1] ? (uses[0] && t.key.t !== 'actor' ? free(s.names[0]!) : this.temp('key')) : `_${s.names[0]}`;
      out.push(`for ${key}${t.key.t === 'actor' ? '' : `: ${this.gd(t.key, true)}`} in ${source}:`, ...(uses[0] && t.key.t === 'actor' ? [local(s.names[0]!, t.key, key)] : []), ...(uses[1] ? [local(s.names[1]!, t.value, `${source}[${key}]`)] : []), ...this.nested(s.body));
      return out;
    }
    const item = (t as { item: Type }).item, k = s.names.length - 1;
    if (k === 0) {
      const plain = item.t !== 'actor' && item.t !== 'optional', name = !uses[0] ? `_${s.names[0]}` : item.t === 'actor' ? this.temp('item') : free(s.names[0]!);
      return [`for ${name}${plain ? `: ${this.gd(item, true)}` : ''} in ${source}:`, ...(uses[0] && item.t === 'actor' ? [local(s.names[0]!, item, name)] : []), ...this.nested(s.body)];
    }
    hold();
    const i = uses[0] || uses[1] ? free(s.names[0]!) : `_${s.names[0]}`, first = t.t === 'array' ? 0 : 1;
    out.push(`for ${i}: int in ${first ? `range(1, ${source}.size() + 1)` : `${source}.size()`}:`, ...(uses[1] ? [local(s.names[1]!, item, `${source}[${first ? `${i} - 1` : i}]`)] : []), ...this.nested(s.body));
    return out;
  }

  private assign(s: Stmt & { kind: 'assign' }): Lines {
    const t = s.target.kind === 'ref' ? this.f.symbol(s.target)!.type : this.f.typeOf(s.target), inner = stripOptional(t), vt = this.f.typeOf(s.value), op = s.op[0] as BinaryOp;
    const write = (place: string, value: string, type: Type): Lines => {
      if (s.op === '=') return [`${place} = ${value}`];
      if ((op === '+' || op === '-' || op === '*') && inner.t !== 'text' && t.t !== 'optional') return [`${place} ${s.op} ${value}`];
      return [`${place} = ${open(this.binary(op, place, inner, value, type, s, plainNumber(s.value)))}`];
    };
    const type = s.op === '=' ? t : inner.t === 'float' && vt.t === 'int' ? FLOAT : vt;
    let code = s.op === '=' ? this.keep(s.value, t, s.target.kind === 'ref') : '+-*'.includes(op) && inner.t !== 'text' && t.t !== 'optional' ? this.put(s.value, type) : this.as(s.value, type);
    if (s.target.kind === 'ref') return write(free(s.target.name), code, type);
    // The value first, then the place: working out the value may change the list, and a problem in it has to show either way.
    const out: Lines = [];
    if (this.f.acts(s.value) || (this.f.acts(s.target) && !this.f.isPlain(s.value)) || /"n[0-9a-z]{9}"[,)]/.test(code)) { const v = this.temp('value'); out.push(`var ${v}: ${this.gd(type)} = ${open(code)}`); code = v; }
    if (s.target.kind === 'index' && this.f.typeOf(s.target.object).t === 'dictionary') {
      const on = this.f.typeOf(s.target.object) as Type & { t: 'dictionary' };
      return [...out, ...this.at(s.target.object, (d) => {
        const key = this.simple(s.target.kind === 'index' ? s.target.index : s.target, on.key), place = `${d}[${key.code}]`;
        const old = `${d}.get(${key.code}, ${this.empty(on.value)})`;
        return [...key.first, s.op === '=' ? `${place} = ${code}` : `${place} = ${open(this.binary(op, old, stripOptional(on.value), code, type, s, plainNumber(s.value)))}`];
      })];
    }
    return [...out, ...this.at(s.target, (place) => write(place, code, type))];
  }
  /** A value that is written more than once gets a name, unless it is short. */
  private simple(e: Expr, t: Type): { first: Lines; code: string } {
    const code = this.put(e, t);
    if (this.f.isPlain(e)) return { first: [], code };
    const n = this.temp('place');
    return { first: [`var ${n}: ${this.gd(t)} = ${code}`], code: n };
  }

  /** Finds the place an expression stands for and hands it to `use`. Places that do not exist are reported and skipped. */
  private at(e: Expr, use: (place: string) => Lines): Lines {
    if (e.kind === 'member') {
      const on = stripOptional(this.f.typeOf(e.object));
      if (on.t !== 'actor') return this.at(e.object, (p) => use(`${p}.${e.name}`));
      if (e.object.kind === 'self') return use('_me.global_position');
      const who = this.simple(e.object, { t: 'optional', of: ACTOR });
      return [...who.first, `if R.exists(${who.code}, ${this.id(e)}):`, ...tab(use(`${who.code}.global_position`))];
    }
    if (e.kind === 'index') {
      const on = this.f.typeOf(e.object), i = this.simple(e.index, on.t === 'dictionary' ? on.key : INT), n = plainNumber(e.index);
      if (on.t === 'dictionary') return this.at(e.object, (p) => [...i.first, ...use(`${p}[${i.code}]`)]);
      return this.at(e.object, (p) => [...i.first, `if R.inside(${p}, ${i.code}, ${on.t === 'array' ? 0 : 1}, ${this.id(e)}):`, ...tab(use(`${p}[${on.t === 'array' ? i.code : n !== null ? n - 1 : `${i.code} - 1`}]`))]);
    }
    return use(this.value(e));
  }

  // ------------------------------------------------------------ expressions

  /** A value on its own, where no outer brackets are needed. `direct`: the place says its type, so a literal does not have to. */
  private put(e: Expr, want: Type, direct = false): string { return direct && want.t !== 'optional' && (e.kind === 'list' || e.kind === 'dictionary') ? this.literal(e, want) : open(this.as(e, want)); }
  /** A value that will be stored: lists are copied, unless they were made just now. */
  private keep(e: Expr, want: Type, direct = false): string {
    if (e.kind === 'list' || e.kind === 'dictionary') return this.put(e, want, direct);
    const code = this.put(e, want);
    if (!this.f.isStored(e)) return code;
    const t = this.f.typeOf(e);
    return t.t === 'optional' ? `R.copy(${code})` : `${this.atom(code)}.duplicate(true)`;
  }

  /** The value, turned into the type its place needs. */
  private as(e: Expr, want: Type): string {
    const got = this.f.typeOf(e), w = stripOptional(want);
    if (e.kind === 'none') return 'null';
    if (e.kind === 'binary' && e.op === 'else') return this.otherwise(e, want.t === 'optional' ? got : want);
    if (got.t === 'int' && w.t === 'float') { const n = plainNumber(e); return n !== null ? float(n) : `float(${open(this.expr(e))})`; }
    if (e.kind === 'list' || e.kind === 'dictionary') { const like = isContainer(w) ? w : got; return this.typed(this.literal(e, like), like); }
    if (got.t === 'optional' && got.of.t === 'int' && w.t === 'float') return `R.to_float(${open(this.expr(e))})`;
    // An actor may be gone since it was stored. Godot stops when such a leftover is handed on.
    if (stripOptional(got).t === 'actor' && this.isOld(e)) return `R.live(${this.expr(e)})`;
    return this.expr(e);
  }
  private literal(e: Expr & { kind: 'list' | 'dictionary' }, want: Type): string {
    if (e.kind === 'list') return `[${e.items.map((i) => this.keep(i, (want as { item: Type }).item)).join(', ')}]`;
    const { key, value } = want as Type & { t: 'dictionary' };
    return `{${e.items.map((p) => `${this.put(p.key, key)}: ${this.keep(p.value, value)}`).join(', ')}}`;
  }
  private isOld(e: Expr): boolean { return e.kind === 'ref' && ['var', 'prop'].includes(this.f.symbol(e)?.kind ?? ''); }

  private expr(e: Expr): string {
    const code = this.value(e);
    if (!this.early.has(e.id)) return code;
    const t = this.f.typeOf(e);
    return isContainer(t) ? `${this.atom(code)}.duplicate(true)` : isContainer(stripOptional(t)) ? `R.copy(${open(code)})` : `R.now(${open(code)})`;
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
      case 'interp': return `(${e.parts.map((p) => this.shown(p)).join(' + ')})`;
      case 'ref': return this.f.symbol(e) ? free(e.name) : ({ PI: 'PI', UP: 'Vector3.UP', RIGHT: 'Vector3.RIGHT', FORWARD: 'Vector3.FORWARD' } as Record<string, string>)[e.name]!;
      case 'list': case 'dictionary': return this.as(e, t);
      case 'call': return this.call(e);
      case 'method': return this.method(e);
      case 'member': return this.member(e);
      case 'index': {
        const on = this.f.typeOf(e.object), o = this.expr(e.object);
        if (on.t === 'dictionary') return on.value.t === 'actor' ? `R.live(${this.on(e.object, o, 'get', [e.index], [this.put(e.index, on.key)])})` : this.on(e.object, o, 'get', [e.index], [this.put(e.index, on.key)]);
        return `R.at(${open(o)}, ${open(this.expr(e.index))}, ${on.t === 'array' ? 0 : 1}, ${this.id(e)}${this.missing(on)})`;
      }
      case 'unary': return e.op === 'not' ? `(not ${this.expr(e.value)})` : `(-${this.expr(e.value)})`;
      case 'binary': {
        if (e.op === 'and' || e.op === 'or') return `(${this.expr(e.left)} ${e.op} ${this.expr(e.right)})`;
        if (e.op === 'else') return this.otherwise(e, t);
        if (e.op === '==' || e.op === '!=') return this.equal(e.left, e.right, e.op);
        return this.binary(e.op, this.expr(e.left), this.f.typeOf(e.left), this.expr(e.right), this.f.typeOf(e.right), e, plainNumber(e.right));
      }
    }
  }
  /** object.name(inputs). Godot works out the inputs before the object, so where that shows, a helper keeps the order. */
  private on(object: Expr, code: string, name: string, inputs: Expr[], codes: string[]): string {
    const late = inputs.some((i) => this.f.acts(i)), plain = (e: Expr): boolean => this.f.isPlain(e) && (e.kind !== 'ref' || !this.f.isShared(e));
    if ((late && !plain(object)) || (this.f.acts(object) && !inputs.every(plain))) return `R.call_on(${open(code)}, "${name}", [${codes.join(', ')}])`;
    return `${this.atom(code)}.${name}(${codes.join(', ')})`;
  }
  /** What a list of lists gives when there is no such item: Godot does not know the type of the inner ones. */
  private missing(list: Type): string { const item = (list as { item: Type }).item; return isContainer(item) ? `, ${this.empty(item)}` : ''; }
  /** Brackets around anything that is not already one piece. */
  private atom(c: string): string { return /^[\w.]+(\([^()]*\))?$/.test(c) || (c.startsWith('(') && open(c) !== c) || /^"(?:[^"\\]|\\.)*"$/.test(c) || /^R\.\w+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)$/.test(c) ? c : `(${c})`; }

  /** A value as text. Enums are numbers in Godot, so their names have to come along. */
  private shown(e: Expr): string {
    const t = this.f.typeOf(e);
    if (t.t === 'text') return this.expr(e);
    if (e.kind === 'none') return '"none"';
    if (t.t === 'int' || t.t === 'bool') return `str(${open(this.expr(e))})`;
    const names = (x: Type): string => (x.t === 'enum' ? this.enumName(x.name) : x.t === 'optional' ? names(x.of) : isList(x) ? names(x.item) : x.t === 'dictionary' ? names(x.value) : '');
    const value = names(t), key = t.t === 'dictionary' ? names(t.key) : '';
    return `R.show(${open(this.expr(e))}${value || key ? `, ${value || 'null'}` : ''}${key ? `, ${key}` : ''})`;
  }
  private equal(l: Expr, r: Expr, op: '==' | '!='): string {
    if (l.kind === 'none' && r.kind === 'none') return String(op === '==');
    const none = l.kind === 'none' ? r : r.kind === 'none' ? l : null, lt = this.f.typeOf(l), rt = this.f.typeOf(r);
    if (none) {
      const t = none.kind === 'ref' ? (this.f.symbol(none)?.type ?? this.f.typeOf(none)) : this.f.typeOf(none), c = this.expr(none);
      return stripOptional(t).t === 'actor' ? (op === '==' ? `(not R.alive(${open(c)}))` : `R.alive(${open(c)})`) : `(${c} ${op} null)`;
    }
    if (stripOptional(lt).t === 'actor' || stripOptional(rt).t === 'actor') return op === '==' ? `R.same(${this.put(l, lt)}, ${this.put(r, rt)})` : `(not R.same(${this.put(l, lt)}, ${this.put(r, rt)}))`;
    return `(${this.expr(l)} ${op} ${this.expr(r)})`;
  }

  private binary(op: BinaryOp, l: string, lt: Type, r: string, rt: Type, n: Node, constant: number | null): string {
    const both = (c: string, t: Type): string => (t.t !== 'int' ? c : /^-?\d+$/.test(c) ? `${c}.0` : `float(${open(c)})`);
    if (op === '+' && (lt.t === 'text' || rt.t === 'text')) {
      const text = (c: string, t: Type, side: 'left' | 'right'): string => (t.t === 'text' ? c : n.kind === 'binary' ? this.shown(n[side]) : n.kind === 'assign' && side === 'right' ? this.shown(n.value) : `R.show(${c})`);
      return `(${text(l, lt, 'left')} + ${text(r, rt, 'right')})`;
    }
    if (op === '/') return constant ? `(${both(l, lt)} / ${lt.t === 'int' ? r : r})` : lt.t === 'vec2' || lt.t === 'vec3' ? `R.div(${open(l)}, ${open(both(r, rt))}, ${this.id(n)})` : `R.divide(${open(both(l, lt))}, ${open(both(r, rt))}, ${this.id(n)})`;
    if (op === '%') {
      if (lt.t === 'int' && rt.t === 'int') return constant ? `posmod(${open(l)}, ${open(r)})` : `R.mod(${open(l)}, ${open(r)}, ${this.id(n)})`;
      return constant ? `fposmod(${open(both(l, lt))}, ${open(both(r, rt))})` : `R.fmod(${open(both(l, lt))}, ${open(both(r, rt))}, ${this.id(n)})`;
    }
    return `(${l} ${op === 'of' ? '*' : op} ${r})`;
  }

  /** x else y. The second value is only worked out when it is needed. */
  private otherwise(e: Expr & { kind: 'binary' }, want: Type): string {
    const lt = this.f.typeOf(e.left);
    if (lt.t !== 'optional') return this.as(e.left.kind === 'none' ? e.right : e.left, want);
    const w = stripOptional(want), l = this.as(e.left, { t: 'optional', of: w }), actor = lt.of.t === 'actor';
    const r = this.as(e.right, want);
    if (e.left.kind === 'ref') { const c = this.expr(e.left); return actor ? `(${c} if R.alive(${c}) else ${r})` : `(${l} if ${c} != null else ${r})`; }
    if (this.f.isPlain(e.right)) return `R.or_else(${open(l)}, ${open(r)})`;
    return `R.or_work_out(${open(l)}, (func() -> ${this.gd(want)}: return ${open(r)}))`;
  }

  private member(e: Expr & { kind: 'member' }): string {
    if (e.object.kind === 'ref' && this.f.symbol(e.object)?.kind === 'enum') return `${this.enumName(e.object.name)}.${itemOf(e.name)}`;
    const h = this.f.holder(e.object), name = findMember(h, e.name)!.name, o = this.expr(e.object), a = this.atom(o);
    switch (h) {
      case 'vec2': case 'vec3': return name === 'length' ? `${a}.length()` : name === 'direction' ? `${a}.normalized()` : `${a}.${name}`;
      case 'list': return name === 'count' ? `${a}.size()` : name === 'is_empty' ? `${a}.is_empty()` : name === 'first' ? `R.at(${open(o)}, 1, 1, ${this.id(e)}${this.missing(stripOptional(this.f.typeOf(e.object)))})` : `R.last(${open(o)}, ${this.id(e)}${this.missing(stripOptional(this.f.typeOf(e.object)))})`;
      case 'dictionary': return name === 'count' ? `${a}.size()` : name === 'is_empty' ? `${a}.is_empty()` : `R.${name}(${open(o)})`;
      case 'text': return name === 'length' ? `${a}.length()` : name === 'is_empty' ? `${a}.is_empty()` : name === 'uppercase' ? `${a}.to_upper()` : `${a}.to_lower()`;
      case 'actor':
        if (e.object.kind === 'self') return name === 'pos' ? '_me.global_position' : name === 'forward' ? 'R.forward(_me)' : 'String(_me.name)';
        return name === 'pos' ? `R.pos(${open(o)}, ${this.id(e)})` : name === 'forward' ? `R.forward(${open(o)}, ${this.id(e)})` : `R.name_of(${open(o)}, ${this.id(e)})`;
    }
  }

  private method(e: Expr & { kind: 'method' }): string {
    const h = this.f.holder(e.object), name = findMethod(h, e.name)!.name, o = open(this.expr(e.object)), on = stripOptional(this.f.typeOf(e.object));
    if (h === 'text') return `R.contains(${o}, ${open(this.expr(e.args[0]!))})`;
    if (h === 'actor') return `R.has_tag(${o}, ${open(this.expr(e.args[0]!))}, ${this.id(e)})`;
    if (on.t === 'dictionary') return this.on(e.object, o, 'has', e.args, [this.put(e.args[0]!, on.key)]);
    const item = (on as { item: Type }).item;
    switch (name) {
      case 'has': return stripOptional(item).t === 'actor' || isContainer(item) ? `R.has(${o}, ${this.put(e.args[0]!, item)})` : this.on(e.object, o, 'has', e.args, [this.put(e.args[0]!, item)]);
      case 'find': return `R.find_item(${o}, ${this.put(e.args[0]!, item)}, ${on.t === 'array' ? 0 : 1})`;
      case 'pick_random': return `R.pick(${o}, ${this.id(e)}${this.missing(on)})`;
      default: return `${this.atom(open(this.expr(e.args[0]!)))}.join(${o})`;
    }
  }

  /** A call on a line of its own. This is where lists and dictionaries are changed. */
  private act(c: Expr & { kind: 'call' | 'method' }): Lines {
    if (c.kind === 'call') return [open(this.call(c))];
    const b = findMethod(this.f.holder(c.object), c.name)!;
    if (!b.changes) return [open(this.expr(c))];
    const on = stripOptional(this.f.typeOf(c.object)), item: Type = on.t === 'dictionary' ? on.value : (on as { item: Type }).item, out: Lines = [];
    // The inputs first, then the place: working them out may change the list.
    const args = c.args.map((a, i) => {
      const t = on.t === 'dictionary' ? on.key : b.name === 'remove_at' || (b.name === 'insert' && i === 1) ? INT : item, code = b.name === 'add' || b.name === 'insert' ? this.keep(a, t) : this.put(a, t);
      if (!this.f.acts(a) && (!this.f.acts(c.object) || plainNumber(a) !== null)) return code;
      const n = this.temp('value'); out.push(`var ${n}: ${this.gd(t)} = ${code}`); return n;
    });
    const first = on.t === 'array' ? 0 : 1;
    return [...out, ...this.at(c.object, (p) => {
      switch (b.name) {
        case 'add': return [`${p}.append(${args[0]})`];
        case 'insert': return [`R.insert(${p}, ${args.join(', ')}, ${first}, ${this.id(c)})`];
        case 'remove': return [on.t === 'dictionary' ? `${p}.erase(${args[0]})` : stripOptional(item).t === 'actor' ? `R.remove(${p}, ${args[0]})` : `${p}.erase(${args[0]})`];
        case 'remove_at': return [`R.remove_at(${p}, ${args[0]}, ${first}, ${this.id(c)})`];
        default: return [`${p}.${b.name}()`];
      }
    })];
  }

  private call(e: Expr & { kind: 'call' }): string {
    const own = this.f.symbol(e) && this.f.fn(e.name);
    if (own) {
      const types = this.f.a.fns.get(e.name)!.params;
      return `${free(e.name)}(${e.args.map((a, i) => (this.f.sharesInput(a, own) ? this.keep(a, types[i]!, true) : this.put(a, types[i]!, true))).join(', ')})`;
    }
    const b = findFunction(e.name)!, t = this.f.typeOf(e), x = e.args.map((a) => this.put(a, this.f.typeOf(a))), f = e.args.map((a) => this.put(a, FLOAT));
    const s = t.t === 'int' ? 'i' : 'f', g = t.t === 'int' ? x : f, scalar = t.t === 'float' || t.t === 'int';
    /** A place is an actor or a point. */
    const place = (i: number): string => { const a = e.args[i]!; return stripOptional(this.f.typeOf(a)).t === 'actor' ? (a.kind === 'self' ? '_me.global_position' : `R.pos(${open(this.expr(a))}, ${this.id(e)})`) : x[i]!; };
    const vec = (name: string, ...inputs: string[]): string => this.on(e.args[0]!, x[0]!, name, e.args.slice(1), inputs);
    const step = (a: Expr, code: string): string => { const n = plainNumber(a); return n !== null && n >= 0 ? code : `maxf(0.0, ${code})`; };
    switch (b.name) {
      case 'abs': case 'min': case 'max': case 'clamp': return `${b.name}${s}(${g.join(', ')})`;
      case 'sign': return `int(signf(${f[0]}))`;
      case 'floor': case 'ceil': case 'round': return `${b.name}i(${f[0]})`;
      case 'root': return `sqrt(${step(e.args[0]!, f[0]!)})`;
      case 'pow': return `pow(${f.join(', ')})`;
      case 'sin': case 'cos': return `${b.name}(deg_to_rad(${f[0]}))`;
      case 'angle': return `rad_to_deg(atan2(${f.join(', ')}))`;
      case 'lerp': return scalar ? `lerpf(${f.join(', ')})` : vec('lerp', x[1]!, f[2]!);
      case 'vec2': return `Vector2(${f.join(', ')})`;
      case 'vec3': return `Vector3(${f.join(', ')})`;
      case 'dist': return vec('distance_to', x[1]!);
      case 'dot': case 'cross': return vec(b.name, x[1]!);
      case 'angle_between': return `R.angle_between(${x.join(', ')})`;
      case 'same_way': return `(R.angle_between(${x.join(', ')}) <= R.SAME_WAY)`;
      case 'opposite_way': return `(R.angle_between(${x.join(', ')}) >= 180.0 - R.SAME_WAY)`;
      case 'move_to': return scalar ? `move_toward(${f[0]}, ${f[1]}, ${step(e.args[2]!, f[2]!)})` : vec('move_toward', x[1]!, step(e.args[2]!, f[2]!));
      case 'smooth_to': { const w = `R.ease_amount(${f[2]}, ${f[3] ?? 'R.frame_time(self)'})`; return scalar ? `lerpf(${f[0]}, ${f[1]}, ${w})` : vec('lerp', x[1]!, w); }
      case 'flat': case 'from_ground': case 'to_ground': return `R.${b.name}(${x[0]})`;
      case 'meters': return this.as(e.args[0]!, FLOAT);
      case 'rand': return `randf_range(${f.join(', ')})`;
      case 'rand_int': return `R.rand_int(${x.join(', ')})`;
      case 'chance': return `R.chance(${f[0]})`;
      case 'log': return `R.write(${open(this.shown(e.args[0]!))})`;
      case 'time': return 'R.time()';
      case 'held': return `Input.is_action_pressed(${x[0]})`;
      case 'axis': return `R.axis(${x.join(', ')})`;
      case 'direction_from_keys': return `R.direction_from_keys(${x.join(', ')})`;
      case 'move': return `R.move(_me, ${x[0]})`;
      case 'look_at': return `R.look_at(_me, ${place(0)})`;
      case 'go_to': this.walks = true; return `R.go_to(_me, _walk, ${place(0)}, ${f[1]}, ${f[2] ?? 'R.frame_time(self)'})`;
      case 'go_toward': case 'go_away_from': return `R.${b.name}(_me, ${place(0)}, ${f[1]}, R.frame_time(self))`;
      case 'walk_with_keys': return `R.walk_with_keys(_me, ${x.slice(0, 4).join(', ')}, ${f[4]}, R.frame_time(self))`;
      case 'distance_to': return `R.distance_to(_me, ${place(0)})`;
      case 'is_near': return `(R.distance_to(_me, ${place(0)}) <= ${f[1]})`;
      case 'is_facing': return `R.is_facing(_me, ${place(0)})`;
      case 'nav_path': return `R.nav_path(_me, ${x.join(', ')})`;
      case 'grid_path': return `R.grid_path(${x.slice(0, 3).join(', ')}, ${x[3]})`;
      case 'find': return `R.find(self, ${x[0]})`;
      case 'find_all': return `R.find_all(self, ${x[0]})`;
      case 'destroy': return `R.destroy(${x[0]})`;
      case 'set_text': return `R.set_text(${x[0]}, ${open(this.shown(e.args[1]!))})`;
      case 'set_visible': return `R.set_visible(${x[0]}, ${x[1]})`;
      case 'restart_level': return 'R.restart_level(self)';
      default: throw new Error(`No Godot version of ${b.name}`);
    }
  }
}
