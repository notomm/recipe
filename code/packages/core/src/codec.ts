// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Reading and writing *.recp.ir.json. Everything that comes from a file is checked here before the rest of Recipe sees it.
import { IR_FORMAT, IR_VERSION, type IrDocument, type Layout, type Node, type Script, type TypeRef } from './ast.ts';
import { makeDiagnostic, type Diagnostic } from './diagnostics.ts';
import { joinsOf, startsWithFrom, takesSpeed } from './builtins.ts';
import { resolveBare, resolveItems } from './items.ts';
import { printExpr } from './printer.ts';
import { needsParens } from './precedence.ts';
import {
  ALSO_TYPES, ASSIGN_OPS, BINARY_OPS, childFields, ID_PATTERN, INT_PATTERN, isName, loose, MAX_DEPTH, NUM_PATTERN, SIMPLE_TYPES, SPEC, UNARY_OPS,
  walk, type AnyNode, type Category, type ScalarField,
} from './spec.ts';
import { isCommentLine, tidyLines } from './trivia.ts';

export const SCHEMA_URL = 'https://raw.githubusercontent.com/notomm/recipe/main/schema/recipe-ir.v1.schema.json';

/**
 * One entry per old version: `migrations[1]` turns a version 1 document into version 2.
 * The rule: a change to the shape of the file adds 1 to IR_VERSION, adds the step here, keeps the old schema file, and adds
 * a real file of the old version to tests/migrations. Steps are never edited after a release. Files only move forward.
 */
export const migrations: Record<number, (doc: Record<string, unknown>) => Record<string, unknown>> = {};

export function makeDocument(script: Script, layout: Layout = { nodes: {}, frames: [] }): IrDocument {
  return { format: IR_FORMAT, version: IR_VERSION, script, layout: pruneLayout(script, layout) };
}

/** Forgets positions of nodes that no longer exist. */
export function pruneLayout(script: Script, layout: Layout): Layout {
  const ids = new Set<string>();
  walk(script, (n) => ids.add(n.id));
  return { ...layout, nodes: Object.fromEntries(Object.entries(layout.nodes).filter(([id]) => ids.has(id))) };
}

/** Writes a document. Keys always come in the same order, so a small edit is a small diff. */
export function encode(doc: IrDocument): string {
  const nodes = Object.fromEntries(Object.entries(doc.layout.nodes).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, l]) => [id, pick(l, ['x', 'y', 'color', 'collapsed', 'note'])]));
  const layout = { nodes, frames: doc.layout.frames.map((f) => pick(f, ['id', 'x', 'y', 'w', 'h', 'text', 'color'])), ...(doc.layout.view ? { view: pick(doc.layout.view, ['x', 'y', 'zoom']) } : {}) };
  return JSON.stringify({ $schema: SCHEMA_URL, format: doc.format, version: doc.version, script: ordered(doc.script), layout }, null, 2) + '\n';
}
const pick = (o: object, keys: string[]): Record<string, unknown> =>
  Object.fromEntries(keys.filter((k) => (o as Record<string, unknown>)[k] !== undefined).map((k) => [k, (o as Record<string, unknown>)[k]]));

/** The same node with its keys in the order of the spec. */
export function ordered(n: Node): AnyNode {
  const src = loose(n), out: AnyNode = { id: n.id, kind: n.kind };
  const copy = (k: string, v: unknown): void => { if (v !== undefined) out[k] = v; };
  copy('lead', src['lead']);
  copy('trail', src['trail']);
  copy('paren', src['paren']);
  copy('multiline', src['multiline']);
  for (const f of SPEC[n.kind].fields) {
    const v = src[f.name];
    if (v === undefined) continue;
    if ('scalar' in f) copy(f.name, f.scalar === 'type' ? orderedType(v as TypeRef) : v);
    else copy(f.name, Array.isArray(v) ? (v as Node[]).map(ordered) : ordered(v as Node));
  }
  copy('tail', src['tail']);
  return out;
}
function orderedType(t: TypeRef): TypeRef {
  switch (t.t) {
    case 'list': case 'array': return { t: t.t, item: orderedType(t.item), ...(t.brackets ? { brackets: true as const } : {}) };
    case 'dictionary': return { t: 'dictionary', key: orderedType(t.key), value: orderedType(t.value), ...(t.word ? { word: t.word } : {}), ...(t.brackets ? { brackets: true as const } : {}) };
    case 'optional': return { t: 'optional', of: orderedType(t.of) };
    case 'enum': return { t: 'enum', name: t.name };
    default: return { t: t.t, ...(t.word ? { word: t.word } : {}) };
  }
}

