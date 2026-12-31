// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The Recipe language server: mistakes, suggestions, help and formatting for any editor that speaks the protocol.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { format, messageOf, outline, parse, type Outline } from '@kitchen-suite/recipe-core';
import { callHelp, choicesAt, definitionAt, hoverAt, newLine, pieces, read, tooDeep, viewOf, type ChoiceKind, type State, type Tint } from '@kitchen-suite/recipe-language';
import {
  CodeActionKind, CompletionItemKind, createConnection, DiagnosticSeverity, DiagnosticTag, DidChangeWatchedFilesNotification, InsertTextFormat, ProposedFeatures, SymbolKind, TextDocuments, TextDocumentSyncKind, TextEdit,
  type CodeAction, type Connection, type Diagnostic, type DocumentSymbol, type Range,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';

const KINDS: Record<ChoiceKind, CompletionItemKind> = { word: CompletionItemKind.Keyword, function: CompletionItemKind.Function, variable: CompletionItemKind.Variable, constant: CompletionItemKind.Constant, type: CompletionItemKind.Class, event: CompletionItemKind.Event, member: CompletionItemKind.Field, line: CompletionItemKind.Snippet };
/** The colours of the text, in the words of the protocol. */
const TOKENS = ['comment', 'string', 'number', 'function', 'type', 'property', 'keyword'];
const TOKEN: Partial<Record<Tint, number>> = { com: 0, str: 1, num: 2, fun: 3, typ: 4, mem: 5, dec: 6, ctl: 6 };
const SKIP = new Set(['node_modules', 'dist', '.git', '.godot', 'Intermediate', 'Binaries', 'Saved', 'DerivedDataCache']);

export function serve(connection: Connection): void {
  /** When each text was changed last, to tell typing from Ctrl+Space: an editor asks in the same words for both. */
  const typedAt = new Map<string, number>();
  const documents = new TextDocuments(TextDocument), states = new Map<string, State>(), files = new Map<string, Outline>();
  let roots: string[] = [], canWatch = false;

  // ---------------------------------------------------------------- the project
  const outlineOf = (text: string): Outline => outline(parse(text).doc.script);
  function find(dir: string, depth = 0): void {
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP.has(e.name) && depth < 12) find(join(dir, e.name), depth + 1); } else if (e.name.endsWith('.recp')) load(pathToFileURL(join(dir, e.name)).href);
    }
  }
  function load(uri: string): void { try { files.set(uri, outlineOf(readFileSync(fileURLToPath(uri), 'utf8'))); } catch { files.delete(uri); } }
  const scripts = (): Map<string, Outline> => new Map([...files.values()].map((o) => [o.name, o]));

  /** What is known about a text right now. */
  function stateOf(uri: string): State | null {
    const d = documents.get(uri); if (!d) return null;
    const source = d.getText(), old = states.get(uri);
    if (old && old.source === source) return old;
    // A document with \r\n has the same positions, because the compiler counts them as they are.
    const s = read(source, { scripts: scripts(), ...(old ? { previous: old.doc } : {}) });
    states.set(uri, s);
    return s;
  }
  /** The last text without writing mistakes, for names; suggestions are wanted while a line is half done. */
  const whole = new Map<string, State>();
  const known = (uri: string): State | null => { const s = stateOf(uri); if (s?.complete) whole.set(uri, s); return s?.complete ? s : whole.get(uri) ?? s; };

  const rangeOf = (d: TextDocument, start: number, end: number): Range => ({ start: d.positionAt(start), end: d.positionAt(end) });
  function report(uri: string): void {
    const d = documents.get(uri), s = stateOf(uri); if (!d || !s) return;
    if (s.complete) whole.set(uri, s);
    const diagnostics = s.diagnostics.map((x): Diagnostic => {
      const m = messageOf(x);
      return { range: rangeOf(d, x.span?.start ?? 0, Math.max(x.span?.end ?? 0, (x.span?.start ?? 0) + 1)), severity: x.severity === 'error' ? DiagnosticSeverity.Error : x.id === 'R4003' ? DiagnosticSeverity.Hint : DiagnosticSeverity.Warning, ...(x.id === 'R4003' ? { tags: [DiagnosticTag.Unnecessary] } : {}), code: x.id, source: 'Recipe', message: `${m.text}${m.help ? ` ${m.help}` : ''}` };
    });
    void connection.sendDiagnostics({ uri, diagnostics });
  }
  const again = (): void => { states.clear(); for (const d of documents.all()) report(d.uri); };

  connection.onInitialize((p) => {
    roots = (p.workspaceFolders ?? []).map((f) => f.uri).filter((u) => u.startsWith('file:')).map((u) => fileURLToPath(u));
    canWatch = !!p.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration;
    return { serverInfo: { name: 'Recipe' }, capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental, completionProvider: { triggerCharacters: ['.', ' ', ':', '>'] }, hoverProvider: true, definitionProvider: true, documentFormattingProvider: true, documentSymbolProvider: true,
      signatureHelpProvider: { triggerCharacters: ['(', ',', ' '] }, codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix] }, semanticTokensProvider: { legend: { tokenTypes: TOKENS, tokenModifiers: [] }, full: true },
      documentOnTypeFormattingProvider: { firstTriggerCharacter: '\n', moreTriggerCharacter: ['e', 'f'] },
    } };
  });
  connection.onInitialized(() => {
    for (const r of roots) find(r);
    if (canWatch) void connection.client.register(DidChangeWatchedFilesNotification.type, { watchers: [{ globPattern: '**/*.recp' }] });
    again();
  });
  connection.onDidChangeWatchedFiles((p) => { for (const c of p.changes) if (!documents.get(c.uri)) load(c.uri); again(); });

  documents.onDidOpen(({ document: d }) => {
    // A single file without a folder: the scripts next to it are its project.
    if (!roots.length && d.uri.startsWith('file:')) { const dir = dirname(fileURLToPath(d.uri)); if (existsSync(dir) && statSync(dir).isDirectory()) for (const f of readdirSync(dir)) if (f.endsWith('.recp')) load(pathToFileURL(join(dir, f)).href); }
  });
  documents.onDidChangeContent(({ document: d }) => {
    typedAt.set(d.uri, Date.now());
    const before = JSON.stringify([...(files.get(d.uri)?.events.keys() ?? [])]), now = outlineOf(d.getText());
    files.set(d.uri, now); report(d.uri);
    // Others may listen to events of this script.
    if (JSON.stringify([...now.events.keys()]) !== before) for (const o of documents.all()) if (o.uri !== d.uri) { states.delete(o.uri); report(o.uri); }
  });
  documents.onDidClose(({ document: d }) => { states.delete(d.uri); whole.delete(d.uri); load(d.uri); void connection.sendDiagnostics({ uri: d.uri, diagnostics: [] }); });

  // ---------------------------------------------------------------- help while writing
  connection.onCompletion((p) => {
    const d = documents.get(p.textDocument.uri), s = known(p.textDocument.uri); if (!d || !s) return null;
    const pos = d.offsetAt(p.position), list = choicesAt(s, d.getText(), pos, { scripts: scripts(), asked: p.context?.triggerKind === 1 && (!/\w/.test(d.getText()[pos - 1] ?? '') || Date.now() - (typedAt.get(d.uri) ?? 0) > 400) });
    const quote = (t: string): string => t.replace(/[\\$}]/g, '\\$&');
    // Asked again with every letter, so the list goes away once a word is whole.
    return { isIncomplete: true, items: list.map((c, i) => {
      const opened = c.text.endsWith('(') ? ')' : c.text.endsWith('"') ? '"' : '', blank = / (name|NAME|Name)(?=[ (])/.exec(c.text);
      const snippet = blank ? `${quote(c.text.slice(0, blank.index + 1))}\${1:${blank[1]}}${quote(c.text.slice(blank.index + 1 + blank[1]!.length))}$0` : opened && d.getText()[pos] !== c.text.at(-1) ? `${quote(c.text)}$1${opened}$0` : quote(c.text);
      return { label: c.text.trimEnd().replace(/[("]$/, ''), kind: KINDS[c.kind], detail: c.about, sortText: String(i).padStart(4, '0'), filterText: c.text, insertTextFormat: InsertTextFormat.Snippet, textEdit: TextEdit.replace(rangeOf(d, pos - c.replaces, pos), snippet), ...(opened === ')' ? { command: { title: '', command: 'editor.action.triggerParameterHints' } } : {}) };
    }) };
  });
  connection.onSignatureHelp((p) => {
    const d = documents.get(p.textDocument.uri), s = known(p.textDocument.uri); if (!d || !s) return null;
    const h = callHelp(s, d.getText({ start: { line: p.position.line, character: 0 }, end: p.position })); if (!h) return null;
    return { activeSignature: 0, activeParameter: h.at, signatures: [{ label: `${h.name}(${h.inputs.join(', ')})`, documentation: h.about, parameters: h.inputs.map((label) => ({ label })) }] };
  });
  connection.onHover((p) => {
    const d = documents.get(p.textDocument.uri), s = stateOf(p.textDocument.uri); if (!d || !s) return null;
    const h = hoverAt(s, d.offsetAt(p.position), scripts()); if (!h) return null;
    return { range: rangeOf(d, h.start, h.end), contents: { kind: 'markdown', value: `\`\`\`recipe\n${h.code}\n\`\`\`\n${h.about.replace(/\n/g, '  \n')}` } };
  });
  connection.onDefinition((p) => {
    const d = documents.get(p.textDocument.uri), s = stateOf(p.textDocument.uri); if (!d || !s) return null;
    const t = definitionAt(s, d.offsetAt(p.position)); if (!t) return null;
    if ('line' in t) return { uri: d.uri, range: rangeOf(d, t.start, t.end) };
    const uri = [...files].find(([, o]) => o.name === t.script)?.[0]; if (!uri) return null;
    let text = documents.get(uri)?.getText(); try { text ??= readFileSync(fileURLToPath(uri), 'utf8'); } catch { return null; }
    const other = TextDocument.create(uri, 'recipe', 0, text), m = new RegExp(`^event\\s+${t.event}\\b`, 'm').exec(text), at = m ? m.index : 0;
    return { uri, range: rangeOf(other, at, at + (m?.[0].length ?? 0)) };
  });
  connection.onDocumentFormatting((p) => {
    const d = documents.get(p.textDocument.uri); if (!d) return null;
    const old = d.getText(), eol = old.includes('\r\n') ? '\r\n' : '\n', { text } = format(old.replaceAll('\r\n', '\n')), out = text.replaceAll('\n', eol);
    return out === old ? [] : [TextEdit.replace(rangeOf(d, 0, old.length), out)];
  });
  /** Enter goes to the right depth, and else goes back under its if. */
  connection.onDocumentOnTypeFormatting((p) => {
    const d = documents.get(p.textDocument.uri); if (!d) return null;
    const text = d.getText(), pos = d.offsetAt(p.position), start = text.lastIndexOf('\n', pos - 1) + 1;
    if (p.ch === '\n') {
      const n = newLine(text.slice(0, start - 1).replace(/\r$/, ''), ''), want = n.text.split('\n').at(-1)!, end = start + /^[ \t]*/.exec(text.slice(start))![0].length;
      return want === text.slice(start, end) ? [] : [TextEdit.replace(rangeOf(d, start, end), want)];
    }
    const deep = tooDeep(text.slice(0, pos).split('\n'));
    return deep ? [TextEdit.del(rangeOf(d, start, start + deep))] : [];
  });
  connection.onCodeAction((p): CodeAction[] => {
    const d = documents.get(p.textDocument.uri), s = stateOf(p.textDocument.uri); if (!d || !s) return [];
    const a = d.offsetAt(p.range.start), b = d.offsetAt(p.range.end);
    return s.diagnostics.filter((x) => x.fix && x.span && x.span.start <= b && x.span.end >= a).map((x) => ({
      title: messageOf(x).help ?? messageOf(x).text, kind: CodeActionKind.QuickFix, isPreferred: true, diagnostics: p.context.diagnostics.filter((y) => y.code === x.id),
      edit: { changes: { [d.uri]: x.fix!.map((e) => TextEdit.replace(rangeOf(d, e.start, e.end), e.text)) } },
    }));
  });
  connection.onDocumentSymbol((p): DocumentSymbol[] => {
    const d = documents.get(p.textDocument.uri), s = known(p.textDocument.uri); if (!d || !s) return [];
    const whole_ = (a: number, b: number): Range => ({ start: { line: a, character: 0 }, end: { line: b, character: 9999 } }), kinds = { const: SymbolKind.Constant, prop: SymbolKind.Property, var: SymbolKind.Variable, event: SymbolKind.Event, enum: SymbolKind.Enum };
    const top = s.doc.script.body.flatMap((x): DocumentSymbol[] => { if (x.kind === 'on' || x.kind === 'fn') return []; const line = s.spans.get(x.id)!.span.line - 1; return [{ name: x.name, detail: x.kind, kind: kinds[x.kind], range: whole_(line, line), selectionRange: whole_(line, line) }]; });
    return [...top, ...viewOf(s).roots.map((r): DocumentSymbol => ({ name: `${r.word} ${r.title}${r.sub ? ` ${r.sub}` : ''}`, kind: r.kind === 'on' ? SymbolKind.Event : SymbolKind.Function, range: whole_(r.line, r.last), selectionRange: whole_(r.line, r.line) }))];
  });
  connection.languages.semanticTokens.on((p) => {
    const d = documents.get(p.textDocument.uri), s = known(p.textDocument.uri); if (!d) return { data: [] };
    const enums = new Set(s?.doc.script.body.filter((x) => x.kind === 'enum').map((x) => x.name)), data: number[] = [];
    let line = 0, col = 0;
    d.getText().split(/\r?\n/).forEach((l, i) => { let at = 0; for (const [c, t] of pieces(l, enums)) { const k = TOKEN[c]; if (k !== undefined) { data.push(i - line, i === line ? at - col : at, t.length, k, 0); line = i; col = at; } at += t.length; } });
    return { data };
  });
  /** For the node view: the outlines of all scripts, as entries because a Map does not travel. */
  connection.onRequest('recipe/outlines', () => [...files.values()].map((o) => ({ name: o.name, events: [...o.events] })));

  documents.listen(connection);
  connection.listen();
}
export const start = (): void => serve(createConnection(ProposedFeatures.all));
