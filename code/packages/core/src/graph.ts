// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The visual form of a script: a flat list of nodes and the wires between them, the way Blueprint shows code.
// It holds exactly what the IR holds, so graph -> IR -> graph loses nothing.
import type { IrDocument, Layout, Node, NodeLayout } from './ast.ts';
import { decodeValue, ordered } from './codec.ts';
import { makeDiagnostic, type Diagnostic } from './diagnostics.ts';
import { childFields, SPEC, walk, type AnyNode } from './spec.ts';

export const GRAPH_FORMAT = 'recipe-graph';
export const GRAPH_VERSION = 1;

export interface GraphNode extends NodeLayout {
  id: string;
  kind: Node['kind'];
  /** The node's own values: name, operator, comments and so on. */
  data: Record<string, unknown>;
  /** Placed by the automatic layout. The view removes this mark when someone moves the node. */
  auto?: true;
}
/**
 * `flow` wires say what runs next: from a block socket ("body") to its first line, then from "next" to the line after.
 * `value` wires carry a value (or a part, like a case) into the socket `slot`; `index` orders sockets that take several.
 * Both are stored parent first, so a wire reads "this socket holds that node".
 */
export interface GraphWire { type: 'flow' | 'value'; from: string; slot: string; to: string; index?: number }
export interface Graph {
  format: typeof GRAPH_FORMAT;
  version: typeof GRAPH_VERSION;
  root: string;
  nodes: GraphNode[];
  wires: GraphWire[];
  frames: Layout['frames'];
  view?: Layout['view'];
}

export function toGraph(doc: IrDocument): Graph {
  const nodes: GraphNode[] = [], wires: GraphWire[] = [];
  const auto = autoLayout(doc);
  walk(doc.script, (n) => {
    const data: Record<string, unknown> = {};
    const kids = new Set(childFields(n.kind).map((f) => f.name));
    for (const [k, v] of Object.entries(ordered(n))) if (k !== 'id' && k !== 'kind' && !kids.has(k)) data[k] = v;
    // Own-property check: an id such as "constructor" must not find something inherited.
    const placed = Object.hasOwn(doc.layout.nodes, n.id) ? doc.layout.nodes[n.id] : undefined;
    nodes.push({ id: n.id, kind: n.kind, ...(placed ?? { ...auto.get(n.id)!, auto: true as const }), data });
    for (const f of childFields(n.kind)) {
      const v = (n as unknown as AnyNode)[f.name] as Node | Node[] | undefined;
      if (!v) continue;
      if (!Array.isArray(v)) wires.push({ type: 'value', from: n.id, slot: f.name, to: v.id });
      else if (f.flow) v.forEach((c, i) => wires.push(i === 0 ? { type: 'flow', from: n.id, slot: f.name, to: c.id } : { type: 'flow', from: v[i - 1]!.id, slot: 'next', to: c.id }));
      else v.forEach((c, i) => wires.push({ type: 'value', from: n.id, slot: f.name, to: c.id, index: i }));
    }
  });
  return { format: GRAPH_FORMAT, version: GRAPH_VERSION, root: doc.script.id, nodes, wires, frames: doc.layout.frames, ...(doc.layout.view ? { view: doc.layout.view } : {}) };
}

/** Rebuilds the document. Loose nodes, loops and double wires are errors, not guesses. */
export function fromGraph(graph: Graph): { doc: IrDocument | null; diagnostics: Diagnostic[] } {
  const fail = (why: string, node?: string): { doc: null; diagnostics: Diagnostic[] } => ({ doc: null, diagnostics: [makeDiagnostic('R5004', { why }, node ? { node } : {})] });
  if (graph?.format !== GRAPH_FORMAT || graph.version !== GRAPH_VERSION || !Array.isArray(graph.nodes) || !Array.isArray(graph.wires)) return fail('it is not a Recipe graph of a version this Recipe knows');
  const byId = new Map<string, GraphNode>();
  for (const n of graph.nodes) {
    if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !Object.hasOwn(SPEC, n.kind)) return fail('a node has no id or an unknown kind');
    if (byId.has(n.id)) return fail(`two nodes have the id ${n.id}`, n.id);
    byId.set(n.id, n);
  }
  const wires = new Map<string, GraphWire[]>(), entered = new Set<string>();
  for (const w of graph.wires) {
    if (!w || !byId.has(w.from) || !byId.has(w.to)) return fail('a wire ends at a node that does not exist');
    if (entered.has(w.to) || w.to === graph.root) return fail('two wires lead into the same node', w.to);
    entered.add(w.to);
    const key = `${w.from} ${w.slot}`;
    wires.set(key, [...(wires.get(key) ?? []), w]);
  }
  const used = new Set<string>();
  let problem: { why: string; id: string } | null = null;
  const from = (id: string, slot: string): GraphWire[] => wires.get(`${id} ${slot}`) ?? [];

  // Every node has at most one wire in and the root has none, so following wires down cannot loop.
  const build = (id: string, level: number): AnyNode => {
    const g = byId.get(id)!;
    used.add(id);
    const node: AnyNode = { ...(g.data ?? {}), id, kind: g.kind };
    if (level > 1000) { problem ??= { why: 'it is nested too deep', id }; return node; }
    for (const f of childFields(g.kind)) {
      let ids: string[];
      if (f.flow) {
        ids = [];
        let w = from(id, f.name);
        while (w.length) {
          if (w.length > 1) problem ??= { why: 'one socket leads to two next steps', id };
          ids.push(w[0]!.to);
          w = from(w[0]!.to, 'next');
        }
      } else {
        const ws = [...from(id, f.name)].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        if (f.many ? new Set(ws.map((x) => x.index ?? 0)).size !== ws.length : ws.length > 1) problem ??= { why: `the socket "${f.name}" has two wires`, id };
        ids = ws.map((x) => x.to);
      }
      const kids = ids.map((c) => build(c, level + 1));
      if (f.many) node[f.name] = kids;
      else if (kids.length) node[f.name] = kids[0];
      else delete node[f.name];
    }
    return node;
  };
  if (!byId.has(graph.root)) return fail('it has no starting node');
  const script = build(graph.root, 0);
  if (problem) return fail((problem as { why: string }).why, (problem as { id: string }).id);
  const loose = graph.nodes.find((n) => !used.has(n.id));
  if (loose) return fail('a node is not connected to anything', loose.id);
  const nodes: Record<string, NodeLayout> = {};
  for (const n of graph.nodes) if (!n.auto) {
    nodes[n.id] = { x: n.x, y: n.y, ...(n.color ? { color: n.color } : {}), ...(n.collapsed ? { collapsed: true } : {}), ...(n.note !== undefined ? { note: n.note } : {}) };
  }
  return decodeValue({ format: 'recipe-ir', version: 1, script, layout: { nodes, frames: graph.frames ?? [], ...(graph.view ? { view: graph.view } : {}) } });
}

/** A simple readable arrangement for nodes nobody has placed: lines go down, what is inside them goes right. */
function autoLayout(doc: IrDocument): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  let row = 0;
  const place = (n: Node, depth: number): void => {
    out.set(n.id, { x: depth * 240, y: row * 90 });
    let first = true;
    for (const f of childFields(n.kind)) {
      const v = (n as unknown as AnyNode)[f.name];
      for (const c of (Array.isArray(v) ? v : v ? [v] : []) as Node[]) {
        if (!first || f.flow || n.kind === 'script') row++;
        first = false;
        place(c, depth + 1);
      }
    }
  };
  place(doc.script, 0);
  return out;
}
