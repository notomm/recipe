// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Text to tokens. Never throws: anything it cannot read becomes a diagnostic and the scan goes on.
import { makeDiagnostic, type Diagnostic, type Span } from './diagnostics.ts';
import { ALSO_WORDS, HABIT_WORDS, KEYWORDS, MAX_DEPTH, NUM_PATTERN } from './spec.ts';

export type TokenKind = 'name' | 'word' | 'int' | 'float' | 'text' | 'op' | 'newline' | 'end';

/** A comment or blank line. `text` is "" for a blank line, else the comment with its #. `own` = alone on its line. */
export interface TriviaItem { text: string; col: number; own: boolean; span: Span }
export type TextPart = { text: string } | { tokens: Token[]; span: Span };

export interface Token {
  kind: TokenKind;
  /** The word, name, number or symbol. For text, the raw source. */
  value: string;
  span: Span;
  /** The word as written, when it is a second spelling: `break` for stop. */
  word?: string;
  /** On the first token of a line: how far it is indented (from 0). */
  indent?: number;
  /** On the first token of a line: what stands above it. Inside brackets: what stands before it. */
  before: TriviaItem[];
  /** On a newline: the comment that ends the line. */
  trail?: string;
  /** Inside brackets: this token is the first on its line. */
  wrapped?: boolean;
  parts?: TextPart[];
}

const OPERATORS = ['->', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '=', '<', '>', '+', '-', '*', '/', '%', '(', ')', '[', ']', ',', '.', ':', '?'];
/** Symbols from other languages and what Recipe writes instead. */
const HABIT_OPS: Record<string, string> = { '&&': 'and', '||': 'or', '!': 'not', '++': '+= 1', '--': '-= 1', '===': '=', '!==': '!=' };
const CLOSERS: Record<string, string> = { '(': ')', '[': ']' };
/** Words that only ever start a line. Seeing one at the start of a line means an open bracket was forgotten. */
const LINE_STARTERS = new Set(['script', 'const', 'prop', 'var', 'enum', 'event', 'func', 'on', 'if', 'elif', 'match', 'case', 'for', 'repeat', 'while', 'stop', 'skip', 'return', 'emit', 'fn', 'recp', 'break', 'continue', 'leave']);
export const TAB_WIDTH = 4;

export function lex(source: string): { tokens: Token[]; diagnostics: Diagnostic[] } {
  const lexer = new Lexer(source, 0, source.length, 1, 0);
  const tokens = lexer.run();
  return { tokens, diagnostics: lexer.diagnostics };
}

class Lexer {
  diagnostics: Diagnostic[] = [];
  private tokens: Token[] = [];
  private pos: number;
  private readonly src: string;
  private readonly end: number;
  private line: number;
  private lineStart: number;
  private before: TriviaItem[] = [];
  private open: Token[] = [];
  /** How many texts this one is inside of. */
  private readonly level: number;

  constructor(src: string, start: number, end: number, line: number, lineStart: number, level = 0) {
    this.src = src; this.pos = start; this.end = end; this.line = line; this.lineStart = lineStart; this.level = level;
  }

  run(): Token[] {
    if (this.level === 0 && this.src.charCodeAt(0) === 0xfeff) { this.pos = 1; this.lineStart = 1; }
    if (this.level > 0) { while (this.pos < this.end) { this.space(); if (this.pos < this.end) this.token(); } }
    else while (this.pos < this.end) this.readLine();
    this.closeAll();
    const span = this.spanFrom(this.pos);
    if (this.level === 0 && this.tokens.length && this.tokens.at(-1)!.kind !== 'newline') this.push('newline', '', span);
    this.tokens.push({ kind: 'end', value: '', span, before: this.takeBefore(), indent: 0 });
    return this.tokens;
  }

