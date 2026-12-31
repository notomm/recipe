// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// bag(1) is an item of a list, heal(1) calls a function, and both look the same. Names are unique in a script, so what the
// script declares under that name decides it. Parser and codec both end with this pass, which keeps the tree in one form.
import type { AssignStmt, CallExpr, Expr, Node, RefExpr, Script, Stmt, VarDecl } from './ast.ts';
import type { IdSource } from './ids.ts';
import { childFields, loose, walk } from './spec.ts';

/** Turns calls of variables into items, and items of unknown names back into calls. `made` hears about each new item. */
export function resolveItems(script: Script, ids: IdSource | ((call: Expr) => string), made?: (item: Expr, call: CallExpr, ref: RefExpr) => void): void {
  const values = new Set<string>();
  walk(script, (n) => {
    if (n.kind === 'var' || n.kind === 'prop' || n.kind === 'const' || n.kind === 'param' || n.kind === 'range') values.add(n.name);
    else if (n.kind === 'each') n.names.forEach((x) => values.add(x));
    else if (n.kind === 'on') n.args.forEach((x) => values.add(x));
  });
  const swap = (e: Node, parent: Node, slot: string): Node => {
    if (e.kind === 'call' && values.has(e.name) && e.args.length === 1 && !e.multiline && parent.kind !== 'do') {
      const ref: RefExpr = { id: ids(e), kind: 'ref', name: e.name };
      const item: Expr = { id: e.id, kind: 'index', object: ref, index: e.args[0]!, ...keep(e) };
      made?.(item, e, ref);
      return item;
    }
    if (e.kind === 'index' && !e.square && e.object.kind === 'ref' && !e.object.paren && !values.has(e.object.name) && !(parent.kind === 'assign' && slot === 'target')) {
      return { id: e.id, kind: 'call', name: e.object.name, args: [e.index], ...keep(e) };
    }
    return e;
  };
  const visit = (n: Node): void => {
    for (const f of childFields(n.kind)) {
      const v = loose(n)[f.name];
      if (Array.isArray(v)) (v as Node[]).forEach((c, i) => { v[i] = swap(c, n, f.name); });
      else if (v) loose(n)[f.name] = swap(v as Node, n, f.name);
      for (const c of [loose(n)[f.name] ?? []].flat() as Node[]) visit(c);
    }
  };
  visit(script);
}
const keep = (e: Expr): object => ({ ...(e.paren ? { paren: true } : {}), ...(e.lead ? { lead: e.lead } : {}), ...(e.trail ? { trail: e.trail } : {}) });

/**
 * `bag = list()` makes a variable the first time, and changes it from then on. Which of the two a line is depends on the lines
 * before it, so this pass decides it for the whole script. Such a variable belongs to the whole function, not to its block.
 */
export function resolveBare(script: Script, ids: (from: Node) => string, made?: (v: VarDecl, from: AssignStmt) => void): void {
  const globals = new Set(script.body.flatMap((d) => (d.kind === 'on' ? [] : [d.name])));
  for (const d of script.body) {
    if (d.kind !== 'fn' && d.kind !== 'on') continue;
    const own = new Set<string>();
    const lines = (body: Stmt[], outer: Set<string>): void => {
      const seen = new Set(outer);
      body.forEach((s, i) => {
        const known = (n: string): boolean => globals.has(n) || own.has(n) || seen.has(n);
        if (s.kind === 'assign' && s.op === '=' && s.target.kind === 'ref' && !s.target.paren && !known(s.target.name)) {
          const v: VarDecl = { id: s.id, kind: 'var', bare: true, name: s.target.name, value: s.value, ...(s.lead ? { lead: s.lead } : {}), ...(s.trail ? { trail: s.trail } : {}) };
          body[i] = v;
          own.add(v.name);
          made?.(v, s);
        } else if (s.kind === 'var') {
          if (!s.bare) seen.add(s.name);
          else if (s.type || !known(s.name)) own.add(s.name);
          else body[i] = { id: s.id, kind: 'assign', op: '=', target: { id: ids(s), kind: 'ref', name: s.name }, value: s.value!, ...(s.lead ? { lead: s.lead } : {}), ...(s.trail ? { trail: s.trail } : {}) };
        }
        else if (s.kind === 'if') { for (const b of s.branches) lines(b.body, seen); if (s.otherwise) lines(s.otherwise.body, seen); }
        else if (s.kind === 'match') { for (const c of s.cases) lines(c.body, seen); if (s.otherwise) lines(s.otherwise.body, seen); }
        else if ('body' in s) lines(s.body, new Set([...seen, ...(s.kind === 'range' ? [s.name] : s.kind === 'each' ? s.names : [])]));
      });
    };
    lines(d.body, new Set(d.kind === 'fn' ? d.params.map((p) => p.name) : d.args));
  }
}
