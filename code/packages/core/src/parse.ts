// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import type { IrDocument } from './ast.ts';
import { makeDocument } from './codec.ts';
import type { Scripts } from './checker.ts';
import { hasErrors, type Diagnostic } from './diagnostics.ts';
import { randomIds, type IdSource } from './ids.ts';
import { parseTree, type NodeSpans } from './parser.ts';
import { keepIds } from './reconcile.ts';

export interface ParseOptions {
  /** The document as it was before this edit (its sidecar). Nodes that are still there keep their IDs and positions. */
  previous?: IrDocument;
  ids?: IdSource;
  /** The other scripts of the project, to check `on Coin.scored(points)`. Only `check` looks at it. */
  scripts?: Scripts;
}
export interface ParseResult {
  /** Always a usable tree. With errors in `diagnostics` it may be missing the lines that could not be read: never save it then. */
  doc: IrDocument;
  /** No writing errors, so the tree holds everything the text says. */
  complete: boolean;
  diagnostics: Diagnostic[];
  spans: Map<string, NodeSpans>;
}

/** Reads the text of a .recp file. */
export function parse(source: string, opts: ParseOptions = {}): ParseResult {
  const { script, diagnostics, spans } = parseTree(source, opts.ids ?? randomIds());
  if (opts.previous) keepIds(opts.previous.script, script);
  return {
    doc: makeDocument(script, opts.previous?.layout), complete: !hasErrors(diagnostics), diagnostics,
    spans: new Map([...spans].map(([n, s]) => [n.id, s])),
  };
}
