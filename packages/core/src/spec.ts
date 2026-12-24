// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Every node kind, described as data. One table drives the IR validator, the JSON Schema, the graph view, ID matching
// and the random-tree tests, so a new construct cannot be added to one of them and forgotten in another.
import type { Kind, Node } from './ast.ts';

export type Category = 'script' | 'decl' | 'stmt' | 'expr' | 'param' | 'branch' | 'otherwise' | 'case' | 'pair';

/** A plain value stored in the node. */
export type ScalarType = 'flag' | 'choice' | 'name' | 'names' | 'names1' | 'string' | 'bool' | 'int-text' | 'float-text' | 'type' | 'assign-op' | 'binary-op' | 'unary-op';
export interface ScalarField { name: string; scalar: ScalarType; optional?: true; /** For 'choice': the values it can have. */ choices?: readonly string[] }

/** A child node ('one') or an ordered list of them ('many'). `flow` lists run in order: they are the exec wires of the graph. */
export interface ChildField { name: string; child: Category; many?: true; optional?: true; min?: number; flow?: true }
export type Field = ScalarField | ChildField;

export interface NodeSpec {
  /** Where the node may appear. `var` is both a declaration and a statement. */
  is: Category[];
  fields: Field[];
  /** May carry comments: lead/trail always, for expressions only as an item of a multi-line bracket. */
  trivia?: true;
  /** Can hold comments after its last line. */
  tail?: true;
  /** Has an item list that may be written one per line. */
  items?: string;
  /** Short title for the visual node. */
  title: string;
}

const s = (name: string, scalar: ScalarType, optional?: true): ScalarField => (optional ? { name, scalar, optional } : { name, scalar });
const flag = (name: string): ScalarField => ({ name, scalar: 'flag', optional: true });
const choice = (name: string, ...choices: string[]): ScalarField => ({ name, scalar: 'choice', optional: true, choices });
const one = (name: string, child: Category = 'expr'): ChildField => ({ name, child });
const opt = (name: string, child: Category = 'expr'): ChildField => ({ name, child, optional: true });
const many = (name: string, child: Category = 'expr', min = 0): ChildField => (min ? { name, child, many: true, min } : { name, child, many: true });
const block = (name = 'body', child: Category = 'stmt'): ChildField => ({ name, child, many: true, flow: true });

