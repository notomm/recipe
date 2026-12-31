// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The canonical Recipe tree. This is what *.recp.ir.json stores under "script".
// spec.ts describes the same shapes as data; the codec, the graph view, the JSON Schema and the fuzzers are driven by it.

/** A type as written in a script: `float`, `list of text`, `dictionary(text: int)`, `actor?`, or the name of an enum. */
export type TypeRef =
  | { t: 'float' | 'int' | 'bool' | 'text' | 'vec2' | 'vec3' | 'actor'; /** Another accepted spelling: decimal, whole. */ word?: string }
  | { t: 'list' | 'array'; item: TypeRef; /** Written list(int) instead of list of int. */ brackets?: true }
  | { t: 'dictionary'; key: TypeRef; value: TypeRef; /** Written dictionary(text: int) instead of dictionary of text to int. */ brackets?: true; /** The other accepted word: table. */ word?: string }
  | { t: 'optional'; of: TypeRef }
  | { t: 'enum'; name: string };

/**
 * Comments and blank lines. `lead` holds the lines above a node, in order: "" is a blank line, anything else is a comment
 * with its #. `trail` is the comment at the end of the node's own line.
 */
export interface Trivia {
  lead?: string[];
  trail?: string;
}

/**
 * Some keywords have a second accepted spelling (`break` for `stop`). `word` holds it when the author used one, so a script
 * keeps the words it was written with. The meaning is always the node's kind.
 */
interface Spelled { word?: string }

/** How the two ends of a range are written: 1 to 10 (nothing), (1, 10), or range(1, 10). Both ends always count. */
export type RangeForm = 'pair' | 'range';

interface Base extends Trivia {
  id: string;
}

/** Written with a : at the end of the line that opens the block, for those who like it. */
interface Opens { colon?: true }

/** Parts of a node that can hold lines (a block, or a bracket written one item per line): comments after the last one. */
interface Tail {
  tail?: string[];
}

/** An item list inside ( ). `multiline` keeps one item per line, which is also where items may carry comments. */
interface Items extends Tail {
  multiline?: true;
}
/** `words`: written with the joining words of the function instead of commas: 'joined' dist(a to b), 'from' dist(from a to b). */
interface Joined { words?: 'joined' | 'from'; /** Written go_to(foe at speed 4) instead of go_to(foe at 4). */ speed?: true }

export interface Script extends Base, Tail {
  kind: 'script';
  name: string;
  body: Decl[];
}

export interface ConstDecl extends Base { kind: 'const'; name: string; type?: TypeRef; value: Expr }
export interface PropDecl extends Base { kind: 'prop'; name: string; type?: TypeRef; value?: Expr; min?: Expr; max?: Expr; form?: RangeForm }
/** `bare`: made by its first use, speed = 5, without the word var. Inside a function it belongs to the whole function. */
export interface VarDecl extends Base { kind: 'var'; bare?: true; name: string; type?: TypeRef; value?: Expr }
export interface EnumDecl extends Base { kind: 'enum'; name: string; items: string[] }
export interface EventDecl extends Base { kind: 'event'; name: string; params: Param[] }
export interface FnDecl extends Base, Tail, Spelled, Opens { kind: 'fn'; name: string; params: Param[]; returns?: TypeRef; body: Stmt[] }
/**
 * A handler the engine calls: `on start`, `on tick(dt)`, `on press "jump"`. `args` names the values the event brings.
 * With `of`, it hears an event of another script: `on Coin.scored(points)`. One more name than the event has is the actor that sent it.
 */
export interface OnDecl extends Base, Tail, Opens { kind: 'on'; of?: string; event: string; filter?: string; args: string[]; body: Stmt[] }
export interface Param extends Base { kind: 'param'; name: string; type?: TypeRef; value?: Expr }
export type Decl = ConstDecl | PropDecl | VarDecl | EnumDecl | EventDecl | FnDecl | OnDecl;

