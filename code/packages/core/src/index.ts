// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The public surface of Recipe's core. No Node-only APIs anywhere below this file: it runs in browsers, VS Code and Electron.
import type { IrDocument, Script } from './ast.ts';
import { analyze, type Analysis, type SpanSource } from './checker.ts';
import type { Diagnostic } from './diagnostics.ts';
import { parse, type ParseOptions, type ParseResult } from './parse.ts';
import { printScript } from './printer.ts';

export * from './ast.ts';
export { analyze, closest, outline, type Outline, type Scripts, plainNumber, type Analysis, type FnInfo, type SpanSource, type SymbolInfo, type SymbolKind } from './checker.ts';
export { ALSO_CALLED, CONSTANTS, eventName, EVENTS, findEvent, findFunction, findMember, findMethod, joinsOf, startsWithFrom, takesSpeed, FUNCTIONS, MEMBERS, METHODS, signatureText, sigTypeText, type Builtin, type Holder, type Member, type SigParam, type SigType } from './builtins.ts';
export { decode, decodeValue, encode, isType, makeDocument, migrations, normalize, SCHEMA_URL } from './codec.ts';
export { applyFixes, hasErrors, makeDiagnostic, messageOf, renderDiagnostic, type Diagnostic, type Span, type TextEdit } from './diagnostics.ts';
export { Facts, isContainer, stripOptional, withoutBrackets, type FnNode, type OnNode } from './facts.ts';
export { contentHash, inspectGenerated, sealGenerated, type GeneratedInfo } from './generated.ts';
export { fromGraph, toGraph, GRAPH_FORMAT, GRAPH_VERSION, type Graph, type GraphNode, type GraphWire } from './graph.ts';
export { randomIds, seededRandom, type IdSource } from './ids.ts';
export { lex, type Token } from './lexer.ts';
export { parse, type ParseOptions, type ParseResult } from './parse.ts';
export { needsParens } from './precedence.ts';
export { printExpr, printType, quote } from './printer.ts';
export {
  ALSO_TYPES, ALSO_WORDS, ASSIGN_OPS, BINARY_OPS, childFields, children, HABIT_WORDS, ID_PATTERN, INT_PATTERN, isName, KEYWORDS, MAX_DEPTH, NUM_PATTERN, scalarFields, SIMPLE_TYPES, SPEC, UNARY_OPS, walk,
  type AnyNode, type Category, type ChildField, type Field, type NodeSpec, type ScalarField,
} from './spec.ts';
export { en, phrases, type MessageId, type MessageTable, type MessageText } from './strings/en.ts';
export { fits, isList, join, typeText, type Type } from './types.ts';
export { BUILDER_VERSION, RecipeBuildError, script, x, type BlockBuilder, type ExprInput, type ScriptBuilder, type TypeInput } from './builder.ts';

/** The version of the Recipe language and tools. */
export const RECIPE_VERSION = '0.6.0';

/** Writes a script as text. This is also the formatter: the same tree always gives the same text. */
export const print = (doc: IrDocument | Script): string => printScript('script' in doc ? doc.script : doc);

/** Formats text. Returns it unchanged when it has mistakes that make it unreadable. */
export function format(source: string): { text: string; diagnostics: Diagnostic[] } {
  const r = parse(source);
  return { text: r.complete ? print(r.doc) : source, diagnostics: r.diagnostics };
}

/** Reads and checks a script in one go. This is what `recipe check` and the editors use. */
export function check(source: string, opts: ParseOptions = {}): ParseResult & { analysis: Analysis } {
  const r = parse(source, opts);
  const spans: SpanSource = (id) => r.spans.get(id);
  const analysis = analyze(r.doc.script, spans, opts.scripts);
  // After a writing error, lines are missing from the tree; complaints about names and types would mostly be echoes of that.
  return { ...r, diagnostics: r.complete ? [...r.diagnostics, ...analysis.diagnostics] : r.diagnostics, analysis };
}