  private spanFrom(start: number): Span { return { start, end: this.pos, line: this.line, col: start - this.lineStart + 1 }; }
  private takeBefore(): TriviaItem[] { const b = this.before; this.before = []; return b; }
  private push(kind: TokenKind, value: string, span: Span, extra: Partial<Token> = {}): Token {
    const t: Token = { kind, value, span, before: kind === 'newline' ? [] : this.takeBefore(), ...extra };
    this.tokens.push(t);
    return t;
  }
  private report(id: Parameters<typeof makeDiagnostic>[0], args: Diagnostic['args'], span: Span, fixText?: string): void {
    this.diagnostics.push(makeDiagnostic(id, args, { span, ...(fixText === undefined ? {} : { fix: [{ start: span.start, end: span.end, text: fixText }] }) }));
  }
  private atLineEnd(): boolean { return this.pos >= this.end || this.src[this.pos] === '\n' || this.src[this.pos] === '\r'; }
  private space(): void { while (this.pos < this.end && ' \t\u00a0\f\v'.includes(this.src[this.pos]!)) this.pos++; }
  private eatNewline(): void {
    if (this.pos >= this.end) return;
    if (this.src[this.pos] === '\r' && this.src[this.pos + 1] === '\n') this.pos++;
    this.pos++;
    this.line++;
    this.lineStart = this.pos;
  }
  private comment(own: boolean, col: number): TriviaItem {
    const start = this.pos;
    while (!this.atLineEnd()) this.pos++;
    return { text: this.src.slice(start, this.pos).trimEnd(), col, own, span: this.spanFrom(start) };
  }

  /** One line of source: blank, comment, or code. */
  private readLine(): void {
    let col = 0;
    while (this.pos < this.end) {
      const c = this.src[this.pos]!;
      if (c === '\t') col += TAB_WIDTH - (col % TAB_WIDTH);
      else if (' \u00a0\f\v'.includes(c)) col++;
      else break;
      this.pos++;
    }
    if (this.atLineEnd()) { this.before.push({ text: '', col, own: true, span: this.spanFrom(this.pos) }); this.eatNewline(); return; }
    if (this.src[this.pos] === '#') { this.before.push(this.comment(true, col)); this.eatNewline(); return; }

    if (this.open.length && (this.startsStatement() || this.leavesBracket(col))) this.closeAll();
    const inside = this.open.length > 0;
    let first = true;
    while (!this.atLineEnd()) {
      const count = this.tokens.length;
      if (this.src[this.pos] === '#') {
        const c = this.comment(false, col);
        if (this.open.length) this.before.push(c);
        else { this.endLine(c.text); return void this.eatNewline(); }
        break;
      }
      this.token();
      const t = this.tokens[count];
      if (first && t) { first = false; if (inside) t.wrapped = true; else t.indent = col; }
      this.space();
    }
    if (!this.open.length) this.endLine();
    this.eatNewline();
  }
  private endLine(trail?: string): void {
    const last = this.tokens.at(-1);
    if (!last || last.kind === 'newline') { if (trail) this.before.push({ text: trail, col: 0, own: true, span: this.spanFrom(this.pos) }); return; }
    this.push('newline', '', this.spanFrom(this.pos), trail ? { trail } : {});
  }
  private startsStatement(): boolean {
    const m = /^[A-Za-z_0-9]+/.exec(this.src.slice(this.pos, this.pos + 12));
    return !!m && LINE_STARTERS.has(m[0]);
  }
  /** A new line that starts with a word, is not indented past the line of the bracket, and does not follow a comma or symbol. */
  private leavesBracket(col: number): boolean {
    const last = this.tokens.at(-1)!;
    if (!/[A-Za-z_]/.test(this.src[this.pos]!) || (last.kind === 'op' && last.value !== ')' && last.value !== ']') || last.kind === 'word') return false;
    let i = this.tokens.length - 1;
    while (i > 0 && this.tokens[i]!.indent === undefined) i--;
    return col <= (this.tokens[i]!.indent ?? 0);
  }
  /** Reports brackets that are still open, and closes them so the rest of the script can be read. */
  private closeAll(): void {
    if (!this.open.length) return;
    for (const t of this.open.reverse()) {
      this.report('R1007', { open: t.value, close: CLOSERS[t.value]! }, t.span);
      const before = this.before; this.before = [];
      this.push('op', CLOSERS[t.value]!, { ...t.span });
      this.before = before;
    }
    this.open = [];
    if (this.level === 0) this.push('newline', '', this.spanFrom(this.pos));
  }