export const SPEC: Record<Kind, NodeSpec> = {
  script: { is: ['script'], title: 'Script', trivia: true, tail: true, fields: [s('name', 'name'), { name: 'body', child: 'decl', many: true }] },

  const: { is: ['decl'], title: 'Constant', trivia: true, fields: [s('name', 'name'), s('type', 'type', true), one('value')] },
  prop: { is: ['decl'], title: 'Property', trivia: true, fields: [s('name', 'name'), s('type', 'type', true), opt('value'), choice('form', 'pair', 'range'), opt('min'), opt('max')] },
  var: { is: ['decl', 'stmt'], title: 'Variable', trivia: true, fields: [flag('bare'), s('name', 'name'), s('type', 'type', true), opt('value')] },
  enum: { is: ['decl'], title: 'Enum', trivia: true, fields: [s('name', 'name'), s('items', 'names1')] },
  event: { is: ['decl'], title: 'Event', trivia: true, fields: [s('name', 'name'), many('params', 'param')] },
  fn: { is: ['decl'], title: 'Function', trivia: true, tail: true, fields: [choice('word', 'fn', 'recp'), flag('colon'), s('name', 'name'), many('params', 'param'), s('returns', 'type', true), block()] },
  on: { is: ['decl'], title: 'On event', trivia: true, tail: true, fields: [flag('colon'), s('of', 'name', true), s('event', 'name'), s('filter', 'string', true), s('args', 'names'), block()] },
  param: { is: ['param'], title: 'Input', fields: [s('name', 'name'), s('type', 'type', true), opt('value')] },

  assign: { is: ['stmt'], title: 'Set', trivia: true, fields: [s('op', 'assign-op'), one('target'), one('value')] },
  do: { is: ['stmt'], title: 'Do', trivia: true, fields: [one('call')] },
  if: { is: ['stmt'], title: 'If', trivia: true, fields: [many('branches', 'branch', 1), opt('otherwise', 'otherwise')] },
  branch: { is: ['branch'], title: 'When', trivia: true, tail: true, fields: [flag('colon'), one('cond'), block()] },
  otherwise: { is: ['otherwise'], title: 'Else', trivia: true, tail: true, fields: [flag('colon'), block()] },
  each: { is: ['stmt'], title: 'For each', trivia: true, tail: true, fields: [flag('colon'), s('names', 'names1'), flag('comma'), one('source'), block()] },
  range: { is: ['stmt'], title: 'Count', trivia: true, tail: true, fields: [flag('colon'), s('name', 'name'), choice('form', 'pair', 'range'), flag('by'), one('from'), one('to'), opt('step'), block()] },
  repeat: { is: ['stmt'], title: 'Repeat', trivia: true, tail: true, fields: [flag('colon'), one('count'), flag('times'), block()] },
  while: { is: ['stmt'], title: 'While', trivia: true, tail: true, fields: [flag('colon'), one('cond'), block()] },
  stop: { is: ['stmt'], title: 'Stop loop', trivia: true, fields: [choice('word', 'break')] },
  skip: { is: ['stmt'], title: 'Skip to next', trivia: true, fields: [choice('word', 'continue')] },
  return: { is: ['stmt'], title: 'Return', trivia: true, fields: [choice('word', 'leave'), opt('value')] },
  emit: { is: ['stmt'], title: 'Emit', trivia: true, tail: true, items: 'args', fields: [s('event', 'name'), many('args')] },
  match: { is: ['stmt'], title: 'Match', trivia: true, tail: true, fields: [flag('colon'), one('subject'), many('cases', 'case'), opt('otherwise', 'otherwise')] },
  case: { is: ['case'], title: 'Case', trivia: true, tail: true, fields: [choice('word', 'case'), flag('colon'), many('values', 'expr', 1), block()] },

  int: { is: ['expr'], title: 'Whole number', trivia: true, fields: [s('value', 'int-text')] },
  float: { is: ['expr'], title: 'Number', trivia: true, fields: [s('value', 'float-text')] },
  text: { is: ['expr'], title: 'Text', trivia: true, fields: [s('value', 'string')] },
  interp: { is: ['expr'], title: 'Text with values', trivia: true, fields: [many('parts', 'expr', 1)] },
  bool: { is: ['expr'], title: 'True or false', trivia: true, fields: [s('value', 'bool')] },
  none: { is: ['expr'], title: 'None', trivia: true, fields: [choice('word', 'null')] },
  self: { is: ['expr'], title: 'Self', trivia: true, fields: [] },
  ref: { is: ['expr'], title: 'Get', trivia: true, fields: [s('name', 'name')] },
  list: { is: ['expr'], title: 'List', trivia: true, tail: true, items: 'items', fields: [choice('array', 'word', 'square'), many('items')] },
  dictionary: { is: ['expr'], title: 'Dictionary', trivia: true, tail: true, items: 'items', fields: [choice('word', 'table'), many('items', 'pair')] },
  pair: { is: ['pair'], title: 'Entry', trivia: true, fields: [one('key'), one('value')] },
  call: { is: ['expr'], title: 'Call', trivia: true, tail: true, items: 'args', fields: [s('name', 'name'), choice('words', 'joined', 'from'), flag('speed'), many('args')] },
  method: { is: ['expr'], title: 'Call on', trivia: true, tail: true, items: 'args', fields: [one('object'), s('name', 'name'), choice('words', 'joined', 'from'), flag('speed'), many('args')] },
  member: { is: ['expr'], title: 'Part of', trivia: true, fields: [one('object'), s('name', 'name')] },
  index: { is: ['expr'], title: 'Item at', trivia: true, fields: [flag('square'), one('object'), one('index')] },
  unary: { is: ['expr'], title: 'Not / minus', trivia: true, fields: [s('op', 'unary-op'), one('value')] },
  binary: { is: ['expr'], title: 'Operator', trivia: true, fields: [s('op', 'binary-op'), one('left'), one('right')] },
};

