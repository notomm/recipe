// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// One script becomes one UActorComponent: a header for Unreal's header tool and a source file. Numbers, logic, loops, TArray,
// TMap and FVector are written in place; what is awkward or could crash goes through RecipePrelude.h.
import {
  analyze, eventName, findFunction, findMember, findMethod, hasErrors, isList, makeDiagnostic, plainNumber, RECIPE_VERSION, sealGenerated, typeText, walk,
  type Analysis, type BinaryOp, type Decl, type Diagnostic, type Expr, type Holder, type IrDocument, type Node, type Scripts, type Stmt, type SymbolInfo, type Type,
} from '@kitchen-suite/recipe-core';
import { Names, pascal } from './names.ts';

/** Must match RECIPE_PRELUDE_VERSION in RecipePrelude.h. */
export const PRELUDE_VERSION = 2;

export interface UnrealOptions {
  /** The C++ module the files go into, for its MYGAME_API macro. */
  module: string;
  /** The .recp file name, for the first line. */
  file: string;
  /** The other scripts of the project, for `on Coin.scored(points)`. */
  scripts?: Scripts;
}
export interface UnrealFiles {
  className: string;
  /** Without extension: MoverRecipe.h and MoverRecipe.cpp. */
  baseName: string;
  header: string;
  source: string;
}

export function generateUnreal(doc: IrDocument, options: UnrealOptions): { files: UnrealFiles | null; diagnostics: Diagnostic[] } {
  const analysis = analyze(doc.script, undefined, options.scripts);
  if (hasErrors(analysis.diagnostics)) return { files: null, diagnostics: analysis.diagnostics };
  const g = new Generator(doc, analysis, options);
  const files = g.run();
  return { files: hasErrors(g.diagnostics) ? null : files, diagnostics: g.diagnostics };
}

const FLOAT: Type = { t: 'float' }, INT: Type = { t: 'int' }, ACTOR: Type = { t: 'actor' };
type Fn = Decl & { kind: 'fn' };
type On = Decl & { kind: 'on' };
type Lines = string[];
const key = (s: { node: string; index?: number }): string => `${s.node}:${s.index ?? ''}`;
const strip = (t: Type): Type => (t.t === 'optional' ? t.of : t);
const literal = (s: string): string => {
  let out = '', last = '';
  for (const c of s) {
    const n = c.codePointAt(0)!;
    // Two question marks in a row start a trigraph in old compilers.
    if (c === '"' || c === '\\' || (c === '?' && last === '?')) out += `\\${c}`;
    else if (c === '\n') out += '\\n';
    else if (c === '\t') out += '\\t';
    else if (n < 0x20 || (n >= 0x7f && n < 0xa0)) out += `\\${n.toString(8).padStart(3, '0')}`;
    else if (n < 0x7f) out += c;
    else out += n > 0xffff ? `\\U${n.toString(16).padStart(8, '0')}` : `\\u${n.toString(16).padStart(4, '0')}`;
    last = c;
  }
  return `TEXT("${out}")`;
};

class Generator {
  readonly diagnostics: Diagnostic[] = [];
  private readonly doc: IrDocument;
  private readonly a: Analysis;
  private readonly o: UnrealOptions;
  private readonly cls: string;
  private readonly members = new Names();
  /** The C++ name of everything a script declares, by declaring node. */
  private readonly named = new Map<string, string>();
  private readonly enums = new Map<string, { name: string; items: Map<string, string> }>();
  private readonly events = new Map<string, string>();
  private readonly decls: Decl[];
  /** Constants that need code to build are functions: Weights(). */
  private readonly built = new Set<string>();
  private readonly quiet = new Map<string, boolean>();
  private locals = this.members;
  private fn: Fn | null = null;
  private used = { walk: false };
  /** Headers of the scripts this one listens to. */
  private readonly others = new Set<string>();
  /** Values that were worked out beforehand, by node. */
  private readonly held = new Map<string, string>();
  private readonly loud = new Map<string, boolean>();

  constructor(doc: IrDocument, a: Analysis, o: UnrealOptions) {
    this.doc = doc; this.a = a; this.o = o;
    this.decls = doc.script.body;
    this.cls = `U${pascal(doc.script.name)}Recipe`;
  }

  // ------------------------------------------------------------ names and types

  private typeOf(n: Node): Type { return this.a.types.get(n.id) ?? { t: 'unknown' }; }
  /** The type a name was declared with, before any check for none. */
  private symbol(n: Node): SymbolInfo { return this.a.uses.get(n.id)!; }

  /** How a value of this type is held. `member`: in the class, where Unreal has to see actors. */
  private cpp(t: Type, member = false): string {
    switch (t.t) {
      case 'float': return 'double';
      case 'int': return 'int32';
      case 'bool': return 'bool';
      case 'text': return 'FString';
      case 'vec2': return 'FVector2D';
      case 'vec3': return 'FVector';
      case 'actor': return member ? 'TObjectPtr<AActor>' : 'AActor*';
      case 'enum': return this.enums.get(t.name)!.name;
      case 'list': case 'array': return `TArray<${this.cpp(t.item, true)}>`;
      case 'dictionary': return `TMap<${this.cpp(t.key, true)}, ${this.cpp(t.value, true)}>`;
      case 'optional': return strip(t).t === 'actor' ? this.cpp(ACTOR, member) : `TOptional<${this.cpp(t.of, true)}>`;
      default: return 'void';
    }
  }
  /** Can the header tool show it in the editor and to Blueprint? */
  private reflected(t: Type): boolean {
    const simple = (x: Type): boolean => ['float', 'int', 'bool', 'text', 'vec2', 'vec3', 'actor', 'enum'].includes(x.t);
    if (t.t === 'optional') return t.of.t === 'actor';
    return simple(t) || (isList(t) && simple(t.item)) || (t.t === 'dictionary' && simple(t.key) && simple(t.value));
  }
  private hasActor(t: Type): boolean { return t.t === 'actor' || (t.t === 'optional' && this.hasActor(t.of)) || (isList(t) && this.hasActor(t.item)) || (t.t === 'dictionary' && (this.hasActor(t.key) || this.hasActor(t.value))); }
  private declared(name: string, t: Type): string { return t.t === 'bool' ? `b${pascal(name)}` : pascal(name); }
  private local(n: Node, name: string, t: Type, index?: number): string { const c = this.locals.take(this.declared(name, t)); this.named.set(key({ node: n.id, ...(index === undefined ? {} : { index }) }), c); return c; }
  private temp(name: string): string { return this.locals.take(name); }

