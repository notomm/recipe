// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// `recipe serve`: the compiler as a small local service. The Godot and Unreal plugins talk to it, and it shows the node view in a
// browser. Only this computer can reach it, only with the token it hands out, and it only touches .recp files of one project.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode, format, messageOf, type Diagnostic, type Outline } from '@kitchen-suite/recipe-core';
import * as language from '@kitchen-suite/recipe-language';
import { bundled, TARGETS, type Target } from './build.ts';
import { outlinesFor, readSidecar, replaceFile, run, search } from './run.ts';

type Ask = Record<string, unknown> & { do: string };
/** A mistake in the request itself. */
class Wrong extends Error {}

export class Service {
  readonly root: string;
  private readonly states = new Map<string, language.State>();
  constructor(root: string) { this.root = realpathSync(resolve(root)); }

  /** A path from outside, as an absolute path inside the project. */
  private inside(path: unknown): string {
    const full = resolve(this.root, String(path));
    if (!full.startsWith(this.root + sep) || !full.endsWith('.recp')) throw new Wrong('Not a script of this project.');
    if (existsSync(full) && !realpathSync(full).startsWith(this.root + sep)) throw new Wrong('Not a script of this project.');
    return full;
  }
  private short(path: string): string { return relative(this.root, path).replaceAll(sep, '/'); }
  private files(): string[] { const out: string[] = []; search(this.root, out); return out; }
  private outlines(): Map<string, Outline> { const f = this.files(); return f.length ? outlinesFor(f) : new Map(); }

  /** The state of a text. Nodes keep their IDs from one request to the next. */
  private state(ask: Ask): language.State {
    const text = String(ask['text'] ?? ''), key = String(ask['path'] ?? ''), old = this.states.get(key);
    if (old?.source === text && !ask['fresh']) return old;
    const previous = old?.doc ?? (key ? readSidecar(this.inside(key)).doc : null);
    const s = language.read(text, { scripts: this.outlines(), ...(previous ? { previous } : {}) });
    // A half-written line must not make the nodes forget who they are.
    if (s.complete || !old) this.states.set(key, s);
    return s;
  }
  private problems(ds: Diagnostic[]): object[] {
    return ds.filter((d) => d.id !== 'R4003').map((d) => { const m = messageOf(d); return { id: d.id, error: d.severity === 'error', text: `${m.text}${m.help ? ` ${m.help}` : ''}`, line: (d.span?.line ?? 1) - 1, col: (d.span?.col ?? 1) - 1, start: d.span?.start ?? 0, length: (d.span?.end ?? 0) - (d.span?.start ?? 0) }; });
  }