  private token(): void {
    const c = this.src[this.pos]!, start = this.pos;
    if (/[A-Za-z_]/.test(c)) return this.word(start);
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(this.src[this.pos + 1] ?? '') && !this.afterValue())) return this.number(start);
    if (c === '"' || c === "'") return this.text(start, c);

    for (const len of [3, 2, 1]) {
      const s = this.src.slice(start, start + len);
      if (s.length < len) continue;
      const habit = Object.hasOwn(HABIT_OPS, s) ? HABIT_OPS[s] : undefined;
      if (habit) {
        // "a - -b" is written with a space; "--" is the decrement of other languages.
        this.pos += len;
        const span = this.spanFrom(start);
        this.report('R1012', { found: s, want: habit }, span, s === '!' || /^[&|]/.test(s) ? ` ${habit} ` : s.length === 2 ? ` ${habit}` : habit);
        const [v, one] = habit.split(' ');
        this.push(/[a-z]/.test(v!) ? 'word' : 'op', v!, span);
        if (one) this.push('int', one, span);
        return;
      }
      if (len < 3 && OPERATORS.includes(s)) {
        this.pos += len;
        const t = this.push('op', s, this.spanFrom(start));
        if (s === '(' || s === '[') this.open.push(t);
        else if (s === ')' || s === ']') {
          const o = this.open.at(-1);
          if (o && CLOSERS[o.value] === s) this.open.pop();
          else { this.tokens.pop(); this.before = t.before; this.report('R1011', { found: s }, t.span, ''); }
        }
        return;
      }
    }
    if (c === ';') { this.pos++; this.report('R1011', { found: ';' }, this.spanFrom(start), ''); return; }
    // Anything else: skip it whole (a pair of surrogates is one character).
    this.pos += this.src.codePointAt(start)! > 0xffff ? 2 : 1;
    this.report('R1001', { char: this.src.slice(start, this.pos) }, this.spanFrom(start));
  }
  private afterValue(): boolean {
    const t = this.tokens.at(-1);
    return !!t && t.span.end === this.pos && (t.kind === 'name' || t.value === ')' || t.value === ']' || t.kind === 'word');
  }

  private word(start: number): void {
    while (this.pos < this.end && /[A-Za-z0-9_]/.test(this.src[this.pos]!)) this.pos++;
    const v = this.src.slice(start, this.pos), span = this.spanFrom(start);
    const habit = Object.hasOwn(HABIT_WORDS, v) ? HABIT_WORDS[v] : undefined;
    if (habit && this.src[start - 1] !== '.') {
      this.report('R1012', { found: v, want: habit }, span, habit);
      this.push('word', habit, span);
    } else if (Object.hasOwn(ALSO_WORDS, v) && this.src[start - 1] !== '.') this.push('word', ALSO_WORDS[v]!, span, { word: v });
    else this.push(KEYWORDS.has(v) ? 'word' : 'name', v, span);
  }

  private number(start: number): void {
    const m = /^[0-9_]*(\.(?![A-Za-z_])[0-9_]*)?/.exec(this.src.slice(start, Math.min(this.end, start + 400)))!;
    this.pos += m[0].length;
    if (this.isPercent()) { this.pos++; const v = `${m[0]}%`; if (NUM_PATTERN.test(v)) { this.push('float', v, this.spanFrom(start)); return; } this.pos--; }
    const raw = m[0], span = this.spanFrom(start);
    if (/^[0-9](_?[0-9])*$/.test(raw)) { this.push('int', raw, span); return; }
    if (/^[0-9](_?[0-9])*\.[0-9](_?[0-9])*$/.test(raw)) { this.push('float', raw, span); return; }
    const parts = raw.split('.').map((p) => p.replace(/_+/g, '_').replace(/^_|_$/g, '') || '0');
    const fixed = parts.join('.');
    this.report('R1003', { found: raw }, span, fixed);
    this.push(parts.length > 1 ? 'float' : 'int', fixed, span);
  }

  /** 20% is a percentage when no value follows; 20 % 3 and 20%3 are remainders. */
  private isPercent(): boolean {
    if (this.src[this.pos] !== '%' || this.pos >= this.end) return false;
    const rest = /^[ \t]*(.?)(\w*)/.exec(this.src.slice(this.pos + 1, Math.min(this.end, this.pos + 40)))!;
    if (this.src[this.pos + 1] === '=') return false;
    if (/[A-Za-z_]/.test(rest[1]!)) return /^(of|to|by|at|from|in|around|step|and|or|else|times)$/.test(rest[1]! + rest[2]!);
    return !/[0-9(["'.]/.test(rest[1] || ' ');
  }

  private text(start: number, quote: string): void {
    const startLine = this.line;
    this.pos++;
    const parts: TextPart[] = [];
    const closers: string[] = [];
    let plain = '', closed = false;
    const flush = (): void => { if (plain) { parts.push({ text: plain }); plain = ''; } };
    while (!this.atLineEnd()) {
      const c = this.src[this.pos]!;
      if (c === quote) { this.pos++; closed = true; break; }
      if (c === '\\') { plain += this.escape(); continue; }
      if (c === '{') {
        const from = this.pos + 1, to = this.closingBrace(from);
        if (to < 0) { this.pos++; this.report('R1007', { open: '{', close: '}' }, this.spanFrom(from - 1)); continue; }
        if (this.level >= MAX_DEPTH) { this.pos = to + 1; this.report('R1023', { max: MAX_DEPTH }, this.spanFrom(from - 1)); continue; }
        const sub = new Lexer(this.src, from, to, startLine, this.lineStart, this.level + 1);
        const tokens = sub.run();
        this.diagnostics.push(...sub.diagnostics);
        this.pos = to + 1;
        const span = this.spanFrom(from - 1);
        if (tokens.length === 1) this.report('R1026', {}, span);
        else { flush(); parts.push({ tokens, span }); }
        continue;
      }
      plain += c;
      this.pos++;
    }
    flush();
    const span = this.spanFrom(start);
    if (!closed) {
      this.report('R1002', {}, span);
      for (const t of this.open.splice(0).reverse()) closers.push(CLOSERS[t.value]!); // the text swallowed them: not a second mistake
    }
    else if (quote === "'") {
      const inner = this.src.slice(start + 1, this.pos - 1);
      this.report('R1012', { found: "' '", want: '" "' }, span, `"${inner.replace(/(?<!\\)"/g, '\\"').replaceAll("\\'", "'")}"`);
    }
    this.push('text', this.src.slice(start, this.pos), span, { parts });
    for (const c of closers) this.push('op', c, this.spanFrom(this.pos));
  }
  private escape(): string {
    const start = this.pos;
    const c = this.src[this.pos + 1] ?? '';
    const simple: Record<string, string> = { n: '\n', t: '\t', '"': '"', "'": "'", '\\': '\\', '{': '{', '}': '}' };
    if (this.pos + 1 < this.end && Object.hasOwn(simple, c)) { this.pos += 2; return simple[c]!; }
    const u = /^\\u\{([0-9a-fA-F]{1,6})\}/.exec(this.src.slice(start, start + 12));
    if (u && parseInt(u[1]!, 16) <= 0x10ffff) { this.pos += u[0].length; return String.fromCodePoint(parseInt(u[1]!, 16)); }
    this.pos++;
    this.report('R1004', { found: c === '\n' || c === '\r' ? '' : c }, this.spanFrom(start), '\\\\');
    return '\\';
  }
  /** The } that ends a value inside text, skipping brackets and text inside it. -1 when the line ends first. */
  private closingBrace(from: number): number {
    let depth = 0;
    const quotes: number[] = []; // depth at which each open inner text started
    for (let i = from; i < this.end; i++) {
      const c = this.src[i]!;
      if (c === '\n' || c === '\r') return -1;
      const inText = quotes.length > 0 && quotes.at(-1) === depth;
      if (inText && c === '\\') i++;
      else if (c === '"') { if (inText) quotes.pop(); else quotes.push(depth); }
      else if (c === '{') depth++;
      else if (c === '}') { if (depth === 0) return quotes.length ? -1 : i; depth--; }
    }
    return -1;
  }
}
