// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { check, walk, type Analysis, type Diagnostic, type IrDocument, type Node, type ParseResult, type Scripts, type Span } from '@kitchen-suite/recipe-core';

/** A script as text, read and checked. Everything an editor shows comes from one of these. */
export interface State {
  source: string;
  doc: IrDocument;
  /** False while the text has writing mistakes. The tree is then missing lines, so an editor keeps showing the last whole one. */
  complete: boolean;
  diagnostics: Diagnostic[];
  spans: ParseResult['spans'];
  analysis: Analysis;
}
export function read(source: string, opts: { previous?: IrDocument; scripts?: Scripts } = {}): State {
  return { source, ...check(source, opts) };
}

export const spanOf = (s: State, n: Node): Span => s.spans.get(n.id)?.span ?? { start: 0, end: 0, line: 1, col: 1 };
export const textOf = (s: State, n: Node): string => { const { start, end } = spanOf(s, n); return s.source.slice(start, end); };
export function nodeOf(s: State, id: string): Node | undefined {
  let hit: Node | undefined;
  walk(s.doc.script, (n) => { if (n.id === id) hit = n; });
  return hit;
}
/** Line of a position, from 0. */
export const lineAt = (source: string, pos: number): number => source.slice(0, pos).split('\n').length - 1;