  /** A function that changes nothing of the script can take its inputs by reference: nobody can change them under its feet. */
  private isQuiet(f: Fn): boolean {
    let q = this.quiet.get(f.name);
    if (q !== undefined) return q;
    q = true;
    this.quiet.set(f.name, false);
    const globals = new Set(this.decls.flatMap((d) => (d.kind === 'on' ? [] : [d.name])));
    const root = (e: Expr): string | null => (e.kind === 'ref' ? e.name : e.kind === 'index' || e.kind === 'member' ? root(e.object) : null);
    walk(f, (n) => {
      if (n.kind === 'assign') { const r = root(n.target); if (!r || globals.has(r)) q = false; }
      else if (n.kind === 'emit') q = false;
      else if (n.kind === 'call' && this.a.fns.has(n.name)) { const other = this.decls.find((d): d is Fn => d.kind === 'fn' && d.name === n.name); if (!other || !this.isQuiet(other)) q = false; }
      else if (n.kind === 'method' && findMethod(this.holder(n.object), n.name)?.changes) { const r = root(n.object); if (!r || globals.has(r)) q = false; }
    });
    this.quiet.set(f.name, q);
    return q;
  }
  /** Does working out this value do something others can notice? Then its turn matters. */
  private acts(e: Expr): boolean {
    let hit = false;
    walk(e, (n) => {
      if (n.kind !== 'call' || hit) return;
      if (!this.a.fns.has(n.name)) { hit = ACTS.has(findFunction(n.name)?.name ?? ''); return; }
      const f = this.decls.find((d): d is Fn => d.kind === 'fn' && d.name === n.name)!;
      let l = this.loud.get(f.name);
      if (l === undefined) {
        this.loud.set(f.name, false);
        l = !this.isQuiet(f) || f.body.some((s) => { let any = false; walk(s, (m) => { if (m.kind === 'call' && this.acts(m)) any = true; }); return any; });
        this.loud.set(f.name, l);
      }
      hit = l;
    });
    return hit;
  }
  /** C++ may work out inputs in any order, Recipe goes from left to right. When that shows, the inputs get names first. */
  private inOrder<R>(parts: Expr[], build: (first: Lines) => R, always = false): R {
    const flat = (e: Expr): Expr[] => (e.kind === 'list' ? e.items.flatMap(flat) : e.kind === 'dictionary' ? e.items.flatMap((p) => [...flat(p.key), ...flat(p.value)]) : ['int', 'float', 'text', 'bool', 'none', 'self'].includes(e.kind) || plainNumber(e) !== null || this.held.has(e.id) ? [] : [e]);
    const all = parts.flatMap(flat);
    if (!always && (all.length < 2 || !all.some((e) => this.acts(e)))) return build([]);
    const first = all.map((e) => { const type = this.cpp(this.typeOf(e)), code = `${type === 'AActor*' ? 'AActor* const' : `const ${type}`} ${this.temp('Input')}`; const value = open(this.expr(e)); this.held.set(e.id, code.slice(code.lastIndexOf(' ') + 1)); return `${code} = ${value};`; });
    const out = build(first);
    for (const e of all) this.held.delete(e.id);
    return out;
  }
  private holder(e: Expr): Holder { const t = strip(this.typeOf(e)); return isList(t) ? 'list' : (t.t as Holder); }

  // ------------------------------------------------------------ the two files

