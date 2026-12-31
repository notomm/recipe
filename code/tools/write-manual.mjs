// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Fills the reference tables of the manual from the compiler's own table. `--check` only says whether they are up to date.
import { readFileSync, writeFileSync } from 'node:fs';
import { CONSTANTS, en, EVENTS, FUNCTIONS, MEMBERS, messageOf, METHODS, signatureText, sigTypeText } from '../packages/core/dist/index.js';

const url = new URL('../../docs/manual/en.html', import.meta.url);
const html = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const rows = (head, list) => `<table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>\n${list.map((r) => `<tr>${r.map((c, i) => `<td>${i === 0 ? `<code>${html(c)}</code>` : html(c)}</td>`).join('')}</tr>`).join('\n')}</table>`;

const parts = {
  functions: rows(['Function', 'What it does'], [...FUNCTIONS.values()].map((b) => [signatureText(b), b.doc])),
  constants: rows(['Name', 'What it is'], [...CONSTANTS.values()].map((c) => [c.name, c.doc])),
  events: rows(['Handler', 'When it runs'], [...EVENTS.values()].map((e) => [`on ${e.name}${e.filter ? ' "action"' : ''}${e.args.length ? `(${e.args.map((a) => a.name).join(', ')})` : ''}`, e.doc])),
  members: Object.keys(MEMBERS).map((h) => `<h3>${h}</h3>\n${rows(['Part', 'What it is'], [
    ...[...MEMBERS[h].values()].map((m) => [`.${m.name}`, `${sigTypeText(m.type)}. ${m.doc}`]),
    ...[...METHODS[h].values()].map((b) => [`.${signatureText(b)}`, b.doc]),
  ])}`).join('\n'),
  messages: rows(['Number', 'Message'], Object.keys(en).map((id) => { const m = messageOf({ id, severity: 'error', args: {} }); return [id, [m.text, m.help].filter(Boolean).join(' ').replace(/\{(\w+)\}/g, '…')]; })),
};

const old = readFileSync(url, 'utf8').replaceAll('\r\n', '\n');
const text = old.replace(/<!-- made:(\w+) -->[\s\S]*?<!-- \/made -->/g, (_, k) => `<!-- made:${k} -->\n${parts[k]}\n<!-- /made -->`);
if (process.argv.includes('--check')) {
  if (text !== old) { console.error('docs/manual/en.html is out of date. Run: npm run manual'); process.exitCode = 1; }
} else { writeFileSync(url, text); console.log('docs/manual/en.html written'); }