  answer(ask: Ask): object {
    const text = String(ask['text'] ?? ''), pos = Number(ask['pos'] ?? 0);
    switch (ask.do) {
      case 'list': return { scripts: this.files().map((f) => this.short(f)) };
      case 'open': { const f = this.inside(ask['path']); return { path: this.short(f), text: readFileSync(f, 'utf8').replaceAll('\r\n', '\n'), time: statSync(f).mtimeMs }; }
      case 'time': { const f = this.inside(ask['path']); return { time: existsSync(f) ? statSync(f).mtimeMs : 0 }; }
      case 'save': {
        const f = this.inside(ask['path']), was = existsSync(f) ? readFileSync(f, 'utf8') : '', out = was.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text;
        const s = this.state(ask), side = readSidecar(f);
        if (out !== was) replaceFile(f, out);
        // Its companion keeps the names of the nodes. Not from half a script, and never over a file that cannot be read.
        if (s.complete && side.text !== null && !side.diagnostics.length) { const ir = encode(s.doc); if (ir !== side.text) writeFileSync(`${f}.ir.json`, ir); }
        return { time: statSync(f).mtimeMs };
      }
      case 'look': {
        const s = this.state(ask), enums = new Set(s.doc.script.body.filter((d) => d.kind === 'enum').map((d) => d.name));
        return {
          complete: s.complete, problems: this.problems(s.diagnostics),
          ...(ask['tints'] ? { tints: text.split('\n').map((l) => { let at = 0; const out: [number, string][] = []; for (const [c, t] of language.pieces(l, enums)) { out.push([at, c]); at += t.length; } return out; }) } : {}),
          ...(ask['view'] && s.complete ? { view: language.viewOf(s, { blueprint: ask['names'] === 'blueprint' }) } : {}),
        };
      }
      case 'choices': { const now = this.state(ask), last = this.states.get(String(ask['path'] ?? '')) ?? now; return { choices: language.choicesAt(now.complete ? now : last, text, pos, { scripts: this.outlines(), asked: !!ask['asked'] }).slice(0, 40), help: language.callHelp(last, text.slice(text.lastIndexOf('\n', pos - 1) + 1, pos)) }; }
      case 'field': { const s = this.state(ask); return { choices: language.choices(s, String(ask['before'] ?? ''), ask['mode'] === 'top' || ask['mode'] === 'line' ? ask['mode'] : 'value', { scripts: this.outlines(), asked: !!ask['asked'] }).slice(0, ask['asked'] ? 40 : 8) }; }
      case 'nodes': return { choices: language.nodeChoices(this.state(ask), (ask['at'] ?? { end: true }) as language.Place, String(ask['query'] ?? ''), { scripts: this.outlines(), blueprint: ask['names'] === 'blueprint', ...(ask['from'] ? { from: String(ask['from']) } : {}) }) };
      case 'names': return { names: language.namesAt(this.state(ask), (ask['at'] ?? { end: true }) as language.Place, this.outlines()).map((n) => n.name) };
      case 'copy': return { text: language.copy(this.state(ask), (ask['ids'] as string[] | undefined) ?? []) };
      case 'hover': return { hover: language.hoverAt(this.state(ask), pos, this.outlines()) };
      case 'enter': return language.newLine(text.slice(0, pos), text.slice(pos, (text.indexOf('\n', pos) + 1 || text.length + 1) - 1));
      case 'deep': return { spaces: language.tooDeep(text.slice(0, pos).split('\n')) };
      case 'tint': { const s = this.states.get(String(ask['path'] ?? '')), enums = new Set(s?.doc.script.body.filter((d) => d.kind === 'enum').map((d) => d.name)); let at = 0; return { tint: language.pieces(text, enums).map(([c, t]) => { const p = [at, c]; at += t.length; return p; }) }; }
      case 'format': return { text: format(text).text };
      case 'edit': return this.edit(ask);
      case 'outlines': return { scripts: [...this.outlines().values()].map((o) => ({ name: o.name, events: [...o.events] })) };
      case 'check': {
        const scripts = this.outlines();
        return { files: this.files().map((f) => { const s = language.read(readFileSync(f, 'utf8').replaceAll('\r\n', '\n'), { scripts }); return { path: this.short(f), problems: this.problems(s.diagnostics) }; }).filter((f) => f.problems.length) };
      }
      case 'build': {
        const target = String(ask['target']) as Target, lines: { text: string; error: boolean }[] = [], out = ask['out'] ? String(ask['out']) : '';
        if (!TARGETS.includes(target)) throw new Wrong('No such target.');
        if (!this.files().length) return { ok: true, lines: [{ text: 'There are no .recp files in this project yet.', error: false }], changed: [] };
        const code = run(['build', `--target=${target}`, ...(out ? [`--out=${resolve(this.root, out)}`] : []), ...(ask['force'] ? ['--force'] : []), this.root], { out: (t) => lines.push({ text: t, error: false }), err: (t) => lines.push({ text: t, error: true }) });
        return { ok: code === 0, lines, changed: lines.flatMap((l) => (/^(.+): (made|updated)$/.exec(l.text)?.[1] ?? '').replaceAll(sep, '/') || []) };
      }
      default: throw new Wrong(`Unknown request: ${ask.do}`);
    }
  }
  /** An edit on the nodes. Refused when the script could not be read afterwards; then `problem` says why. */
  private edit(ask: Ask): object {
    const s = this.state(ask), ids = (ask['ids'] as string[] | undefined) ?? [], at = (ask['at'] ?? { end: true }) as language.Place, value = String(ask['value'] ?? '');
    let text: string | null, line = -1;
    switch (ask['what']) {
      case 'insert': ({ text, line } = language.insert(s, at, value.replace(/^else if\b/, 'elif'))); break;
      case 'remove': text = language.remove(s, ids); break;
      case 'move': text = language.move(s, ids, at); break;
      case 'value': text = language.setValue(s, ids[0] ?? '', value); break;
      case 'grow': text = language.grow(s, ids[0] ?? '', value === 'else' ? 'else' : 'elif'); break;
      case 'comment': { const n = language.nodeOf(s, ids[0] ?? ''), had = n && language.commentOf(s, n); text = had ? language.setComment(s, ids[0]!, value) : value.trim() ? language.addComment(s, ids, value.trim().split('\n').join('\n')) : s.source; break; }
      default: throw new Wrong('Unknown edit.');
    }
    if (text === null) return { problem: 'It cannot go there.' };
    const next = language.read(text, { previous: s.doc, scripts: this.outlines() });
    if (!next.complete) { const m = messageOf(next.diagnostics[0]!); return { problem: `${m.text} ${m.help ?? ''}`.trim() }; }
    this.states.set(String(ask['path'] ?? ''), next);
    return { text, line, ...(line >= 0 ? language.landed(next, line) : {}) };
  }
}