/** Reads a sidecar file. `doc` is null when the file cannot be used; the diagnostics say why. */
export function decode(json: string): { doc: IrDocument | null; diagnostics: Diagnostic[] } {
  let raw: unknown;
  try { raw = JSON.parse(json.replace(/^\ufeff/, '')); } catch (e) {
    return { doc: null, diagnostics: [makeDiagnostic('R5002', { why: `it is not valid JSON (${(e as Error).message})` })] };
  }
  return decodeValue(raw);
}

export function decodeValue(raw: unknown): { doc: IrDocument | null; diagnostics: Diagnostic[] } {
  if (!isRecord(raw) || raw['format'] !== IR_FORMAT) return { doc: null, diagnostics: [makeDiagnostic('R5001')] };
  const found = raw['version'];
  if (typeof found !== 'number' || !Number.isInteger(found) || found < 1) return { doc: null, diagnostics: [makeDiagnostic('R5002', { why: 'it has no version number' })] };
  if (found > IR_VERSION) return { doc: null, diagnostics: [makeDiagnostic('R5003', { found, max: IR_VERSION })] };
  let doc = raw;
  for (let v = found; v < IR_VERSION; v++) doc = { ...migrations[v]!(doc), version: v + 1 };

  const check = new Validator();
  const script = check.script(doc['script']);
  const layout = check.layout(doc['layout']);
  if (check.diagnostics.length) return { doc: null, diagnostics: check.diagnostics };
  return { doc: makeDocument(normalize(script!), layout), diagnostics: [] };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const COLOR = /^#[0-9a-fA-F]{6}$/;

class Validator {
  diagnostics: Diagnostic[] = [];
  private ids = new Set<string>();

  private bad(path: string, why: string): void {
    if (this.diagnostics.length < 20) this.diagnostics.push(makeDiagnostic('R5005', { path, why }));
  }

  script(v: unknown): Script | null { return this.node(v, 'script', 'script', 0, 0) as Script | null; }

  /** Copies a node, field by field, so nothing unknown gets through. */
  private node(v: unknown, want: Category, path: string, blocks: number, height: number, item = false): Node | null {
    if (!isRecord(v)) { this.bad(path, 'expected a node'); return null; }
    const kind = v['kind'];
    if (typeof kind !== 'string' || !Object.hasOwn(SPEC, kind) || !SPEC[kind as Node['kind']].is.includes(want)) { this.bad(path, `"${String(kind)}" cannot go here`); return null; }
    if (blocks > MAX_DEPTH || height >= MAX_DEPTH) { this.bad(path, 'it is nested too deep'); return null; }
    const spec = SPEC[kind as Node['kind']];
    const id = v['id'];
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) this.bad(path, 'the node has no valid id');
    else if (this.ids.has(id)) this.bad(path, `the id "${id}" is used twice`);
    else this.ids.add(id);
    const out: AnyNode = { id: String(id), kind: kind as Node['kind'] };

    const isItem = want === 'expr' || want === 'pair';
    if (v['lead'] !== undefined) {
      if (!spec.trivia || (isItem && !item) || !Array.isArray(v['lead']) || !v['lead'].every((l) => l === '' || isCommentLine(l))) this.bad(path, 'its comments are not valid');
      else out['lead'] = [...(v['lead'] as string[])];
    }
    if (v['trail'] !== undefined) {
      if (!spec.trivia || (isItem && !item) || !isCommentLine(v['trail'])) this.bad(path, 'its comment is not valid');
      else out['trail'] = v['trail'];
    }
    if (v['tail'] !== undefined) {
      if (!spec.tail || (spec.items && v['multiline'] !== true) || !Array.isArray(v['tail']) || !v['tail'].every((l) => l === '' || isCommentLine(l))) this.bad(path, 'the comments at its end are not valid');
      else out['tail'] = [...(v['tail'] as string[])];
    }
    if (v['paren'] !== undefined) { if (want !== 'expr' || v['paren'] !== true) this.bad(path, '"paren" is not valid here'); else out['paren'] = true; }
    if (v['multiline'] !== undefined) { if (!spec.items || v['multiline'] !== true) this.bad(path, '"multiline" is not valid here'); else out['multiline'] = true; }

    for (const f of spec.fields) {
      const value = v[f.name], at = `${path}.${f.name}`;
      if (value === undefined) { if (!('optional' in f && f.optional)) this.bad(at, 'it is missing'); continue; }
      if ('scalar' in f) { if (this.scalar(f, value, at)) out[f.name] = structuredClone_(value); continue; }
      const deeper = f.child === 'expr' || f.child === 'pair' ? (isItem ? height + 1 : 0) : 0;
      const inBlock = blocks + (f.flow || f.child === 'case' ? 1 : 0);
      if (!f.many) { const c = this.node(value, f.child, at, inBlock, deeper); if (c) out[f.name] = c; continue; }
      if (!Array.isArray(value)) { this.bad(at, 'expected a list'); continue; }
      if (value.length < (f.min ?? 0)) this.bad(at, 'it is empty');
      out[f.name] = value.map((c, i) => this.node(c, f.child, `${at}[${i}]`, inBlock, deeper, spec.items === f.name && v['multiline'] === true)).filter((c) => c !== null);
    }
    this.extra(out as unknown as Node, path);
    return out as unknown as Node;
  }

  /** Rules the table cannot express: shapes that have no spelling as text. */
  private extra(n: Node, path: string): void {
    switch (n.kind) {
      case 'do': if (n.call && n.call.kind !== 'call' && n.call.kind !== 'method') this.bad(path, 'a "do" node needs a call'); break;
      case 'assign': if (n.target && !['ref', 'member', 'index'].includes(n.target.kind)) this.bad(path, 'its target cannot be changed'); break;
      case 'prop': if (!n.min !== !n.max) this.bad(path, 'a range needs both ends'); break;
      case 'if': if (n.branches?.[0]?.lead || n.branches?.[0]?.trail) this.bad(path, 'comments of the first branch belong to the "if" node'); break;
      case 'call': if (n.name === 'range' && (n.args?.length ?? 0) > 1) this.bad(path, '"range" with two values is not a function'); break;
      case 'interp': {
        const texts = (n.parts ?? []).map((p) => p.kind === 'text');
        if (texts.every(Boolean) || texts.some((t, i) => t && texts[i + 1]) || n.parts.some((p) => p.kind === 'text' && (p.value === '' || p.paren))) this.bad(path, 'text parts must be joined and not empty');
        for (const p of n.parts ?? []) walk(p, (x) => { if ('multiline' in x) this.bad(path, 'a value inside text has to fit on one line'); });
        break;
      }
      default:
    }
  }

  private scalar(f: ScalarField, v: unknown, path: string): boolean {
    const ok = ((): boolean => {
      switch (f.scalar) {
        case 'name': return isName(v);
        case 'names': return Array.isArray(v) && v.every(isName);
        case 'names1': return Array.isArray(v) && v.length > 0 && v.every(isName);
        case 'string': return typeof v === 'string';
        case 'flag': return v === true;
        case 'choice': return f.choices!.includes(v as string);
        case 'bool': return typeof v === 'boolean';
        case 'int-text': return typeof v === 'string' && INT_PATTERN.test(v);
        case 'float-text': return typeof v === 'string' && NUM_PATTERN.test(v);
        case 'assign-op': return (ASSIGN_OPS as readonly unknown[]).includes(v);
        case 'binary-op': return (BINARY_OPS as readonly unknown[]).includes(v);
        case 'unary-op': return (UNARY_OPS as readonly unknown[]).includes(v);
        case 'type': return isType(v, 0);
      }
    })();
    if (!ok) this.bad(path, `${JSON.stringify(v)?.slice(0, 40)} is not valid here`);
    return ok;
  }

  layout(v: unknown): Layout {
    const out: Layout = { nodes: {}, frames: [] };
    if (v === undefined) return out;
    if (!isRecord(v)) { this.bad('layout', 'expected an object'); return out; }
    const numeric = (o: Record<string, unknown>, keys: string[]): boolean => keys.every((k) => Number.isFinite(o[k]));
    for (const [id, l] of Object.entries(isRecord(v['nodes']) ? v['nodes'] : {})) {
      if (!ID_PATTERN.test(id) || !isRecord(l) || !numeric(l, ['x', 'y'])) { this.bad(`layout.nodes.${id}`, 'expected x and y'); continue; }
      out.nodes[id] = {
        x: l['x'] as number, y: l['y'] as number,
        ...(typeof l['color'] === 'string' && COLOR.test(l['color']) ? { color: l['color'] } : {}),
        ...(l['collapsed'] === true ? { collapsed: true as const } : {}),
        ...(typeof l['note'] === 'string' ? { note: l['note'] } : {}),
      };
    }
    const frameIds = new Set<string>();
    (Array.isArray(v['frames']) ? v['frames'] : []).forEach((f: unknown, i) => {
      if (!isRecord(f) || !numeric(f, ['x', 'y', 'w', 'h']) || typeof f['id'] !== 'string' || !ID_PATTERN.test(f['id']) || frameIds.has(f['id']) || typeof f['text'] !== 'string') { this.bad(`layout.frames[${i}]`, 'expected id, x, y, w, h and text'); return; }
      frameIds.add(f['id']);
      out.frames.push({
        id: f['id'], x: f['x'] as number, y: f['y'] as number, w: f['w'] as number, h: f['h'] as number, text: f['text'],
        ...(typeof f['color'] === 'string' && COLOR.test(f['color']) ? { color: f['color'] } : {}),
      });
    });
    const view = v['view'];
    if (isRecord(view) && numeric(view, ['x', 'y', 'zoom'])) out.view = { x: view['x'] as number, y: view['y'] as number, zoom: view['zoom'] as number };
    return out;
  }
}

