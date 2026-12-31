// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Operator binding, shared by the parser and the formatter so they can never disagree.
import type { BinaryOp, Expr, Node } from './ast.ts';

export const BINARY_LEVEL: Record<BinaryOp, number> = {
  else: 1, or: 2, and: 3, '==': 5, '!=': 5, '<': 5, '<=': 5, '>': 5, '>=': 5, '+': 6, '-': 6, '*': 7, of: 7, '/': 7, '%': 7,
};
export const NOT_LEVEL = 4;
export const COMPARE_LEVEL = 5;
export const MINUS_LEVEL = 8;
const ATOM = 9;

const level = (e: Expr): number =>
  e.kind === 'binary' ? BINARY_LEVEL[e.op] : e.kind === 'unary' ? (e.op === 'not' ? NOT_LEVEL : MINUS_LEVEL) : ATOM;

/** Places right behind an = that puts a value somewhere. */
const STORES = new Set<Node['kind']>(['var', 'const', 'prop', 'param', 'assign']);
/** Would a comparison with = show at the edge of this value? `won = lives = 0` reads as two of the same thing, so it gets brackets. */
function showsEquals(e: Expr): boolean {
  const inside = (slot: string, c: Expr): boolean => !c.paren && !needsParens(e, slot, c) && showsEquals(c);
  if (e.kind === 'binary') return e.op === '==' || inside('left', e.left) || inside('right', e.right);
  return e.kind === 'unary' && inside('value', e.value);
}

/** Does `child` need brackets when it sits in `slot` of `parent`? */
export function needsParens(parent: Node, slot: string, child: Expr): boolean {
  if (STORES.has(parent.kind)) return slot === 'value' && showsEquals(child);
  const c = level(child);
  switch (parent.kind) {
    case 'binary': {
      const p = BINARY_LEVEL[parent.op];
      return slot === 'left' && p !== COMPARE_LEVEL ? c < p : c <= p;
    }
    case 'unary': return parent.op === 'not' ? c < NOT_LEVEL : c <= MINUS_LEVEL;
    case 'member': return c < ATOM || child.kind === 'int' || child.kind === 'float';
    case 'method':
    case 'index': return slot === 'object' && (c < ATOM || (!('square' in parent && parent.square) && parent.kind === 'index' && child.kind === 'member') || child.kind === 'int' || child.kind === 'float');
    default: return false;
  }
}