const file = (name: string): string => bundled?.[name] ?? readFileSync(fileURLToPath(new URL(`../../node-view/dist/${name}`, import.meta.url)), 'utf8');

export interface Running { port: number; token: string; close: () => void }
export function serve(options: { root: string; port?: number; /** Stops by itself when this program is gone. */ parent?: number }): Promise<Running> {
  const service = new Service(options.root), token = randomBytes(24).toString('hex');
  process.chdir(service.root);
  const reply = (res: ServerResponse, code: number, type: string, body: string): void => { res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); res.end(body); };
  const server = createServer((req: IncomingMessage, res) => {
    const url = new URL(req.url ?? '/', 'http://x'), host = (req.headers.host ?? '').replace(/:\d+$/, '');
    // Another web page must not be able to reach this, not even with a trick name for this computer.
    if (host !== '127.0.0.1' && host !== 'localhost') return reply(res, 403, 'text/plain', 'No.');
    if (req.method === 'GET' && url.pathname === '/recipe-node-view.js') return reply(res, 200, 'text/javascript', file('recipe-node-view.js'));
    if ((req.headers['x-recipe-token'] ?? url.searchParams.get('token')) !== token) return reply(res, 403, 'text/plain', 'This page was opened without its key. Open it again from Godot or Unreal.');
    if (req.method === 'GET' && url.pathname === '/') return reply(res, 200, 'text/html', PAGE);
    if (req.method !== 'POST' || url.pathname !== '/api') return reply(res, 404, 'text/plain', 'Not here.');
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d: string) => { body += d; if (body.length > 8e6) req.destroy(); });
    req.on('end', () => {
      try { reply(res, 200, 'application/json', JSON.stringify(service.answer(JSON.parse(body) as Ask))); }
      catch (e) { reply(res, e instanceof Wrong || e instanceof SyntaxError ? 400 : 500, 'application/json', JSON.stringify({ problem: (e as Error).message })); }
    });
  });
  const watch = options.parent ? setInterval(() => { try { process.kill(options.parent!, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ESRCH') process.exit(0); } }, 2000) : undefined;
  return new Promise((done, fail) => {
    server.on('error', fail);
    server.listen(options.port ?? 0, '127.0.0.1', () => { const a = server.address(); done({ port: typeof a === 'object' && a ? a.port : 0, token, close: () => { clearInterval(watch); server.close(); server.closeAllConnections(); } }); });
  });
}

/** The command. Says where it is on the first line, or in a file, so a plugin does not have to read our output. */
export async function serveCommand(argv: string[], io: { out: (s: string) => void; err: (s: string) => void }): Promise<number | null> {
  const value = (n: string): string | undefined => argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const odd = argv.find((a) => !/^--(root|port|parent|ready)=/.test(a)), root = value('root') ?? '.';
  if (odd) { io.err(`Unknown option for serve: ${odd}`); return 2; }
  if (!existsSync(root) || !statSync(root).isDirectory()) { io.err(`Not a folder: ${root}`); return 2; }
  const ready = value('ready') && resolve(value('ready')!), s = await serve({ root, port: Number(value('port') ?? 0), ...(value('parent') ? { parent: Number(value('parent')) } : {}) });
  const line = JSON.stringify({ port: s.port, token: s.token });
  if (ready) replaceFile(ready, line); else io.out(`${line}\nOpen in a browser: http://127.0.0.1:${s.port}/?token=${s.token}`);
  return null;
}

/** The icon of the page's tab: docs/branding/icon.svg. */
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" rx="46" fill="#300a15"/><path fill="#bf5670" d="M97.37 108.78Q75.38 157.83 62.72 200.91C61.97 203.45 62.26 206.19 63.53 208.52C64.8 210.85 66.94 212.58 69.49 213.32C74.79 214.88 80.35 211.85 81.9 206.55Q94.19 164.78 115.63 116.96Q120.82 105.08 124.56 97.76Q128.44 90.17 132.4 84.21C132.51 84.06 132.61 83.9 132.7 83.74Q138.95 73.11 146.98 67.4Q154.16 62.29 161.21 62.29Q168.5 62.29 171.52 65.88Q173.68 68.44 173.68 72.81Q173.68 82.45 163.35 90.8Q151.52 100.36 130.68 105.07C125.29 106.28 121.91 111.64 123.13 117.02C123.95 120.66 126.73 123.54 130.33 124.49Q140.31 127.12 144.59 133.86Q148.59 140.17 146.59 148.67C146.55 148.84 146.51 149.01 146.48 149.19Q144.37 160.84 134.1 169.83C129.95 173.47 129.53 179.78 133.17 183.94C134.91 185.93 137.38 187.15 140.03 187.33C142.68 187.5 145.28 186.62 147.28 184.87Q162.69 171.37 166.11 153.01Q167.94 145.08 166.81 137.53Q165.65 129.72 161.47 123.14Q159.56 120.13 157.12 117.53Q167.87 112.86 175.92 106.36Q184.24 99.64 188.74 91.51Q193.68 82.61 193.68 72.81Q193.68 66.12 191.34 60.43Q188.92 54.58 184.29 50.38Q175.36 42.29 161.21 42.29Q147.77 42.29 135.38 51.1Q123.98 59.22 115.6 73.36Q111.08 80.18 106.75 88.66Q102.73 96.52 97.37 108.78Z"/></svg>';
const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Recipe</title><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICON)}">
<style>body{margin:0;height:100dvh;overflow:hidden;background:#1d1d1d;font:14px 'Segoe UI',sans-serif}#start{display:flex;gap:8px;align-items:center}select,#save{font:inherit;color:#e5e5e5;background:#1d1d1d;border:1px solid #3a3a3a;border-radius:4px;min-height:28px;padding:0 10px}#save{background:#545454;cursor:pointer}#save:disabled{opacity:.45;cursor:default}#note{color:#e5e5e5;padding:40px;line-height:1.5}</style></head><body>
<recipe-node-view id="view"><span slot="start" id="start"><select id="pick" aria-label="Script"></select><button id="save" disabled>Save</button></span></recipe-node-view>
<script>if (!CSS.supports('color', 'color-mix(in srgb, red, blue)')) document.body.innerHTML = '<p id="note">The browser inside this program is too old for the nodes. Press “Open in Your Web Browser” below: it shows the same page.</p>';</script>
<script type="module">
import '/recipe-node-view.js';
if (!document.getElementById('view')) throw new Error('This browser is too old.');
const url = new URL(location), token = url.searchParams.get('token'), view = document.getElementById('view'), pick = document.getElementById('pick'), save = document.getElementById('save');
const ask = async (body) => { const r = await fetch('/api', { method: 'POST', headers: { 'x-recipe-token': token }, body: JSON.stringify(body) }), out = await r.json(); if (!r.ok) throw new Error(out.problem); return out; };
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} }, kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
view.setAttribute('look', url.searchParams.get('look') ?? kept('look') ?? 'kitchen'); view.setAttribute('names', url.searchParams.get('names') ?? kept('names') ?? 'recipe');
view.addEventListener('setting', (e) => { view.setAttribute('look', e.detail.look); keep('look', e.detail.look); keep('names', e.detail.names); names = e.detail.names; address(); });
let path = '', disk = '', time = 0, names = view.getAttribute('names');
// Opening this page again shows the same script in the same look.
const address = () => history.replaceState(null, '', '/?token=' + token + '&look=' + view.getAttribute('look') + '&names=' + names + '&file=' + encodeURIComponent(path));
const dirty = () => view.value !== disk, mark = () => { save.disabled = !dirty(); save.textContent = dirty() ? 'Save •' : 'Save'; document.title = (dirty() ? '• ' : '') + (path || 'Recipe'); };
async function open(p) { const f = await ask({ do: 'open', path: p }); path = f.path; disk = f.text; time = f.time; pick.value = path; view.open(f.text); mark(); address(); }
async function store() { if (!path) return; const text = view.value, r = await ask({ do: 'save', path, text }); disk = text; time = r.time; mark(); }
view.addEventListener('change', mark); view.addEventListener('save', store); save.onclick = store;
pick.onchange = async () => { if (dirty()) await store(); await open(pick.value); };
addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });
async function list() { const { scripts } = await ask({ do: 'list' }); const now = [...pick.options].map((o) => o.value); if (scripts.join() !== now.join()) { pick.replaceChildren(...scripts.map((s) => new Option(s))); pick.value = path; } return scripts; }
async function others() { const { scripts } = await ask({ do: 'outlines' }); view.scripts = new Map(scripts.map((s) => [s.name, { name: s.name, events: new Map(s.events) }])); }
const scripts = await list(); await others();
const first = url.searchParams.get('file'); 
if (scripts.length) await open(scripts.includes(first) ? first : scripts[0]); else { view.remove(); const n = document.body.appendChild(document.createElement('p')); n.id = 'note'; n.textContent = 'There are no .recp files in this project yet. Make one, then open this page again.'; }
if (url.searchParams.get('line')) view.reveal(+url.searchParams.get('line'));
// Somebody may save the same file in another editor. An untouched script follows along; a changed one is left alone.
setInterval(async () => { if (!path || document.hidden) return; try { const t = await ask({ do: 'time', path }); if (t.time !== time && !dirty()) { const f = await ask({ do: 'open', path }); disk = f.text; time = f.time; view.value = f.text; mark(); } await list(); } catch {} }, 1500);
</script></body></html>
`;