  run(): UnrealFiles {
    const script = this.doc.script, base = `${pascal(script.name)}Recipe`, api = `${this.o.module.toUpperCase()}_API`;
    for (const d of this.decls) if (d.kind === 'enum') {
      const items = new Names(), name = `E${base}_${pascal(d.name)}`;
      this.enums.set(d.name, { name, items: new Map(d.items.map((i) => [i, items.take(pascal(i))])) });
    }
    for (const d of this.decls) {
      if (d.kind === 'enum' || d.kind === 'on') continue;
      const t = this.a.types.get(d.id) ?? { t: 'unknown' };
      const name = this.members.take(d.kind === 'fn' || d.kind === 'event' ? pascal(d.name) : this.declared(d.name, t));
      if (d.kind === 'event') this.events.set(d.name, name); else this.named.set(key({ node: d.id }), name);
      if (d.kind === 'const' && !['float', 'int', 'bool', 'enum'].includes(t.t)) this.built.add(d.id);
    }

    const pub: Lines = [], priv: Lines = [], delegates: Lines = [], src: Lines = [], enums: Lines = [], start: Lines = [];
    const mark = (n: Node): string => `// @recipe-node: ${n.id}`;
    // Always written out: without it Unreal shows the nearest comment, and that is often the one of the line before.
    const tip = (d: Decl): string => {
      const said = [...(d.lead ?? []).filter(Boolean).slice(-1), ...(d.trail ? [d.trail] : [])].map((l) => l.replace(/^#\s*/, '').trim()).join(' ');
      return `ToolTip = "${(said || `${'name' in d ? d.name : ''} in ${this.o.file}`).replaceAll('\\', '/').replaceAll('"', "'")}"`;
    };
    const note = (d: Decl): string[] => (d.lead ?? []).filter(Boolean).map((l) => `\t/** ${l.replace(/^#\s*/, '').replaceAll('*/', '* /')} */`).slice(-1);

    for (const d of this.decls) {
      this.locals = new Names(this.members);
      const t = this.a.types.get(d.id) ?? { t: 'unknown' };
      switch (d.kind) {
        case 'enum': {
          const e = this.enums.get(d.name)!;
          enums.push(`UENUM(BlueprintType, meta = (${tip(d)}))`, `enum class ${e.name} : uint8 ${mark(d)}`, '{', ...[...e.items].map(([, c]) => `\t${c},`), '};',
            `inline FString RecipeShow(${e.name} Value)`, '{', '\tswitch (Value)', '\t{', ...[...e.items].map(([i, c]) => `\tcase ${e.name}::${c}: return ${literal(i)};`), '\tdefault: return FString();', '\t}', '}', '');
          break;
        }
        case 'const': {
          const name = this.named.get(key({ node: d.id }))!;
          if (this.built.has(d.id)) {
            priv.push(`\tstatic const ${this.cpp(t)}& ${name}(); ${mark(d)}`, '');
            src.push(mark(d), `const ${this.cpp(t)}& ${this.cls}::${name}()`, '{', `\tstatic const ${this.cpp(t)} Value = ${this.as(d.value, t)};`, '\treturn Value;', '}', '');
          } else priv.push(`\tstatic constexpr ${this.cpp(t)} ${name} = ${this.put(d.value, t)}; ${mark(d)}`, '');
          break;
        }
        case 'prop': {
          const limits = d.min && d.max ? `, ClampMin = "${plainNumber(d.min)}", ClampMax = "${plainNumber(d.max)}", UIMin = "${plainNumber(d.min)}", UIMax = "${plainNumber(d.max)}"` : '';
          this.check(d, t);
          pub.push(...note(d));
          if (this.reflected(t)) pub.push(`\tUPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Recipe", meta = (${tip(d)}${limits}))`);
          pub.push(`\t${this.cpp(t, true)} ${this.named.get(key({ node: d.id }))!} = ${d.value ? this.put(d.value, t) : this.empty(t)}; ${mark(d)}`, '');
          break;
        }
        case 'var': {
          const name = this.named.get(key({ node: d.id }))!;
          this.check(d, t);
          if (this.reflected(t)) priv.push('\tUPROPERTY(Transient)');
          priv.push(`\t${this.cpp(t, true)} ${name} = ${this.empty(t)}; ${mark(d)}`, '');
          // Not in the constructor: a variable that starts from a property has to see the value set in the editor.
          if (d.value) start.push(`\t${name} = ${this.put(d.value, t)}; ${mark(d)}`);
          break;
        }
        case 'event': {
          const name = this.events.get(d.name)!, n = d.params.length;
          for (const p of d.params) { const pt = this.typeOf(p); if (!this.reflected(pt) || pt.t === 'dictionary') this.diagnostics.push(makeDiagnostic('R7002', { type: typeText(pt) }, { node: p.id })); }
          if (n > 9) this.diagnostics.push(makeDiagnostic('R7003', { name: d.name, found: n }, { node: d.id }));
          const words = ['', '_OneParam', '_TwoParams', '_ThreeParams', '_FourParams', '_FiveParams', '_SixParams', '_SevenParams', '_EightParams', '_NineParams'];
          const ps = new Names();
          delegates.push(`DECLARE_DYNAMIC_MULTICAST_DELEGATE${words[n] ?? ''}(F${base}_${name}${d.params.map((p) => { const pt = this.typeOf(p); return `, ${isList(pt) ? `const TArray<${pt.item.t === 'actor' ? 'AActor*' : this.cpp(pt.item)}>&` : this.cpp(pt)}, ${ps.take(this.declared(p.name, pt))}`; }).join('')}); ${mark(d)}`);
          pub.push(...note(d), `\tUPROPERTY(BlueprintAssignable, Category = "Recipe", meta = (${tip(d)}))`, `\tF${base}_${name} ${name}; ${mark(d)}`,
            `\t/** The same event from every ${script.name}, with the sender first. This is what other scripts hear. */`, `\tstatic TMulticastDelegate<void(${['AActor*', ...d.params.map((p) => this.sent(this.typeOf(p)))].join(', ')})> ${name}Anywhere;`, '');
          this.members.take(`${name}Anywhere`);
          src.push(`TMulticastDelegate<void(${['AActor*', ...d.params.map((p) => this.sent(this.typeOf(p)))].join(', ')})> ${this.cls}::${name}Anywhere;`, '');
          break;
        }
        case 'fn': {
          this.fn = d;
          const info = this.a.fns.get(d.name)!, name = this.named.get(key({ node: d.id }))!, quiet = this.isQuiet(d);
          const params = d.params.map((p, i) => { const pt = info.params[i]!; return `${this.input(pt, quiet)}${this.local(p, p.name, pt)}`; }).join(', ');
          const ret = this.cpp(info.returns), blueprint = [...info.params, info.returns].every((x) => x.t === 'nothing' || (this.reflected(x) && !((isList(x) || x.t === 'dictionary') && this.hasActor(x))));
          pub.push(...note(d));
          if (blueprint) pub.push(`\tUFUNCTION(BlueprintCallable, Category = "Recipe", meta = (${tip(d)}))`);
          pub.push(`\t${ret} ${name}(${params}); ${mark(d)}`, '');
          src.push(mark(d), `${ret} ${this.cls}::${name}(${params})`, '{', ...this.body(d, 1), ...(info.returns.t !== 'nothing' && !this.returns(d.body) ? [`\treturn ${this.empty(info.returns)};`] : []), '}', '');
          this.fn = null;
          break;
        }
        case 'on':
      }
    }

    // Handlers
    const on = (e: string): On[] => this.decls.filter((d): d is On => d.kind === 'on' && d.of === undefined && eventName(d.event) === e);
    const handler = (d: On, name: string, args: string[], decl: Lines): void => {
      this.locals = new Names(this.members);
      const ps = d.args.map((a, i) => `${args[i]} ${this.local(d, a, i === 0 && args[i]!.includes('double') ? FLOAT : ACTOR, i)}`);
      const all = args.map((a, i) => ps[i] ?? a).join(', ');
      decl.push(`\tvoid ${name}(${all}); ${mark(d)}`, '');
      src.push(mark(d), `void ${this.cls}::${name}(${all})`, '{', ...this.body(d, 1), '}', '');
    };
    const ticks: Lines = [], ends: Lines = [], binds: Lines = [];
    for (const d of on('start')) { handler(d, 'RecipeStart', [], priv); start.push('\tRecipeStart();'); }
    for (const e of ['press', 'release'] as const) for (const d of on(e)) {
      const name = this.members.take(`Recipe${pascal(e)}${pascal(d.filter!.replace(/[^A-Za-z0-9_]/g, '_'))}`);
      handler(d, name, [], priv);
      ticks.push(`\tif (Recipe::Input${e === 'press' ? 'Pressed' : 'Released'}(this, ${literal(d.filter!)})) { ${name}(); }`);
    }
    for (const d of on('tick')) { handler(d, 'RecipeTick', ['double'], priv); ticks.push('\tRecipeTick(DeltaTime);'); }
    for (const d of on('end')) { handler(d, 'RecipeEnd', [], priv); ends.push('\tRecipeEnd();'); }
    for (const [e, name, delegate] of [['overlap', 'RecipeOverlap', 'OnActorBeginOverlap'], ['overlap_end', 'RecipeOverlapEnd', 'OnActorEndOverlap']] as const) for (const d of on(e)) {
      const inner = this.members.take(`${name}Body`);
      handler(d, inner, ['AActor*'], priv);
      priv.push('\tUFUNCTION()', `\tvoid ${name}(AActor* OverlappedActor, AActor* OtherActor);`, '');
      src.push(`void ${this.cls}::${name}(AActor* /*OverlappedActor*/, AActor* OtherActor)`, '{', `\tif (IsValid(OtherActor)) { ${inner}(OtherActor); }`, '}', '');
      binds.push('\tif (AActor* Me = GetOwner())', '\t{', `\t\tMe->${delegate}.AddDynamic(this, &${this.cls}::${name});`, '\t}');
    }

    // Events of other scripts
    const heard: Lines = [], unhear: Lines = [];
    for (const d of this.decls) if (d.kind === 'on' && d.of !== undefined) {
      const other = `U${pascal(d.of)}Recipe`, event = pascal(d.event), name = this.members.take(`On${pascal(d.of)}${event}`);
      const types = d.of === script.name ? (this.decls.find((x) => x.kind === 'event' && x.name === d.event) as Decl & { kind: 'event' }).params.map((p) => this.typeOf(p)) : this.o.scripts!.get(d.of)!.events.get(d.event)!.map((p) => p.type);
      this.locals = new Names(this.members);
      const sender = d.args.length > types.length ? this.local(d, d.args[types.length]!, ACTOR, types.length) : this.temp('Sender');
      const all = [`AActor* ${sender}`, ...types.map((t, i) => `${this.sent(t)} ${d.args[i] === undefined ? this.temp('Unused') : this.local(d, d.args[i]!, t, i)}`)].join(', ');
      priv.push(`\tvoid ${name}(${all}); ${mark(d)}`, '');
      src.push(mark(d), `void ${this.cls}::${name}(${all})`, '{', '\t// Not from another level, and not after one of the two is gone.', `\tif (!IsValid(${sender}) || !IsValid(GetOwner()) || ${sender}->GetWorld() != GetWorld()) { return; }`, ...this.body(d, 1), '}', '');
      heard.push(`\t${other}::${event}Anywhere.AddUObject(this, &${this.cls}::${name});`);
      if (!unhear.some((l) => l.includes(`${other}::${event}Anywhere.`))) unhear.push(`\t${other}::${event}Anywhere.RemoveAll(this);`);
      if (d.of !== script.name) this.others.add(`${pascal(d.of)}Recipe`);
    }

    const engine: Lines = [];
    engine.push(`${this.cls}::${this.cls}()`, '{', `\tPrimaryComponentTick.bCanEverTick = ${ticks.length > 0};`, '}', '');
    const begins = start.length > 0 || binds.length > 0 || heard.length > 0;
    if (begins) engine.push(`void ${this.cls}::BeginPlay()`, '{', '\tSuper::BeginPlay();', ...binds, ...heard, ...start, '}', '');
    if (unhear.length) ends.push(...unhear);
    if (ends.length) engine.push(`void ${this.cls}::EndPlay(const EEndPlayReason::Type EndPlayReason)`, '{', ...ends, '\tSuper::EndPlay(EndPlayReason);', '}', '');
    if (ticks.length) engine.push(`void ${this.cls}::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)`, '{', '\tSuper::TickComponent(DeltaTime, TickType, ThisTickFunction);', ...ticks, '}', '');
    if (this.used.walk) priv.push('\t/** The way go_to is following. */', '\tFRecipeWalk RecipeWalk;', '');

    const trim = (l: Lines): Lines => { while (l.at(-1) === '') l.pop(); return l; };
    const about = (script.lead ?? []).filter(Boolean).map((l) => l.replace(/^#\s*/, '').replaceAll('*/', '* /'));
    const header = [
      '#pragma once', '', '#include "CoreMinimal.h"', '#include "Components/ActorComponent.h"', '#include "RecipePrelude.h"', `#include "${base}.generated.h"`, '',
      `static_assert(RECIPE_PRELUDE_VERSION == ${PRELUDE_VERSION}, "RecipePrelude.h is from another version of Recipe. Build the scripts again.");`, '',
      ...enums, ...delegates, ...(delegates.length ? [''] : []),
      ...(about.length ? ['/**', ...about.map((l) => ` * ${l}`), ' */'] : []),
      `UCLASS(Blueprintable, BlueprintType, ClassGroup = (Recipe), meta = (BlueprintSpawnableComponent, DisplayName = "${script.name}"))`,
      `class ${api} ${this.cls} : public UActorComponent`, '{', '\tGENERATED_BODY()', '', 'public:', `\t${this.cls}();`, '',
      ...pub,
      ...(ticks.length ? ['\tvirtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;', ''] : []),
      ...(begins || ends.length ? ['protected:', ...(begins ? ['\tvirtual void BeginPlay() override;'] : []), ...(ends.length ? ['\tvirtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;'] : []), ''] : []),
      ...(trim(priv).length ? ['private:', ...priv] : []),
      '};', '',
    ].join('\n').replace(/\n\n\};/, '\n};');
    const source = [`#include "${base}.h"`, ...[...this.others].sort().map((o) => `#include "${o}.h"`), '', ...engine, ...trim(src), ''].join('\n');
    const seal = (body: string): string => sealGenerated(body, { file: this.o.file, recipeVersion: RECIPE_VERSION, comment: '//' });
    return { className: this.cls, baseName: base, header: seal(header), source: seal(source) };
  }

  private check(d: Decl, t: Type): void { if (!this.reflected(t) && this.hasActor(t)) this.diagnostics.push(makeDiagnostic('R7001', { type: typeText(t) }, { node: d.id })); }
  private input(t: Type, quiet: boolean): string {
    const big = isList(t) || t.t === 'dictionary' || t.t === 'text' || t.t === 'vec3' || t.t === 'vec2' || (t.t === 'optional' && t.of.t !== 'actor');
    return big && quiet ? `const ${this.cpp(t)}& ` : t.t === 'actor' || (t.t === 'optional' && t.of.t === 'actor') ? 'AActor* ' : `${this.cpp(t)} `;
  }
  /** How a value travels between scripts. */
  private sent(t: Type): string { return isList(t) || t.t === 'dictionary' || t.t === 'text' || t.t === 'vec2' || t.t === 'vec3' ? `const ${this.cpp(t)}&` : this.cpp(t); }
  private empty(t: Type): string {
    switch (t.t) {
      case 'float': return '0.0';
      case 'int': return '0';
      case 'bool': return 'false';
      case 'text': return 'FString()';
      case 'vec2': return 'FVector2D::ZeroVector';
      case 'vec3': return 'FVector::ZeroVector';
      case 'actor': return 'nullptr';
      case 'enum': { const e = this.enums.get(t.name)!; return `${e.name}::${[...e.items.values()][0]}`; }
      case 'optional': return t.of.t === 'actor' ? 'nullptr' : `${this.cpp(t)}()`;
      default: return `${this.cpp(t)}()`;
    }
  }
  /** Do these lines always return? Then C++ needs no return after them. */
  private returns(body: Stmt[]): boolean {
    const s = body.at(-1);
    return s?.kind === 'return' || (s?.kind === 'if' && !!s.otherwise && s.branches.every((b) => this.returns(b.body)) && this.returns(s.otherwise.body)) || (s?.kind === 'match' && !!s.otherwise && s.cases.every((c) => this.returns(c.body)) && this.returns(s.otherwise.body));
  }

  // ------------------------------------------------------------ statements

  private body(d: Fn | On, level: number): Lines {
    const out: Lines = [];
    // Variables made without `var` belong to the whole function.
    walk(d, (n) => { if (n.kind === 'var' && n.bare) { const t = this.typeOf(n); out.push(`${'\t'.repeat(level)}${MAYBE}${this.cpp(t)} ${this.local(n, n.name, t)} = ${this.empty(t)};`); } });
    out.push(...this.block(d.body, level));
    // Compilers warn about variables nobody looks at. Only now it is known which ones those are.
    const all = out.join('\n').replaceAll(MAYBE, '');
    return out.map((l) => l.replace(MAYBE, () => { const name = / (\w+) = /.exec(l)![1]!; return all.split(new RegExp(`\\b${name}\\b(?!(?:\\.[XYZ])? [+-]?= )`)).length > 1 ? '' : '[[maybe_unused]] '; }));
  }
  private block(body: Stmt[], level: number): Lines {
    return body.flatMap((s) => {
      const t = '\t'.repeat(level), lines = this.statement(s);
      const notes = (s.lead ?? []).filter(Boolean).map((l) => `// ${l.replace(/^#\s*/, '')}`.replace(/\\+$/, ''));
      if (lines.length) lines[0] = `${lines[0]} // @recipe-node: ${s.id}`;
      return [...notes, ...lines].map((l) => (l ? t + l : l));
    });
  }
  private scoped(first: Lines, then: Lines): Lines { return first.length ? ['{', ...[...first, ...then].map((l) => `\t${l}`), '}'] : then; }
  private nested(body: Stmt[]): Lines { return ['{', ...this.block(body, 1), '}']; }

  private statement(s: Stmt): Lines {
    switch (s.kind) {
      case 'var': {
        const t = this.typeOf(s);
        if (s.bare) return [`${this.named.get(key({ node: s.id }))} = ${this.put(s.value!, t)};`];
        const value = s.value ? this.put(s.value, t) : this.empty(t);
        return [`${MAYBE}${this.cpp(t)} ${this.local(s, s.name, t)} = ${value};`];
      }
      case 'assign': return this.assign(s);
      case 'do': return this.run1(s.call);
      case 'stop': return ['break;'];
      case 'skip': return ['continue;'];
      case 'return': {
        if (!s.value) return ['return;'];
        return [`return ${this.put(s.value, this.a.fns.get(this.fn!.name)!.returns)};`];
      }
      case 'emit': {
        const params = (this.decls.find((d) => d.kind === 'event' && d.name === s.event) as Decl & { kind: 'event' }).params;
        return this.inOrder(s.args, (first) => {
          const args = s.args.map((a, i) => { const t = this.typeOf(params[i]!), v = this.put(a, t); return isList(t) && t.item.t === 'actor' ? `Recipe::Plain(${v})` : v; });
          return this.scoped(first, [`${this.events.get(s.event)}.Broadcast(${args.join(', ')});`, `${this.events.get(s.event)}Anywhere.Broadcast(${['GetOwner()', ...s.args.map((a, i) => this.put(a, this.typeOf(params[i]!)))].join(', ')});`]);
        }, s.args.some((a) => !['int', 'float', 'text', 'bool', 'none', 'self', 'ref'].includes(a.kind)));
      }
      case 'if': {
        const out: Lines = [];
        s.branches.forEach((b, i) => out.push(`${i ? 'else if' : 'if'} (${this.cond(b.cond)})`, ...this.nested(b.body)));
        if (s.otherwise) out.push('else', ...this.nested(s.otherwise.body));
        return out;
      }
      case 'match': {
        // Not a switch: `break` inside one would leave the switch and not the loop around it.
        const t = this.typeOf(s.subject), name = this.temp('Subject');
        const out: Lines = [];
        s.cases.forEach((c, i) => out.push(`${i ? 'else if' : 'if'} (${c.values.length === 1 ? open(this.same(name, t, this.as(c.values[0]!, t), t)) : c.values.map((v) => this.same(name, t, this.as(v, t), t)).join(' || ')})`, ...this.nested(c.body)));
        if (s.otherwise) out.push(...(s.cases.length ? ['else'] : []), ...this.nested(s.otherwise.body));
        return ['{', `\tconst ${this.cpp(t)} ${name} = ${this.expr(s.subject)};`, ...(s.cases.length ? [] : [`\t(void)${name};`]), ...out.map((l) => `\t${l}`), '}'];
      }
      case 'while': {
        const guard = this.temp('Rounds');
        return [`for (int32 ${guard} = 0; ${this.cond(s.cond)}; ++${guard})`, '{', `\tif (Recipe::TooLong(${guard}, ${this.id(s)})) { break; }`, ...this.block(s.body, 1), '}'];
      }
      case 'repeat': { const i = this.temp('Round'), n = this.temp('Rounds'); return [`for (int32 ${i} = 0, ${n} = ${this.expr(s.count)}; ${i} < ${n}; ++${i})`, ...this.nested(s.body)]; }
      case 'range': return this.range(s);
      case 'each': return this.each(s);
    }
  }

  private range(s: Stmt & { kind: 'range' }): Lines {
    const t = this.ints(s) ? INT : FLOAT, step = s.step ? plainNumber(s.step) : 1, from = this.as(s.from, t), to = this.as(s.to, t);
    const name = this.local(s, s.name, t), end = this.temp('Last');
    if (t.t === 'int' && step !== null && step !== 0) {
      const move = step === 1 ? `++${name}` : step === -1 ? `--${name}` : `${name} ${step > 0 ? '+=' : '-='} ${Math.abs(step)}`;
      return [`for (int32 ${name} = ${from}, ${end} = ${to}; ${name} ${step > 0 ? '<=' : '>='} ${end}; ${move})`, ...this.nested(s.body)];
    }
    // Counted, not added up, so 0 to 1 step 0.1 does not drift.
    const i = this.temp('Round'), a = this.temp('First'), by = this.temp('Step'), n = this.temp('Rounds'), type = this.cpp(t);
    const uses = this.isUsed(s.body, s.id);
    return ['{', `\tconst ${type} ${a} = ${from}, ${end} = ${to}, ${by} = ${s.step ? this.as(s.step, t) : t.t === 'int' ? '1' : '1.0'};`, `\tconst int32 ${n} = Recipe::Rounds(${a}, ${end}, ${by}, ${this.id(s)});`,
      `\tfor (int32 ${i} = 0; ${i} < ${n}; ++${i})`, '\t{', ...(uses ? [`\t\t${MAYBE}const ${type} ${name} = ${a} + ${by} * ${i};`] : []), ...this.block(s.body, 2), '\t}', '}'];
  }
  private ints(s: Stmt & { kind: 'range' }): boolean { return [s.from, s.to, ...(s.step ? [s.step] : [])].every((e) => this.typeOf(e).t === 'int'); }
  private isUsed(body: Stmt[], node: string, index?: number): boolean {
    let hit = false;
    for (const b of body) walk(b, (n) => { const u = n.kind === 'ref' && this.a.uses.get(n.id); if (u && u.node === node && u.index === index) hit = true; });
    return hit;
  }

  /** The loop goes over the list as it was at the start. The copy is left out when nothing inside can change the list. */
  private each(s: Stmt & { kind: 'each' }): Lines {
    const t = this.typeOf(s.source), out: Lines = [];
    let source = this.expr(s.source);
    const root = s.source.kind === 'ref' ? s.source.name : null;
    let safe = root !== null;
    for (const b of s.body) walk(b, (n) => {
      if ((n.kind === 'call' && this.a.fns.has(n.name)) || n.kind === 'emit' || (n.kind === 'assign' && this.rootOf(n.target) === root) || (n.kind === 'method' && this.rootOf(n.object) === root && findMethod(this.holder(n.object), n.name)?.changes)) safe = false;
    });
    if (!safe) { const c = this.temp('Items'); out.push(`const ${this.cpp(t)} ${c} = ${source};`); source = c; }
    if (t.t === 'dictionary') {
      const pair = this.temp('Entry');
      const names = [t.key, t.value].map((x, i) => (this.isUsed(s.body, s.id, i) ? `\t${MAYBE}${x.t === 'actor' ? 'AActor* const' : `const ${this.cpp(x)}&`} ${this.local(s, s.names[i]!, x, i)} = ${pair}.${i ? 'Value' : 'Key'};` : null)).filter((x) => x !== null);
      out.push(`for ([[maybe_unused]] const auto& ${pair} : ${source})`, '{', ...names, ...this.block(s.body, 1), '}');
    } else {
      const item = (t as { item: Type }).item, k = s.names.length - 1, uses = this.isUsed(s.body, s.id, k), first = t.t === 'array' ? 0 : 1;
      const decl = (from: string): string => `\t${MAYBE}${item.t === 'actor' ? 'AActor* const' : `const ${this.cpp(item)}&`} ${this.local(s, s.names[k]!, item, k)} = ${from};`;
      if (k === 0) { const it = this.temp('Item'); out.push(`for ([[maybe_unused]] const auto& ${it} : ${source})`, '{', ...(uses ? [decl(it)] : []), ...this.block(s.body, 1), '}'); }
      else {
        const i = this.local(s, s.names[0]!, INT, 0);
        out.push(first ? `for (int32 ${i} = 1; ${i} <= ${source}.Num(); ++${i})` : `for (int32 ${i} = 0; ${i} < ${source}.Num(); ++${i})`, '{', ...(uses ? [decl(`${source}[${first ? `${i} - 1` : i}]`)] : []), ...this.block(s.body, 1), '}');
      }
    }
    return out.length > 1 && !safe ? ['{', ...out.map((l) => `\t${l}`), '}'] : out;
  }
  private rootOf(e: Expr): string | null { return e.kind === 'ref' ? e.name : e.kind === 'index' || e.kind === 'member' ? this.rootOf(e.object) : null; }

  private assign(s: Stmt & { kind: 'assign' }): Lines {
    const t = s.target.kind === 'ref' ? this.symbol(s.target).type : this.typeOf(s.target);
    if (s.target.kind === 'ref' && s.op === '=') return [`${this.name(s.target)} = ${this.put(s.value, t)};`];
    const inner = strip(t), vt = this.typeOf(s.value), op = s.op[0] as BinaryOp;
    const write = (lv: string, value: string, valueType: Type): Lines => {
      if (s.op === '=') return [`${lv} = ${value};`];
      const read = t.t === 'optional' && inner.t !== 'actor' ? `${lv}.GetValue()` : lv;
      if ((op === '+' || op === '-') && inner.t !== 'text') return [`${read} ${s.op} ${value};`];
      return [`${read} = ${this.binary(op, read, inner, value, valueType, s, constant(s.value))};`];
    };
    if (s.target.kind === 'ref') return write(this.name(s.target), this.expr(s.value), vt).map((l) => l.replace(/ = \((.*)\);$/, (m, c: string) => (open(`(${c})`) === c ? ` = ${c};` : m)));
    // The value first, then the place: working out the value may change the list, and a problem in it has to show either way.
    const type = s.op === '=' ? t : vt, code = '=+-'.includes(op) ? this.put(s.value, type) : this.as(s.value, type);
    const direct = (e: Expr): boolean => e.kind === 'ref' || (e.kind === 'member' && strip(this.typeOf(e.object)).t !== 'actor' && direct(e.object)) || (e.kind === 'index' && this.typeOf(e.object).t === 'dictionary' && direct(e.object));
    if (!this.acts(s.value) && (direct(s.target) || !/TEXT\("n[0-9a-z]{9}"\)/.test(code))) return this.at(s.target, (lv) => write(lv, code, type));
    const v = this.temp('NewValue');
    return ['{', `\tconst ${this.cpp(type)} ${v} = ${code};`, ...this.at(s.target, (lv) => write(lv, v, type)).map((l) => `\t${l}`), '}'];
  }

  /** Finds the place an expression stands for and hands it to `use`. Places that do not exist are reported and skipped. */
  private at(e: Expr, use: (lv: string) => Lines): Lines {
    const wrap = (head: string, inner: Lines): Lines => [head, '{', ...inner.map((l) => `\t${l}`), '}'];
    if (e.kind === 'ref') { const st = this.symbol(e).type; return use(st.t === 'optional' && st.of.t !== 'actor' ? `${this.name(e)}.GetValue()` : this.name(e)); }
    if (e.kind === 'member') {
      const on = this.typeOf(e.object);
      if (strip(on).t !== 'actor') return this.at(e.object, (lv) => use(`${lv}.${e.name.toUpperCase()}`));
      const a = this.temp('Who'), p = this.temp('Place');
      return wrap(`if (AActor* ${a} = Recipe::Alive(${this.expr(e.object)}, ${this.id(e)}))`, [`FVector ${p} = ${a}->GetActorLocation();`, ...use(p), `Recipe::Teleport(${a}, ${p});`]);
    }
    if (e.kind === 'index') {
      const on = this.typeOf(e.object);
      if (on.t === 'dictionary') return this.at(e.object, (lv) => use(`Recipe::Entry(${lv}, ${this.as(e.index, on.key)})`));
      const slot = this.temp('Slot');
      return this.at(e.object, (lv) => wrap(`if (auto* ${slot} = Recipe::Slot(${lv}, ${this.expr(e.index)}, ${on.t === 'array' ? 0 : 1}, ${this.id(e)}))`, use(`(*${slot})`)));
    }
    return use(this.expr(e));
  }

  // ------------------------------------------------------------ expressions

  private id(n: Node): string { return `TEXT("${n.id}")`; }
  private name(e: Expr & { kind: 'ref' }): string {
    const s = this.symbol(e), n = this.named.get(key(s))!;
    return this.built.has(s.node) ? `${n}()` : n;
  }
  private cond(e: Expr): string { return open(this.expr(e)); }
  /** A value on its own, where no outer brackets are needed. */
  private put(e: Expr, want: Type): string { return open(this.as(e, want)); }

  /** The value, turned into the type its place needs. */
  private as(e: Expr, want: Type): string {
    const got = this.typeOf(e), w = strip(want), held = this.held.get(e.id);
    if (held) return got.t === 'int' && w.t === 'float' ? `static_cast<double>(${held})` : got.t === 'optional' && got.of.t === 'int' && w.t === 'float' ? `Recipe::ToFloat(${held})` : held;
    if (e.kind === 'none') return want.t === 'optional' && want.of.t !== 'actor' ? `${this.cpp(want)}()` : 'nullptr';
    if (e.kind === 'binary' && e.op === 'else' && want.t !== 'optional') return this.otherwise(e, want);
    if (got.t === 'int' && w.t === 'float') { const n = plainNumber(e); return n !== null ? (n < 0 ? `-${-n}.0` : `${n}.0`) : `static_cast<double>(${this.expr(e)})`; }
    if (e.kind === 'list' && isList(w)) return `${this.cpp(w)}{${e.items.map((i) => this.put(i, w.item)).join(', ')}}`;
    if (e.kind === 'dictionary' && w.t === 'dictionary') return `${this.cpp(w)}{${e.items.map((p) => `{${this.as(p.key, w.key)}, ${this.as(p.value, w.value)}}`).join(', ')}}`;
    if (e.kind === 'text') return `FString(${literal(e.value)})`;
    if (got.t === 'optional' && want.t === 'optional' && got.of.t === 'int' && want.of.t === 'float') return `Recipe::ToFloat(${this.expr(e)})`;
    return this.expr(e);
  }

  private expr(e: Expr): string {
    const held = this.held.get(e.id);
    if (held) return held;
    const parts = e.kind === 'binary' && !['and', 'or', 'else'].includes(e.op) ? [e.left, e.right] : e.kind === 'call' ? e.args : e.kind === 'method' ? [e.object, ...e.args] : e.kind === 'index' ? [e.object, e.index] : e.kind === 'interp' ? e.parts : [];
    return this.inOrder(parts, (first) => (first.length ? `[&]() { ${first.join(' ')} return ${this.expr1(e)}; }()` : this.expr1(e)));
  }
  private expr1(e: Expr): string {
    const t = this.typeOf(e);
    switch (e.kind) {
      case 'int': return e.value.replaceAll('_', '').replace(/^0+(?=\d)/, '');
      case 'float': { const n = plainNumber(e)!, s = e.value.endsWith('%') ? String(n) : e.value.replaceAll('_', '').replace(/^0+(?=\d)/, ''); return /[.e]/.test(s) ? s : `${s}.0`; }
      case 'text': return `FString(${literal(e.value)})`;
      case 'bool': return String(e.value);
      case 'none': return 'nullptr';
      case 'self': return 'GetOwner()';
      case 'interp': return `(${e.parts.map((p) => this.shown(p)).join(' + ')})`;
      case 'ref': {
        if (e.name === 'PI' && !this.a.uses.has(e.id)) return 'UE_DOUBLE_PI';
        if (!this.a.uses.has(e.id)) return `FVector::${{ UP: 'UpVector', RIGHT: 'RightVector', FORWARD: 'ForwardVector' }[e.name]}`;
        const st = this.symbol(e).type;
        return st.t === 'optional' && st.of.t !== 'actor' && t.t !== 'optional' ? `${this.name(e)}.GetValue()` : this.name(e);
      }
      case 'list': case 'dictionary': return this.as(e, t);
      case 'call': return this.call(e);
      case 'method': return this.method(e);
      case 'member': return this.member(e);
      case 'index': {
        const on = this.typeOf(e.object);
        if (on.t === 'dictionary') return `Recipe::Look(${this.expr(e.object)}, ${this.as(e.index, on.key)})`;
        return `Recipe::At(${this.expr(e.object)}, ${this.expr(e.index)}, ${on.t === 'array' ? 0 : 1}, ${this.id(e)})`;
      }
      case 'unary': {
        const v = this.expr(e.value);
        return e.op === 'not' ? `!${this.atom(v)}` : `-${this.atom(v)}`;
      }
      case 'binary': {
        if (e.op === 'and' || e.op === 'or') return `(${this.expr(e.left)} ${e.op === 'and' ? '&&' : '||'} ${this.expr(e.right)})`;
        if (e.op === 'else') return this.otherwise(e, t);
        if (e.op === '==' || e.op === '!=') {
          const c = this.equal(e.left, e.right);
          const m = e.op === '!=' && c.startsWith('(') ? /^\((.*)\)$/.exec(c) : null;
          if (m && this.plain(e.left) && this.plain(e.right)) return `(${this.expr(e.left)} != ${this.expr(e.right)})`;
          return e.op === '==' ? c : `!${this.atom(c)}`;
        }
        return this.binary(e.op, this.expr(e.left), this.typeOf(e.left), this.expr(e.right), this.typeOf(e.right), e, constant(e.right));
      }
    }
  }
  /** Brackets around anything that is not already one piece. */
  private atom(c: string): string { return /^[\w:.]+(\([^()]*\))?$/.test(c) || /^\((?:[^()]|\([^()]*\))*\)$/.test(c) ? c : `(${c})`; }

  private shown(e: Expr): string { const t = this.typeOf(e); return t.t === 'text' ? this.expr(e) : e.kind === 'none' ? 'FString(TEXT("none"))' : `Recipe::Show(${this.expr(e)})`; }

  private equal(l: Expr, r: Expr): string {
    const lt = this.typeOf(l), rt = this.typeOf(r);
    if (l.kind === 'none' || r.kind === 'none') {
      if (l.kind === 'none' && r.kind === 'none') return 'true';
      const x = l.kind === 'none' ? r : l, t = x.kind === 'ref' && this.a.uses.has(x.id) ? this.symbol(x).type : this.typeOf(x);
      const c = x.kind === 'ref' ? this.name(x) : this.expr(x);
      if (strip(t).t === 'actor') return `!IsValid(${c})`;
      return t.t === 'optional' ? `!${c}.IsSet()` : 'false';
    }
    return this.same(this.expr(l), lt, this.expr(r), rt);
  }
  private plain(e: Expr): boolean { return e.kind !== 'none' && ['float', 'int', 'bool', 'enum', 'vec2', 'vec3'].includes(this.typeOf(e).t); }
  private same(l: string, lt: Type, r: string, rt: Type): string {
    const simple = (t: Type): boolean => ['float', 'int', 'bool', 'enum', 'vec2', 'vec3'].includes(t.t);
    return simple(lt) && simple(rt) ? `(${l} == ${r})` : `Recipe::Same(${l}, ${r})`;
  }

  private binary(op: BinaryOp, l: string, lt: Type, r: string, rt: Type, n: Node, constant: number | null): string {
    if (op === '+' && (lt.t === 'text' || rt.t === 'text')) return `(${lt.t === 'text' ? l : `Recipe::Show(${l})`} + ${rt.t === 'text' ? r : `Recipe::Show(${r})`})`;
    if (op === '/') {
      if (constant) return `(${lt.t === 'int' && rt.t === 'int' ? `static_cast<double>(${l})` : l} / ${r})`;
      return `Recipe::Div(${l}, ${r}, ${this.id(n)})`;
    }
    if (op === '%') return lt.t === 'int' && rt.t === 'int' ? `Recipe::Mod(${l}, ${r}, ${this.id(n)})` : `Recipe::Mod(static_cast<double>(${l}), static_cast<double>(${r}), ${this.id(n)})`;
    return `(${l} ${op === 'of' ? '*' : op} ${r})`;
  }

  /** x else y. The second value is only worked out when it is needed. */
  private otherwise(e: Expr & { kind: 'binary' }, want: Type): string {
    const lt = this.typeOf(e.left);
    if (lt.t !== 'optional') return e.left.kind === 'none' ? this.as(e.right, want) : this.as(e.left, want);
    if (lt.of.t === 'actor') return `Recipe::ActorOr(${this.expr(e.left)}, [&]() -> AActor* { return ${this.as(e.right, optionalActor)}; })`;
    const type = this.cpp(want);
    return `Recipe::ValueOr<${type}>(${this.expr(e.left)}, [&]() -> ${type} { return ${this.as(e.right, want)}; })`;
  }

  private member(e: Expr & { kind: 'member' }): string {
    if (e.object.kind === 'ref' && this.typeOf(e.object).t === 'enum' && this.symbol(e.object)?.kind === 'enum') { const en = this.enums.get(e.object.name)!; return `${en.name}::${en.items.get(e.name)}`; }
    const h = this.holder(e.object), name = findMember(h, e.name)!.name, o = this.expr(e.object), a = this.atom(o);
    switch (h) {
      case 'vec2': case 'vec3': return name === 'length' ? `${a}.Size()` : name === 'direction' ? `Recipe::Direction(${o})` : `${a}.${name.toUpperCase()}`;
      case 'list': return name === 'count' ? `${a}.Num()` : name === 'is_empty' ? `(${a}.Num() == 0)` : name === 'first' ? `Recipe::At(${o}, 1, 1, ${this.id(e)})` : `Recipe::Last(${o}, ${this.id(e)})`;
      case 'dictionary': return name === 'count' ? `${a}.Num()` : name === 'is_empty' ? `(${a}.Num() == 0)` : name === 'keys' ? `Recipe::Keys(${o})` : `Recipe::Values(${o})`;
      case 'text': return name === 'length' ? `Recipe::Length(${o})` : name === 'is_empty' ? `${a}.IsEmpty()` : name === 'uppercase' ? `${a}.ToUpper()` : `${a}.ToLower()`;
      case 'actor': return name === 'pos' ? `Recipe::Pos(${o}, ${this.id(e)})` : name === 'forward' ? `Recipe::Forward(${o}, ${this.id(e)})` : `Recipe::NameOf(${o}, ${this.id(e)})`;
    }
  }

  private method(e: Expr & { kind: 'method' }): string {
    const h = this.holder(e.object), name = findMethod(h, e.name)!.name, o = this.expr(e.object), on = strip(this.typeOf(e.object));
    if (h === 'text') return `Recipe::Contains(${o}, ${open(this.expr(e.args[0]!))})`;
    if (h === 'actor') return `Recipe::HasTag(${o}, ${this.expr(e.args[0]!)}, ${this.id(e)})`;
    if (on.t === 'dictionary') return `${this.atom(o)}.Contains(${this.as(e.args[0]!, on.key)})`;
    const item = (on as { item: Type }).item, first = on.t === 'array' ? 0 : 1;
    switch (name) {
      case 'has': return `Recipe::Has(${o}, ${this.as(e.args[0]!, item)})`;
      case 'find': return `Recipe::Find(${o}, ${this.as(e.args[0]!, item)}, ${first})`;
      case 'pick_random': return `Recipe::Pick(${o}, ${this.id(e)})`;
      default: return `Recipe::Join(${o}, ${this.expr(e.args[0]!)})`;
    }
  }

  /** A call on a line of its own. This is where lists and dictionaries are changed. */
  private run1(c: Expr & { kind: 'call' | 'method' }): Lines {
    if (c.kind === 'call') return this.inOrder(c.args, (first) => this.scoped(first, [`${this.call(c)};`]));
    const h = this.holder(c.object), b = findMethod(h, c.name)!;
    if (!b.changes) return [`(void)${this.expr(c)};`];
    // The inputs first, then the place: working them out may change the list.
    return c.args.some((a) => this.acts(a)) ? this.inOrder(c.args, (first) => this.scoped(first, this.change(c, b)), true) : this.change(c, b);
  }
  private change(c: Expr & { kind: 'method' }, b: { name: string }): Lines {
    const on = strip(this.typeOf(c.object));
    const arg = (i: number, t: Type): string => this.as(c.args[i]!, t);
    if (on.t === 'dictionary') return this.at(c.object, (lv) => [b.name === 'clear' ? `${lv}.Empty();` : `${lv}.Remove(${arg(0, on.key)});`]);
    const item = (on as { item: Type }).item, first = on.t === 'array' ? 0 : 1;
    return this.at(c.object, (lv) => {
      switch (b.name) {
        case 'add': return [`${lv}.Add(${arg(0, item)});`];
        case 'insert': return [`Recipe::Insert(${lv}, ${arg(0, item)}, ${this.expr(c.args[1]!)}, ${first}, ${this.id(c)});`];
        case 'remove': return [`Recipe::Remove(${lv}, ${arg(0, item)});`];
        case 'remove_at': return [`Recipe::RemoveAt(${lv}, ${this.expr(c.args[0]!)}, ${first}, ${this.id(c)});`];
        case 'clear': return [`${lv}.Empty();`];
        case 'sort': return [`Recipe::Sort(${lv});`];
        case 'reverse': return [`Recipe::Reverse(${lv});`];
        default: return [`Recipe::Shuffle(${lv});`];
      }
    });
  }

  private call(e: Expr & { kind: 'call' }): string {
    const own = this.a.uses.get(e.id);
    if (own) {
      const f = this.decls.find((d): d is Fn => d.kind === 'fn' && d.name === e.name)!, types = this.a.fns.get(e.name)!.params;
      return `${this.named.get(key(own))}(${f.params.map((p, i) => this.put(e.args[i] ?? p.value!, types[i]!)).join(', ')})`;
    }
    const b = findFunction(e.name)!, t = this.typeOf(e), x = e.args.map((a) => open(this.expr(a)));
    /** The inputs, all in the type of the result: max(0, 0.5) compares two doubles. */
    const f = e.args.map((a) => this.put(a, FLOAT)), g = e.args.map((a) => this.put(a, t.t === 'int' ? INT : t.t === 'float' ? FLOAT : this.typeOf(a)));
    const n = t.t === 'int' ? 'int32' : 'double', scalar = t.t === 'float' || t.t === 'int';
    /** A place is an actor or a point. */
    const place = (i: number): string => (strip(this.typeOf(e.args[i]!)).t === 'actor' ? `Recipe::Pos(${x[i]}, ${this.id(e)})` : x[i]!);
    switch (b.name) {
      case 'abs': return `FMath::Abs(${g[0]})`;
      case 'min': return `FMath::Min<${n}>(${g[0]}, ${g[1]})`;
      case 'max': return `FMath::Max<${n}>(${g[0]}, ${g[1]})`;
      case 'clamp': return `Recipe::Clamp<${n}>(${g.join(', ')})`;
      case 'sign': return `Recipe::Sign(${f[0]})`;
      case 'floor': return `FMath::FloorToInt32(${f[0]})`;
      case 'ceil': return `FMath::CeilToInt32(${f[0]})`;
      case 'round': return `Recipe::Round(${f[0]})`;
      case 'root': return `FMath::Sqrt(FMath::Max<double>(0.0, ${f[0]}))`;
      case 'pow': return `FMath::Pow(${f[0]}, ${f[1]})`;
      case 'sin': return `FMath::Sin(FMath::DegreesToRadians(${f[0]}))`;
      case 'cos': return `FMath::Cos(FMath::DegreesToRadians(${f[0]}))`;
      case 'angle': return `FMath::RadiansToDegrees(FMath::Atan2(${f[0]}, ${f[1]}))`;
      case 'lerp': return `Recipe::Lerp(${scalar ? `${f[0]}, ${f[1]}` : `${x[0]}, ${x[1]}`}, ${f[2]})`;
      case 'vec2': return `FVector2D(${f.join(', ')})`;
      case 'vec3': return `FVector(${f.join(', ')})`;
      case 'dist': return `Recipe::Dist(${x.join(', ')})`;
      case 'dot': return `Recipe::Dot(${x.join(', ')})`;
      case 'cross': return `FVector::CrossProduct(${x.join(', ')})`;
      case 'angle_between': return `Recipe::AngleBetween(${x.join(', ')})`;
      case 'same_way': return `(Recipe::AngleBetween(${x.join(', ')}) <= 45.0 + 1e-9)`;
      case 'opposite_way': return `(Recipe::AngleBetween(${x.join(', ')}) >= 135.0 - 1e-9)`;
      case 'move_to': return `Recipe::MoveTo(${scalar ? `${f[0]}, ${f[1]}` : `${x[0]}, ${x[1]}`}, ${f[2]})`;
      case 'smooth_to': return `Recipe::SmoothTo(${scalar ? `${f[0]}, ${f[1]}` : `${x[0]}, ${x[1]}`}, ${f[2]}, ${f[3] ?? 'Recipe::FrameTime(this)'})`;
      case 'flat': return `Recipe::Flat(${x[0]})`;
      case 'from_ground': return `Recipe::FromGround(${x[0]})`;
      case 'to_ground': return `Recipe::ToGround(${x[0]})`;
      case 'meters': { const n = plainNumber(e.args[0]!); return n === null ? `(${this.as(e.args[0]!, FLOAT)} * 100.0)` : number(n * 100); }
      case 'rand': return `Recipe::Rand(${f.join(', ')})`;
      case 'rand_int': return `Recipe::RandInt(${x.join(', ')})`;
      case 'chance': return `Recipe::Chance(${f[0]})`;
      case 'log': return `Recipe::Log(this, ${open(this.shown(e.args[0]!))})`;
      case 'time': return 'Recipe::Time(this)';
      case 'held': return `Recipe::InputHeld(this, ${x[0]})`;
      case 'axis': return `Recipe::InputAxis(this, ${x.join(', ')})`;
      case 'direction_from_keys': return `Recipe::InputDirection(this, ${x.join(', ')})`;
      case 'move': return `Recipe::Move(GetOwner(), ${x[0]})`;
      case 'look_at': return `Recipe::LookAt(GetOwner(), ${place(0)})`;
      case 'go_to': this.used.walk = true; return `Recipe::GoTo(GetOwner(), RecipeWalk, ${place(0)}, ${f[1]}, ${f[2] ?? 'Recipe::FrameTime(this)'})`;
      case 'go_toward': return `Recipe::GoToward(GetOwner(), ${place(0)}, ${f[1]}, Recipe::FrameTime(this))`;
      case 'go_away_from': return `Recipe::GoAwayFrom(GetOwner(), ${place(0)}, ${f[1]}, Recipe::FrameTime(this))`;
      case 'walk_with_keys': return `Recipe::WalkWithKeys(this, ${x.slice(0, 4).join(', ')}, ${f[4]})`;
      case 'distance_to': return `Recipe::DistanceTo(GetOwner(), ${place(0)})`;
      case 'is_near': return `(Recipe::DistanceTo(GetOwner(), ${place(0)}) <= ${f[1]})`;
      case 'is_facing': return `Recipe::IsFacing(GetOwner(), ${place(0)})`;
      case 'nav_path': return `Recipe::NavPath(this, ${x.join(', ')})`;
      case 'grid_path': return `Recipe::GridPath(${x.join(', ')})`;
      case 'find': return `Recipe::FindActor(this, ${x[0]})`;
      case 'find_all': return `Recipe::FindActors(this, ${x[0]})`;
      case 'destroy': return `Recipe::Destroy(${x[0]})`;
      case 'set_text': return `Recipe::SetText(${x[0]}, ${open(this.shown(e.args[1]!))})`;
      case 'set_visible': return `Recipe::SetVisible(${x[0]}, ${x[1]})`;
      case 'restart_level': return 'Recipe::RestartLevel(this)';
      default: throw new Error(`No Unreal version of ${b.name}`);
    }
  }
}
/** Marks a variable that may turn out to be unused. */
const MAYBE = '\u0001';
/** Built-in functions that do something besides giving a value. */
const ACTS = new Set(['log', 'move', 'look_at', 'go_to', 'go_toward', 'go_away_from', 'walk_with_keys', 'destroy', 'set_text', 'set_visible', 'restart_level']);
const optionalActor: Type = { t: 'optional', of: ACTOR };

/** A number as a C++ double. */
const number = (n: number): string => { const s = String(n); return /[.e]/.test(s) ? s : `${s}.0`; };
/** The value of a number, or of meters(number). */
const constant = (e: Expr): number | null => (e.kind === 'call' && e.name === 'meters' && e.args[0] ? plainNumber(e.args[0]) : plainNumber(e));
/** Takes off one pair of brackets when it goes around everything. */
function open(c: string): string {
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
