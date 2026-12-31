// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Text has no IDs in it. When a script is edited as text, this finds which new node is which old one, so node positions,
// colours, notes and source maps stay attached to the right things.
import type { Kind, Node, Script } from './ast.ts';
import { childFields, loose, scalarFields } from './spec.ts';

/** Changes the IDs in `next` to those of the matching nodes in `prev`. Nodes with no match keep their new ID. */
export function keepIds(prev: Script, next: Script): void {
  const m = new Matcher();
  m.sum(prev);
  m.sum(next);
  m.pair(prev, next);
  m.pairMoved(prev, next);
  m.settle(next);
}

/** Kinds that turn into each other with a small edit: 5 to 5.0, "hi" to "hi {name}". */
const FAMILY: Partial<Record<Kind, string>> = { int: 'number', float: 'number', text: 'words', interp: 'words' };
const family = (n: Node): string => FAMILY[n.kind] ?? n.kind;
const label = (n: Node): string => String(loose(n)['name'] ?? loose(n)['event'] ?? '');

class Matcher {
  /** Nodes with equal sums have equal content (IDs and comments aside). */
  private sums = new Map<Node, number>();
  private known = new Map<string, number>();
  private oldFor = new Map<Node, Node>();
  private taken = new Set<Node>();

  sum(n: Node): number {
    const bits: unknown[] = [n.kind];
    for (const f of scalarFields(n.kind)) bits.push(loose(n)[f.name] ?? null);
    for (const f of childFields(n.kind)) {
      const v = loose(n)[f.name];
      bits.push(Array.isArray(v) ? (v as Node[]).map((c) => this.sum(c)) : v ? this.sum(v as Node) : null);
    }
    const key = JSON.stringify(bits);
    let s = this.known.get(key);
    if (s === undefined) this.known.set(key, (s = this.known.size));
    this.sums.set(n, s);
    return s;
  }
  private same(a: Node, b: Node): boolean { return this.sums.get(a) === this.sums.get(b); }

  pair(a: Node, b: Node): void {
    this.oldFor.set(b, a);
    this.taken.add(a);
    for (const f of childFields(b.kind)) {
      const from = loose(a)[f.name], to = loose(b)[f.name];
      if (Array.isArray(from) && Array.isArray(to)) this.pairLists(from as Node[], to as Node[]);
      else if (from && to && !Array.isArray(from) && !Array.isArray(to) && family(from as Node) === family(to as Node)) this.pair(from as Node, to as Node);
    }
  }

  private pairLists(a: Node[], b: Node[]): void {
    let lo = 0, endA = a.length, endB = b.length;
    while (lo < endA && lo < endB && this.same(a[lo]!, b[lo]!)) { this.pair(a[lo]!, b[lo]!); lo++; }
    while (endA > lo && endB > lo && this.same(a[endA - 1]!, b[endB - 1]!)) this.pair(a[--endA]!, b[--endB]!);
    // What is left in the middle: first equal nodes in order (longest common run), then alike nodes between them.
    let i = lo, j = lo;
    for (const [x, y] of [...this.common(a, b, lo, endA, endB), [endA, endB] as const]) {
      this.pairAlike(a.slice(i, x), b.slice(j, y));
      if (x < endA && y < endB) this.pair(a[x]!, b[y]!);
      i = x + 1;
      j = y + 1;
    }
  }
  private common(a: Node[], b: Node[], lo: number, endA: number, endB: number): [number, number][] {
    const w = endB - lo + 1, h = endA - lo + 1;
    if (w * h > 4_000_000) return []; // thousands of changed lines at once: fall back to matching alike nodes
    const best = new Uint32Array(w * h);
    for (let i = endA - 1; i >= lo; i--) for (let j = endB - 1; j >= lo; j--) {
      const at = (i - lo) * w + (j - lo);
      best[at] = this.same(a[i]!, b[j]!) ? best[at + w + 1]! + 1 : Math.max(best[at + w]!, best[at + 1]!);
    }
    const out: [number, number][] = [];
    for (let i = lo, j = lo; i < endA && j < endB;) {
      const at = (i - lo) * w + (j - lo);
      if (this.same(a[i]!, b[j]!)) out.push([i++, j++]);
      else if (best[at + w]! >= best[at + 1]!) i++;
      else j++;
    }
    return out;
  }
  private pairAlike(a: Node[], b: Node[]): void {
    const left = new Set(a);
    const rest: Node[] = [];
    for (const y of b) {
      const name = label(y), x = name && [...left].find((n) => family(n) === family(y) && label(n) === name);
      if (x) { left.delete(x); this.pair(x, y); } else rest.push(y);
    }
    for (const y of rest) {
      const alike = [...left].filter((n) => family(n) === family(y));
      if (!alike.length) continue;
      let best = alike[0]!, score = -1;
      for (const x of alike) { const s = this.overlap(x, y); if (s > score) { best = x; score = s; } }
      left.delete(best);
      this.pair(best, y);
    }
  }
  /** How many direct children two nodes share. */
  private overlap(a: Node, b: Node): number {
    let n = 0;
    for (const f of childFields(b.kind)) {
      const x = [loose(a)[f.name] ?? []].flat() as Node[], y = [loose(b)[f.name] ?? []].flat() as Node[];
      const have = new Set(x.map((c) => this.sums.get(c)));
      for (const c of y) if (have.has(this.sums.get(c))) n++;
    }
    for (const f of scalarFields(b.kind)) if (JSON.stringify(loose(a)[f.name]) === JSON.stringify(loose(b)[f.name])) n++;
    return n;
  }

  /** Nodes that moved somewhere else unchanged, like a line dragged into an if, or `x` that became `x + 1`. */
  pairMoved(prev: Node, next: Node): void {
    const pool = new Map<number, Node[]>();
    const collect = (n: Node): void => {
      if (!this.taken.has(n)) { const s = this.sums.get(n)!; const same = pool.get(s); if (same) same.push(n); else pool.set(s, [n]); }
      this.eachChild(n, collect);
    };
    collect(prev);
    // Biggest pieces first, so a lone `dt` somewhere cannot claim the `dt` of a whole line that moved.
    const homeless: { n: Node; size: number }[] = [];
    const measure = (n: Node): number => {
      let size = 1;
      this.eachChild(n, (c) => { size += measure(c); });
      if (!this.oldFor.has(n)) homeless.push({ n, size });
      return size;
    };
    measure(next);
    for (const { n } of homeless.sort((a, b) => b.size - a.size)) {
      const old = this.oldFor.has(n) ? undefined : pool.get(this.sums.get(n)!)?.find((x) => this.free(x));
      if (old) this.pair(old, n);
    }
  }
  private free(n: Node): boolean {
    let ok = !this.taken.has(n);
    this.eachChild(n, (c) => { ok = ok && this.free(c); });
    return ok;
  }
  private eachChild(n: Node, f: (c: Node) => void): void {
    for (const field of childFields(n.kind)) { const v = loose(n)[field.name]; if (Array.isArray(v)) (v as Node[]).forEach(f); else if (v) f(v as Node); }
  }

  settle(next: Node): void {
    const used = new Set([...this.oldFor.values()].map((n) => n.id));
    const visit = (n: Node): void => {
      const old = this.oldFor.get(n);
      if (old) n.id = old.id;
      else { while (used.has(n.id)) n.id += 'x'; used.add(n.id); }
      this.eachChild(n, visit);
    };
    visit(next);
  }
}