function structuredClone_<V>(v: V): V { return typeof v === 'object' ? (JSON.parse(JSON.stringify(v)) as V) : v; }

export function isType(v: unknown, level = 0): v is TypeRef {
  if (!isRecord(v) || level > 20) return false;
  switch (v['t']) {
    case 'list': case 'array': return isType(v['item'], level + 1) && [undefined, true].includes(v['brackets'] as true);
    case 'dictionary': return [undefined, 'table'].includes(v['word'] as string) && [undefined, true].includes(v['brackets'] as true) && isType(v['key'], level + 1) && isType(v['value'], level + 1);
    case 'optional': return isType(v['of'], level + 1) && (v['of'] as TypeRef).t !== 'optional';
    case 'enum': return isName(v['name']) && !Object.hasOwn(ALSO_TYPES, v['name']) && !['num', 'number'].includes(v['name']) && !(SIMPLE_TYPES as readonly string[]).includes(v['name']);
    default: return (SIMPLE_TYPES as readonly unknown[]).includes(v['t']) && (v['word'] === undefined || (Object.hasOwn(ALSO_TYPES, String(v['word'])) && ALSO_TYPES[String(v['word'])] === v['t']));
  }
}

/** Puts comments, blank lines and brackets in the one form that text can hold. Changes the tree it is given. */
export function normalize(script: Script): Script {
  const lines = (n: AnyNode, key: 'lead' | 'tail', opts: Parameters<typeof tidyLines>[1]): void => {
    const v = n[key] as string[] | undefined;
    if (!v) return;
    const t = tidyLines(v, opts);
    if (t.length) n[key] = t; else delete n[key];
  };
  const ids = new Set<string>();
  walk(script, (n) => ids.add(n.id));
  // The new ID is made from the old one, so reading the same file twice gives the same document.
  const derived = (from: Node): string => { let id = `${from.id.slice(0, 60)}r`; while (ids.has(id)) id = `${id.slice(0, 55)}${ids.size}r`; ids.add(id); return id; };
  walk(script, (n) => { if (n.kind === 'var' && !n.value && !n.type) delete n.bare; });
  resolveBare(script, derived);
  resolveItems(script, derived);
  walk(script, (n) => {
    if ((n.kind === 'call' || n.kind === 'method') && n.words) {
      const joins = joinsOf(n.kind, n.name), joined = !!joins?.slice(0, Math.max(0, n.args.length - 1)).some(Boolean);
      if (n.words === 'from' && !(joins && !n.multiline && n.args.length && startsWithFrom(n.name) && !/^[([-]/.test(printExpr(n.args[0]!)))) n.words = 'joined';
      if (n.multiline || (n.words === 'joined' && !joined)) delete n.words;
    }
    if ((n.kind === 'call' || n.kind === 'method') && n.speed) {
      const at = n.kind === 'call' && n.words && takesSpeed(n.name) ? n.args[(joinsOf(n.kind, n.name) ?? []).indexOf('at') + 1] : undefined;
      if (!at || /^[([-]/.test(printExpr(at))) delete n.speed;
    }
    if (n.kind === 'range' && (n.form || !n.step)) delete n.by;
    if (n.kind === 'each' && n.names.length !== 2) { if (n.names.length === 1) delete n.comma; else n.comma = true; }
    if (n.kind === 'prop' && !n.min) delete n.form;
  });
  lines(loose(script), 'lead', { blockStart: true });
  walk(script, (n) => {
    const spec = SPEC[n.kind], node = loose(n);
    let any = n.kind === 'match' && !!n.otherwise;
    for (const f of childFields(n.kind)) {
      const v = node[f.name];
      const block = f.flow || f.child === 'case' || spec.items === f.name;
      if (Array.isArray(v) && block) (v as Node[]).forEach((c, i) => { any = true; lines(loose(c), 'lead', { blockStart: i === 0 }); });
      else if (v && !Array.isArray(v) && f.child === 'expr') {
        const c = v as Node;
        if ('paren' in c && needsParens(n, f.name, c as Parameters<typeof needsParens>[2])) delete (c as { paren?: true }).paren;
      }
    }
    if (n.kind === 'if' && n.otherwise) lines(loose(n.otherwise), 'lead', {});
    if (n.kind === 'if') for (const b of n.branches) lines(loose(b), 'lead', {});
    if (n.kind === 'match' && n.otherwise) lines(loose(n.otherwise), 'lead', { blockStart: n.cases.length === 0 });
    if (n.kind === 'script') { n.body.forEach((d) => lines(loose(d), 'lead', {})); any = true; }
    lines(node, 'tail', { blockStart: !any, blockEnd: true });
    if (spec.items && node['multiline'] && !(node[spec.items] as Node[]).length && !node['tail']) delete node['multiline'];
  });
  return script;
}