export const ASSIGN_OPS = ['=', '+=', '-=', '*=', '/='] as const;
export const BINARY_OPS = ['of', 'else', 'or', 'and', '==', '!=', '<', '<=', '>', '>=', '+', '-', '*', '/', '%'] as const;
export const UNARY_OPS = ['-', 'not'] as const;
export const SIMPLE_TYPES = ['float', 'int', 'bool', 'text', 'vec2', 'vec3', 'actor'] as const;

/** Words with a fixed meaning. They cannot be used as names. */
export const KEYWORDS = new Set([
  'script', 'const', 'prop', 'var', 'enum', 'event', 'func', 'on',
  'if', 'elif', 'else', 'match', 'case', 'for', 'in', 'to', 'step', 'repeat', 'while', 'stop', 'skip', 'return', 'emit',
  'and', 'or', 'not', 'true', 'false', 'none', 'self', 'list', 'array', 'dictionary', 'of',
]);

/** Second accepted spellings of keywords. They stay as the author wrote them. */
export const ALSO_WORDS: Record<string, string> = { fn: 'func', recp: 'func', break: 'stop', continue: 'skip', leave: 'return', null: 'none', table: 'dictionary' };
/** Second accepted spellings of types. */
export const ALSO_TYPES: Record<string, 'float' | 'int'> = { decimal: 'float', whole: 'int' };

/** Words from other languages that learners type by habit, and the Recipe word for each. Also reserved. */
export const HABIT_WORDS: Record<string, string> = {
  let: 'var', function: 'func', def: 'func', elseif: 'elif', switch: 'match',
  nil: 'none', nullptr: 'none', this: 'self', True: 'true', False: 'false', None: 'none', foreach: 'for', signal: 'event', dict: 'dictionary',
};

export const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const INT_PATTERN = /^[0-9](_?[0-9])*$/;
export const NUM_PATTERN = /^[0-9](_?[0-9])*(\.[0-9](_?[0-9])*%?|%)$/;
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const isName = (v: unknown): v is string =>
  typeof v === 'string' && NAME_PATTERN.test(v) && !KEYWORDS.has(v) && !Object.hasOwn(ALSO_WORDS, v) && !Object.hasOwn(HABIT_WORDS, v);

/** How deep a script may nest. Far beyond real code; it keeps hostile input from exhausting the stack. */
export const MAX_DEPTH = 200;

/** A node seen through the table instead of through its TypeScript type. */
export interface AnyNode { id: string; kind: Kind; [field: string]: unknown }
export const loose = (n: Node): AnyNode => n as unknown as AnyNode;

export const childFields = (kind: Kind): ChildField[] => SPEC[kind].fields.filter((f): f is ChildField => 'child' in f);
export const scalarFields = (kind: Kind): ScalarField[] => SPEC[kind].fields.filter((f): f is ScalarField => 'scalar' in f);

/** The children of a node in source order. */
export function children(node: Node): Node[] {
  const out: Node[] = [];
  for (const f of childFields(node.kind)) {
    const v = loose(node)[f.name];
    if (Array.isArray(v)) out.push(...(v as Node[]));
    else if (v) out.push(v as Node);
  }
  return out;
}

/** Visits a node and everything under it, parents first. */
export function walk(node: Node, visit: (n: Node, parent: Node | null) => void, parent: Node | null = null): void {
  visit(node, parent);
  for (const c of children(node)) walk(c, visit, node);
}