export interface AssignStmt extends Base { kind: 'assign'; op: AssignOp; target: Expr; value: Expr }
export interface DoStmt extends Base { kind: 'do'; call: CallExpr | MethodExpr }
export interface IfStmt extends Base { kind: 'if'; branches: Branch[]; otherwise?: Otherwise }
export interface Branch extends Base, Tail, Opens { kind: 'branch'; cond: Expr; body: Stmt[] }
export interface Otherwise extends Base, Tail, Opens { kind: 'otherwise'; body: Stmt[] }
/** `for item in items`, `for item at i in items`, `for price at item in prices`. `names` holds the position or key first; `comma`: written for i, item in items. */
export interface EachStmt extends Base, Tail, Opens { kind: 'each'; names: string[]; comma?: true; source: Expr; body: Stmt[] }
/** `for i in 1 to 10 step 2`. Both ends are included. */
export interface RangeStmt extends Base, Tail, Opens { kind: 'range'; name: string; from: Expr; to: Expr; step?: Expr; form?: RangeForm; /** Written `by` instead of `step`. */ by?: true; body: Stmt[] }
export interface RepeatStmt extends Base, Tail, Opens { kind: 'repeat'; count: Expr; /** Written repeat 3 times. */ times?: true; body: Stmt[] }
export interface WhileStmt extends Base, Tail, Opens { kind: 'while'; cond: Expr; body: Stmt[] }
export interface StopStmt extends Base, Spelled { kind: 'stop' }
export interface SkipStmt extends Base, Spelled { kind: 'skip' }
export interface ReturnStmt extends Base, Spelled { kind: 'return'; value?: Expr }
export interface EmitStmt extends Base, Items { kind: 'emit'; event: string; args: Expr[] }
export interface MatchStmt extends Base, Tail, Opens { kind: 'match'; subject: Expr; cases: Case[]; otherwise?: Otherwise }
export interface Case extends Base, Tail, Opens { kind: 'case'; /** Set when written with the word case in front. */ word?: string; values: Expr[]; body: Stmt[] }
export type Stmt =
  | VarDecl | AssignStmt | DoStmt | IfStmt | EachStmt | RangeStmt | RepeatStmt | WhileStmt
  | StopStmt | SkipStmt | ReturnStmt | EmitStmt | MatchStmt;

export type AssignOp = '=' | '+=' | '-=' | '*=' | '/=';
/** `of` multiplies: 20% of max_hp. */
export type BinaryOp = 'of' | 'else' | 'or' | 'and' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | '/' | '%';
export type UnaryOp = '-' | 'not';

/** `paren` marks brackets the author wrote although the grouping does not need them, so formatting keeps them. */
interface ExprBase extends Base {
  paren?: true;
}
/** `value` is the number exactly as written ("5", "1_000", "0.50", "20%"). */
export interface IntExpr extends ExprBase { kind: 'int'; value: string }
export interface NumExpr extends ExprBase { kind: 'float'; value: string }
export interface TextExpr extends ExprBase { kind: 'text'; value: string }
/** Text with values in it: "Score: {score}". Parts are text nodes and expressions; two text nodes never touch. */
export interface InterpExpr extends ExprBase { kind: 'interp'; parts: Expr[] }
export interface BoolExpr extends ExprBase { kind: 'bool'; value: boolean }
export interface NoneExpr extends ExprBase, Spelled { kind: 'none' }
export interface SelfExpr extends ExprBase { kind: 'self' }
export interface RefExpr extends ExprBase { kind: 'ref'; name: string }
export interface ListExpr extends ExprBase, Items { kind: 'list'; /** An array, which counts from 0: written array(1, 2) or [1, 2]. */ array?: 'word' | 'square'; items: Expr[] }
export interface DictionaryExpr extends ExprBase, Items, Spelled { kind: 'dictionary'; items: Pair[] }
export interface Pair extends Base { kind: 'pair'; key: Expr; value: Expr }
export interface CallExpr extends ExprBase, Items, Joined { kind: 'call'; name: string; args: Expr[] }
export interface MethodExpr extends ExprBase, Items, Joined { kind: 'method'; object: Expr; name: string; args: Expr[] }
export interface MemberExpr extends ExprBase { kind: 'member'; object: Expr; name: string }
/** An item: round brackets for lists, bag(1), square ones for arrays, row[0]. */
export interface IndexExpr extends ExprBase { kind: 'index'; square?: true; object: Expr; index: Expr }
export interface UnaryExpr extends ExprBase { kind: 'unary'; op: UnaryOp; value: Expr }
export interface BinaryExpr extends ExprBase { kind: 'binary'; op: BinaryOp; left: Expr; right: Expr }
export type Expr =
  | IntExpr | NumExpr | TextExpr | InterpExpr | BoolExpr | NoneExpr | SelfExpr | RefExpr | ListExpr | DictionaryExpr
  | CallExpr | MethodExpr | MemberExpr | IndexExpr | UnaryExpr | BinaryExpr;

export type Node = Script | Decl | Param | Stmt | Branch | Otherwise | Case | Expr | Pair;
export type Kind = Node['kind'];
/** A node that has no ID yet. */
export type New<N> = N extends unknown ? Omit<N, 'id'> : never;

/** Where nodes sit in the visual view. Kept apart from the tree, so moving a node never touches the script. */
export interface NodeLayout { x: number; y: number; color?: string; collapsed?: true; note?: string }
export interface Frame { id: string; x: number; y: number; w: number; h: number; text: string; color?: string }
export interface Layout {
  nodes: Record<string, NodeLayout>;
  frames: Frame[];
  view?: { x: number; y: number; zoom: number };
}

export const IR_FORMAT = 'recipe-ir';
export const IR_VERSION = 1;

/** The contents of a *.recp.ir.json file. */
export interface IrDocument {
  format: typeof IR_FORMAT;
  version: typeof IR_VERSION;
  script: Script;
  layout: Layout;
}
