// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { en, phrases, type MessageId, type MessageTable, type MessageText } from './strings/en.ts';

/** Positions count UTF-16 units from 0, like JavaScript strings. `line` and `col` count from 1, like editors. */
export interface Span { start: number; end: number; line: number; col: number }
export interface TextEdit { start: number; end: number; text: string }

export interface Diagnostic {
  id: MessageId;
  severity: 'error' | 'warning';
  /** The values for the {holes} of the message. */
  args: Record<string, string | number>;
  /** Where in the text, when the problem comes from (or can be traced to) a .recp file. */
  span?: Span;
  /** Which node, when there is one. */
  node?: string;
  /** Edits that solve the problem. */
  fix?: TextEdit[];
}

export function makeDiagnostic(id: MessageId, args: Diagnostic['args'] = {}, rest: Partial<Diagnostic> = {}): Diagnostic {
  return { id, severity: id.startsWith('R4') ? 'warning' : 'error', args, ...rest };
}

/** Fills in a message. "{{" and "}}" are plain brackets. */
function fill(template: string, args: Diagnostic['args']): string {
  return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (m, key?: string) => (key ? String(args[key] ?? `{${key}}`) : m[0]!));
}

function phrase(v: string | number, table: MessageTable): string | number {
  const p = typeof v === 'string' && v.startsWith('@') ? phrases.find((x) => x === v.slice(1)) : undefined;
  return p === undefined ? v : (table.phrases?.[p] ?? p);
}

export function messageOf(d: Diagnostic, table: MessageTable = {}): { text: string; help?: string } {
  const m: MessageText = table[d.id] ?? en[d.id];
  const args = Object.fromEntries(Object.entries(d.args).map(([k, v]) => [k, phrase(v, table)]));
  return m.help ? { text: fill(m.text, args), help: fill(m.help, args) } : { text: fill(m.text, args) };
}

/** One diagnostic for a terminal, with the line it is about when the source is given. */
export function renderDiagnostic(d: Diagnostic, opts: { file?: string; source?: string; table?: MessageTable } = {}): string {
  const { text, help } = messageOf(d, opts.table);
  const where = [opts.file, d.span && `${d.span.line}:${d.span.col}`].filter(Boolean).join(':');
  const lines = [`${where ? `${where} ` : ''}${d.severity} ${d.id}: ${text}${d.node ? ` [${d.node}]` : ''}`];
  if (d.span && opts.source !== undefined) {
    const from = opts.source.lastIndexOf('\n', d.span.start - 1) + 1;
    const nl = opts.source.indexOf('\n', d.span.start);
    const line = opts.source.slice(from, nl < 0 ? undefined : nl).replace(/\r$/, '');
    const width = Math.max(1, Math.min(d.span.end - d.span.start, line.length - (d.span.start - from)));
    lines.push(`    ${line.replaceAll('\t', ' ')}`, `    ${' '.repeat(d.span.start - from)}${'^'.repeat(width)}`);
  }
  if (help) lines.push(`    ${help}`);
  return lines.join('\n');
}

export const hasErrors = (ds: Diagnostic[]): boolean => ds.some((d) => d.severity === 'error');

/** Applies the fixes of some diagnostics. A fix that overlaps one already applied is left out. */
export function applyFixes(source: string, ds: Diagnostic[]): string {
  const edits = ds.flatMap((d) => d.fix ?? []).sort((a, b) => a.start - b.start || a.end - b.end);
  let out = '', at = 0;
  for (const e of edits) {
    if (e.start < at) continue;
    out += source.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + source.slice(at);
}
