// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// <recipe-node-view>: a Recipe script as nodes, with its text beside it. The text is the document: every edit on the nodes is
// a small text edit, read again by the compiler, so both sides always agree and nodes keep their IDs.
//
//   const view = document.createElement('recipe-node-view');
//   view.scripts = new Map();            the other scripts of the project, for `on Coin.scored`
//   view.value = text;                   show a script
//   view.addEventListener('change', (e) => save(e.detail.text));
//
// Attributes: panels="nodes" leaves out the text, bare leaves out the toolbar, look="unreal|kitchen", names="recipe|blueprint".
// Events: change {text}, setting {look, names}, cursor {line} when a node is chosen, save on Ctrl+S.
import { messageOf } from '@kitchen-suite/recipe-core';
import { addComment, callHelp, choices, choicesAt, copy as copyText, grow as growIf, insert as insertAt, insideText, landed, lineAt, move as moveTo, namesAt, newLine, nodeChoices, nodeOf, pieces, read, remove as removeAll, setComment, setValue, tooDeep, viewOf } from '@kitchen-suite/recipe-language';
import page from './page.html';
import css from './style.css';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const el = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const COLORS = { script: '#5d626c', on: '#c4171c', fn: '#8a4fd6', do: '#1f7fd1', method: '#1f7fd1', if: '#8d929c', match: '#8d929c', loop: '#8d929c', end: '#6f6a62', emit: '#e0761a' };
/** The kitchen look: every kind of node has the accent of one program of the suite in its header. */
const KITCHEN = { on: '#bc6f57', fn: '#5665bf', do: '#56a3c1', method: '#56a3c1', var: '#5ebf56', assign: '#5ebf56', if: '#bfa226', match: '#bfa226', loop: '#b257bc', end: '#8d8d8d', emit: '#d98a3a' };
/** One small sign per kind of node, so a kind can be told apart without its colour. */
const ICONS = { script: 'M3 4h10M3 8h10M3 12h10', on: 'M9 1 3 9h4l-1 6 6-8H8z', fn: 'M12 2c-3-1-4 1-4.500 4L6 14M4 7h7', var: 'M8 2l6 6-6 6-6-6z', assign: 'M3 6h10M3 10h10', do: 'M4 2l9 6-9 6z', method: 'M4 2l9 6-9 6z', if: 'M3 8h4l5-5M7 8l5 5', match: 'M3 8h9M3 8l9-5M3 8l9 5', loop: 'M13 8a5 5 0 1 1-2-4M11 1v3.500H7.500', end: 'M3 3v10h10', emit: 'M3 8h1M6 5a4 4 0 0 1 0 6M9 2.500a8 8 0 0 1 0 11' };
const PAINT = new Set(['on', 'do', 'method']);
/** Copied steps, as text. Shared by every view on the page. */
let clip = '';

function mount(host, root) {
const $ = (id) => root.getElementById(id), emit = (type, detail) => host.dispatchEvent(new CustomEvent(type, { detail }));
let source = '', state = null, model = null, past = [], future = [], sel = null, allWires = false, bp = false, kitchen = false, scripts = new Map();
const folded = new Set(), cam = { x: 40, y: 40, z: 1 };
let vnodes = new Map();

// ---------------------------------------------------------------- drawing what stands on a node
const colourOf = (c) => `--t:var(--${c})`;
const pin = (p, on = false) => `<i class="p${p.many ? ' many' : ''}${on ? ' on' : ''}" style="${colourOf(p.colour)}"${p.key ? ` data-src="${p.key}" data-name="${p.name ?? ''}"` : ''}></i>`;
const value = (v) => `<span class="v" data-edit="${v.id}" tabindex="0" role="button">${v.pieces.map((p) => (p.use ? `<b data-use="${p.use}" style="${colourOf(p.colour)}">${esc(p.text)}</b>` : esc(p.text))).join('')}</span>`;
function row(r) {
  if (r.heading) return `<div class="sec" data-note="${r.heading.id}" title="Click to change this comment">${esc(r.heading.text)}</div>`;
  const right = r.flow ? `<span class="o w" title="Drag to add what comes next">${esc(r.flow.label)}<svg class="f" data-out="${r.flow.slot}" viewBox="0 0 14 14"><path d="M2 1.500h5l5.500 5.500L7 12.500H2z"/></svg></span>` : r.gives ? `<span class="o w" title="Drag onto a field, or to empty space">${esc(r.gives.name)}${pin(r.gives.pin, true)}</span>` : '';
  const name = r.name ? `<b${r.name.use ? ` data-use="${r.name.use}"` : ''} style="${colourOf(r.name.colour)}">${esc(r.name.text)}</b>` : '';
  return `<div class="r">${r.pin ? pin(r.pin) : ''}${r.label ? `<span class="l${r.word ? ' kw' : ''}">${esc(r.label)}</span>` : ''}${name}${r.rest ? `<span class="l">${esc(r.rest)}</span>` : ''}${(r.values ?? []).map(value).join('')}${r.decl ? `<button class="drop1" data-undecl="${r.decl}" title="Delete" aria-label="Delete ${esc(r.name?.text ?? '')}">×</button>` : ''}${right}</div>`;
}
const steps = (n) => n.slots.reduce((k, s) => k + s.items.length, 0);
/** `func jump`: the word of the language in its own colour, so the name stands out. */
function heading(n) {
  const title = n.target ? `${value(n.target)} ${esc(n.title)}` : `${n.word ? `<i class="kw">${esc(n.word)}</i> ` : ''}${esc(n.title)}`, fold = steps(n);
  return `<div class="h"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[n.kind]}"${PAINT.has(n.kind) ? ' style="fill:currentColor"' : ''}/></svg><span>${title}</span>${n.sub ? `<small>${esc(n.sub)}</small>` : ''}${n.kind === 'script' ? '' : `<span class="x">${fold ? `<button data-fold title="Fold">${folded.has(n.id) ? '▸' : '▾'}</button>` : ''}<button data-del title="Delete" aria-label="Delete">×</button></span>`}</div>`;
}
const more = (n) => (n.more ? `<div class="more">${n.more.map((m) => `<button data-more="${m}">+ ${bp && m === 'elif' ? 'else if' : m}</button>`).join('')}</div>` : '');
const told = (p) => `<div class="why${p.error ? '' : ' mild'}">${esc(p.text)}</div>`;

/** Comments: one small step gets a bubble, more get a box. */
function grouped(items) {
  items.forEach((v, i) => {
    const c = v.n.comment; if (!c) return;
    const all = items.slice(i, i + v.n.covers);
    if (c.trail || (all.length === 1 && !v.slots.length)) { const b = el('div', 'note', esc(c.text)); b.dataset.note = v.n.id; b.title = 'Click to change this comment'; v.e.prepend(b); v.note = b; return; }
    const e = el('div', 'box', `<div class="bar" data-note="${v.n.id}" title="Click to change, drag to move everything inside">${esc(c.text)}</div>`);
    $('boxes').append(e); v.group = { e, all, last: all.at(-1) };
  });
  return items;
}
function build() {
  const box = $('nodes'); box.textContent = ''; $('boxes').textContent = ''; vnodes = new Map();
  model = viewOf(state, { blueprint: bp });
  const make = (n, parent) => {
    const e = el('div', `n${n.rows.length || n.more ? '' : ' solo'}${n.problems.some((p) => p.error) ? ' err' : ''}`), v = { n, e, parent };
    e.style.setProperty('--c', n.colour ? `var(--${n.colour})` : COLORS[n.kind]); e.style.setProperty('--k', KITCHEN[n.kind]); e.dataset.k = n.kind; e.dataset.id = n.id;
    const k = steps(n), shut = folded.has(n.id);
    e.innerHTML = heading(n) + (shut ? `<div class="r"><span class="l">${k} step${k === 1 ? '' : 's'} folded</span></div>` : n.rows.map(row).join('') + more(n)) + n.problems.map(told).join('');
    box.append(e); vnodes.set(n.id, v);
    v.slots = shut ? [] : n.slots.map((s) => ({ id: s.id, items: grouped(s.items.map((x) => make(x, v))) }));
    return v;
  };
  const g = el('div', 'n g'); g.style.setProperty('--c', COLORS.script); g.dataset.k = 'script'; g.dataset.id = '';
  g.innerHTML = heading(model.script) + (model.script.rows.map(row).join('') || '') + '<div class="more"><button data-top>+ variable, setting or event</button></div>' + model.script.problems.map(told).join('');
  box.append(g);
  const roots = model.roots.map((n) => make(n, null));
  for (const v of roots) grouped([v]);
  arrange(g, roots);
  if (sel && !vnodes.has(sel)) sel = null;
  select(sel, false);
}

// ---------------------------------------------------------------- arranging: next goes down, inside goes right
function arrange(g, roots) {
  const wires = [], STEP = 34, tint = (v) => v.e.style.getPropertyValue('--k'), box = $('nodes');
  const HEAD = kitchen ? 13 : 16, LANE = 16;
  const put = (v, x, y) => { v.x = x; v.y = y; v.w = v.e.offsetWidth; v.hh = v.e.offsetHeight; v.e.style.transform = `translate(${x}px,${y}px)`; };
  const plus = (x, y, at, end) => { const b = el('button', `add${end ? ' end' : ''}`, '+'); b.style.left = `${x - 10}px`; b.style.top = `${y - 10}px`; b.dataset.at = JSON.stringify(at); b.title = 'Add a step'; b.setAttribute('aria-label', 'Add a step here'); box.append(b); };
  const place = (v, x, y) => {
    if (v.note) y += v.note.offsetHeight + 7;
    put(v, x, y);
    let bottom = y + v.hh, lane = 0;
    for (const { id, items } of v.slots) {
      const p = v.e.querySelector(`[data-out="${id}"]`), sp = p.parentNode, px = x + sp.offsetLeft + sp.offsetWidth - 2, py = y + sp.offsetTop + sp.offsetHeight / 2;
      p.classList.toggle('on', items.length > 0);
      const cx = x + v.w + 58, first = lane === 0;
      const top = first ? Math.max(y, py - 34) : Math.max(bottom + 26, py - 34);
      if (!items.length) { const ty = first || top - py < 40 ? py : top + 10; wires.push([px, py, cx - 14, ty, 0, tint(v), tint(v)]); plus(cx - 4, ty, { into: id }, true); if (ty !== py) bottom = Math.max(bottom, ty + 14); lane++; continue; }
      const start = [px, py]; const r = column(items, cx, top);
      const iy = items[0].y + HEAD; wires.push([...start, cx, iy, 0, tint(v), tint(items[0])]); plus((px + cx) / 2, (py + iy) / 2, { into: id });
      bottom = Math.max(bottom, r); lane++;
    }
    return bottom;
  };
  const PAD = 14, boxes = [];
  const tail = (u, x) => { if (u.n.kind === 'end') return false; wires.push([x + LANE, u.y + u.hh, x + LANE, u.y + u.hh + 16, 1, tint(u), tint(u)]); plus(x + LANE, u.y + u.hh + 24, { after: u.n.id }, true); return true; };
  /** Comment boxes: room for the title first, then the frame around everything that came inside. */
  const open = (v, y) => ({ v, y, from: boxes.length, inner: y + v.group.e.offsetHeight + PAD });
  const close = (b, x, bottom) => {
    let right = 0;
    const reach = (v) => { right = Math.max(right, v.x + v.w, v.note ? v.x + v.note.offsetWidth : 0); for (const t of v.slots) { if (!t.items.length) right = Math.max(right, v.x + v.w + 66); t.items.forEach(reach); } };
    b.v.group.all.forEach(reach);
    for (const n of boxes.slice(b.from)) right = Math.max(right, n.right);
    const e = b.v.group.e, left = x - PAD, w = Math.max(e.offsetWidth, right + PAD - left);
    e.style.cssText = `transform:translate(${left}px,${b.y}px);width:${w}px;height:${bottom - b.y}px;z-index:${-boxes.length}`;
    boxes.push({ right: left + w });
  };
  const column = (items, x, y) => {
    let b = null, ended = false;
    items.forEach((v, i) => {
      const u = items[i - 1];
      if (i) y += ended ? 20 : STEP;
      ended = false;
      if (v.group) { b = open(v, y); y = b.inner; }
      if (i) { const ny = y + (v.note ? v.note.offsetHeight + 7 : 0); wires.push([x + LANE, u.y + u.hh, x + LANE, ny, 1, tint(u), tint(v)]); plus(x + LANE, u.y + u.hh + 17, { after: u.n.id }); }
      y = place(v, x, y);
      const end = i === items.length - 1;
      if (end) { if (tail(v, x)) y = Math.max(y, v.y + v.hh + 34); }
      if (b && b.v.group.last === v) { if (!end) y = Math.max(y, v.y + v.hh + 28); y += end ? 8 : 4; close(b, x, y); b = null; ended = true; }
    });
    return y;
  };
  let y = 0;
  g.style.transform = 'translate(0,0)';
  const gx = roots.length ? g.offsetWidth + 90 : 0;
  for (const r of roots) { const b = r.group && open(r, y); y = place(r, gx, b ? b.inner : y); if (b) { y += PAD; close(b, gx, y); } y += 64; }
  if (!roots.length) y = g.offsetHeight + 40;
  const b = el('button', 'add end', '+'); b.style.cssText = `left:${gx}px;top:${y - 10}px;width:auto;border-radius:12px;padding:0 10px;height:24px;font-size:14px;line-height:20px`; b.textContent = '+ event or function'; b.dataset.at = '{"end":1}'; box.append(b);
  $('svg').innerHTML = wires.map(([a, b2, c, d, down, from, to], i) => {
    const p = curve(a, b2, c, d, down);
    if (!kitchen) return `<path d="${p}" class="glow"/><path d="${p}" stroke="var(--flow)"/>`;
    return `<linearGradient id="w${i}" gradientUnits="userSpaceOnUse" x1="${a}" y1="${b2}" x2="${down ? a : c}" y2="${down ? d : b2}"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient><path d="${p}" class="rim"/><path d="${p}" class="noodle" stroke="url(#w${i})"/>`;
  }).join('');
  drawValues();
}
const curve = (a, b, c, d, down) => { if (down) return `M${a} ${b}V${d}`; const k = Math.min(60, Math.abs(c - a) / 2 + Math.abs(d - b) / 9); return `M${a} ${b}C${a + k} ${b} ${c - k} ${d} ${c} ${d}`; };

/** Value wires: from where a value is made to every place that uses it. */
let lit = '';
function drawValues() {
  const w = $('world').getBoundingClientRect(), at = (e, right) => { const r = e.getBoundingClientRect(); return [((right ? r.right : r.left) - w.left) / cam.z, (r.top + r.height / 2 - w.top) / cam.z]; };
  let out = '';
  root.querySelectorAll('.lit').forEach((e) => e.classList.remove('lit'));
  for (const src of $('nodes').querySelectorAll('[data-src]')) {
    const k = src.dataset.src; if (!allWires && k !== lit) continue;
    for (const use of $('nodes').querySelectorAll(`b[data-use="${CSS.escape(k)}"]`)) {
      if (k === lit) use.classList.add('lit');
      if (src.closest('.r') === use.closest('.r')) continue;
      const [a, b] = at(src, true), [c, d] = at(use), t = use.style.getPropertyValue('--t'), g = Math.max(50, Math.abs(c - a) / 3);
      out += `<path d="M${a} ${b}C${a + g} ${b} ${c - g} ${d} ${c} ${d}" fill="none" stroke-width="2.2" stroke="${t}" opacity="${k === lit ? 1 : 0.55}"/>`;
    }
  }
  $('vsvg').innerHTML = out;
}

// ---------------------------------------------------------------- the text is the document
function setText(text, opts = {}) {
  const r = read(text, { scripts, ...(state ? { previous: state.doc } : {}) });
  if (opts.strict && !r.complete) return r.diagnostics[0];
  if (!opts.silent && text !== source) { past.push(source); future = []; }
  const changed = text !== source; source = text;
  if ($('src').value !== text) { // the cursor goes to the end of what changed
    const t = $('src'), old = t.value; let tail = 0; while (tail < Math.min(old.length, text.length) && old.at(-1 - tail) === text.at(-1 - tail)) tail++;
    t.value = text; t.setSelectionRange(text.length - tail, text.length - tail);
  }
  if (r.complete) { state = r; build(); }
  colour();
  report(r);
  if (changed && !opts.quiet) emit('change', { text });
  return null;
}
function report(r) {
  const m = $('msg'), bad = r.diagnostics.filter((d) => d.severity === 'error'), mild = r.diagnostics.filter((d) => d.severity === 'warning' && d.id !== 'R4003');
  const list = (ds) => ds.slice(0, 3).map((d) => { const x = messageOf(d); return `Line ${d.span?.line ?? 1}: ${x.text} ${x.help ?? ''}`; }).join('\n');
  m.className = bad.length ? 'bad' : mild.length ? 'mild' : 'ok';
  m.textContent = bad.length ? list(bad) + (r.complete ? '' : '\nThe nodes wait until this can be read.') : mild.length ? list(mild) : 'No mistakes.';
  marks(r);
  $('undo').disabled = !past.length; $('redo').disabled = !future.length;
}
/** First and last line of a node. The comment of a whole group stays when its first step goes. */
const range = ({ n }) => [n.comment && !n.comment.trail && n.covers < 2 ? n.comment.from : n.line, n.last];
const strict = { strict: true };
function insert(at, text) {
  const r = insertAt(state, at, text), err = setText(r.text, strict);
  return err ? { err } : { line: r.line, ...landed(state, r.line) };
}
function remove(ids) { // the neighbour is chosen next, so that Delete can go on
  const v = vnodes.get(ids[0]), all = v ? siblings(v) : [], next = all[all.indexOf(v) + ids.length] ?? all[all.indexOf(v) - 1] ?? v?.parent;
  sel = null; setText(removeAll(state, ids), strict); if (next && vnodes.has(next.n.id)) select(next.n.id, false);
}
/** Ctrl+C, X, V and D. What is copied is text, so it also goes into the script or another program. */
function copySteps() { const all = chosen(); if (!all.length) { hintNow('Click a node first, then copy it.'); return false; } clip = copyText(state, all.map((v) => v.n.id)); globalThis.navigator.clipboard?.writeText(clip).catch(() => {}); return true; }
function pasteSteps(text = clip) {
  if (!text) return hintNow('Nothing is copied yet. Choose a node and press Ctrl+C.');
  const root = /^(#.*\n)*(on|func|fn|recp)\b/.test(text), all = chosen(), at = root ? { end: true } : all.length ? nextOf(all.at(-1)) : null;
  if (!at) return hintNow('Click the node that the copy should follow, then press Ctrl+V.');
  const r = insert(at, text); if (r.err) return say(r.err);
  const v = [...vnodes.values()].find((x) => x.n.line >= r.line); if (v) { select(v.n.id); bring(v.e); }
}
/** Where the next step goes: inside an event, function, if or loop that is still empty, otherwise behind it. */
const nextOf = (v) => (!v.parent || (v.n.slots[0] && !v.n.slots[0].items.length) ? { into: v.n.slots[0].id } : { after: v.n.id });
function move(ids, at) { const text = moveTo(state, ids, at); if (text === null) return; sel = ids[0]; setText(text, strict); }
/** The steps a selection covers: one, or a run of neighbours after a Shift+click. */
let upTo = null;
const siblings = (v) => v.parent?.slots.find((t) => t.items.includes(v))?.items ?? [v];
function chosen() { const v = vnodes.get(sel); if (!v) return []; const all = siblings(v), w = vnodes.get(upTo), a = all.indexOf(v), b = w ? all.indexOf(w) : -1; return b < 0 ? [v] : all.slice(Math.min(a, b), Math.max(a, b) + 1); }
function extend(id) { // the text marks the same lines
  const v = vnodes.get(sel), w = vnodes.get(id); if (!v || !w || !siblings(v).includes(w)) return select(id); upTo = id; root.querySelectorAll('.n.sel').forEach((e) => e.classList.remove('sel')); for (const x of chosen()) x.e.classList.add('sel'); { const all = chosen(), a = range(all[0])[0], b = range(all.at(-1))[1]; $('mark').dataset.a = a; $('mark').style.height = `${(b - a + 1) * 20}px`; follow(); } $('view').focus({ preventScroll: true }); }
/** Puts a comment on the chosen steps, as C does in Blueprint, and opens it for typing. */
function comment() {
  const all = chosen(); if (!all.length) return hintNow('Click a node first. Drag a frame around several, or Shift+click, to take more.');
  const v = all[0], c = v.n.comment, id = v.n.id;
  if (c && (!v.group || v.group.all.length === all.length)) return editComment(id);
  if (!setText(addComment(state, all.map((x) => x.n.id)), strict)) { select(id); editComment(id, true); }
}
function editComment(id, fresh = false) {
  const e = root.querySelector(`[data-note="${id}"]`), c = e && (vnodes.get(id)?.n.comment ?? { text: e.textContent }); if (!c || e.querySelector('textarea')) return;
  const html = e.innerHTML, t = Object.assign(el('textarea', 't'), { value: c.text, rows: c.text.split('\n').length }); t.setAttribute('aria-label', 'Comment');
  const grow = () => { t.rows = t.value.split('\n').length; t.cols = Math.max(14, ...t.value.split('\n').map((l) => l.length + 2)); };
  e.innerHTML = ''; e.append(t); grow(); t.focus({ preventScroll: true }); t.select(); bring(t); t.oninput = grow;
  let done = false;
  const finish = (save) => {
    if (done) return; done = true;
    if (!save) { if (fresh) return step(past, []); e.innerHTML = html; return; }
    const text = t.value.trim();
    if (text === c.text) { e.innerHTML = html; return; }
    setText(setComment(state, id, text), { strict: true, silent: fresh });
  };
  t.onkeydown = (k) => { k.stopPropagation(); if (k.key === 'Enter' && !k.shiftKey) { k.preventDefault(); finish(true); $('view').focus({ preventScroll: true }); } else if (k.key === 'Escape') { finish(false); $('view').focus({ preventScroll: true }); } };
  t.onblur = () => finish(true);
}
const hintNow = (text) => { const h = $('hint'); h.textContent = text; h.style.color = 'var(--ink)'; clearTimeout(say.t); say.t = setTimeout(() => { h.style.color = ''; h.textContent = HINT; }, 5000); };
function select(id, reveal = true) {
  if (id && !vnodes.has(id)) id = null;
  upTo = null;
  root.querySelectorAll('.n.sel').forEach((e) => e.classList.remove('sel')); sel = id;
  const v = id && vnodes.get(id), m = $('mark'); if (!v) { m.style.display = 'none'; return; }
  v.e.classList.add('sel');
  const [a, b] = range(v), t = $('src'); if (reveal) emit('cursor', { line: v.n.line }); m.dataset.a = a; m.style.cssText = `display:block;height:${(b - a + 1) * 20}px`;
  if (reveal && (a * 20 < t.scrollTop || a * 20 > t.scrollTop + t.clientHeight - 60)) t.scrollTop = a * 20 - 80;
  follow();
}
const follow = () => { const t = $('src'); $('hl').style.transform = $('errs').style.transform = `translate(${-t.scrollLeft}px,${-t.scrollTop}px)`; $('nums').style.transform = `translateY(${-t.scrollTop}px)`; const m = $('mark'); m.style.transform = `translateY(${14 + (m.dataset.a | 0) * 20 - $('src').scrollTop}px)`; };

// ---------------------------------------------------------------- typing: suggestions, value fields, the + box
const listHtml = (list, at) => list.map(({ text: k, about: d }, i) => `<div class="${i === at ? 'on' : ''}" data-i="${i}">${esc(k.endsWith('(') ? `${k}…)` : k)}<i>${esc(d)}</i></div>`).join('');
const popup = () => $('sug') ?? $('page').appendChild(Object.assign(el('div'), { id: 'sug' }));
function placePopup(pop, x, top, bottom, above = false) { pop.style.left = `${Math.max(8, Math.min(x, innerWidth - 320))}px`; const up = above ? top > 60 : bottom + 256 > innerHeight; pop.style.top = up ? '' : `${bottom + 6}px`; pop.style.bottom = up ? `${innerHeight - top + 6}px` : ''; pop.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
/** Puts a choice in. A call gets its closing bracket, with the cursor between the two. */
function fill(input, { text, replaces }) {
  const p = input.selectionStart, next = input.value[p], pair = text.endsWith('(') && next !== '(', opened = text.endsWith('"');
  input.setSelectionRange(p - replaces, text.endsWith('(') && next === '(' ? p + 1 : p);
  put(input, text + (pair ? ')' : opened ? '"' : '')); if (pair || opened) back(input, 1);
}
const put = (input, text) => { if (text) document.execCommand('insertText', false, text); else document.execCommand('delete'); };
const back = (input, n) => input.setSelectionRange(input.selectionStart - n, input.selectionStart - n);
/** Brackets and quotes come in pairs. True when the key was used here. */
function pairs(e, input) {
  const a = input.selectionStart, b = input.selectionEnd, v = input.value, next = v[b] ?? '', close = { '(': ')', '[': ']', '"': '"' }[e.key];
  if (e.ctrlKey || e.metaKey || e.altKey && !'[]'.includes(e.key)) return false;
  if (a === b && next === e.key && [')', ']', '"'].includes(e.key)) { input.setSelectionRange(a + 1, a + 1); return true; }
  const line = v.slice(v.lastIndexOf('\n', a - 1) + 1, a);
  if (close && a !== b && !v.slice(a, b).includes('\n')) { put(input, e.key + v.slice(a, b) + close); input.setSelectionRange(a + 1, b + 1); return true; }
  if (close && a === b && (!next || /[\s)\],]/.test(next)) && !insideText(line) && !(e.key === '"' && /\w$/.test(line))) { put(input, e.key + close); back(input, 1); return true; }
  if (e.key === 'Backspace' && a === b && ['()', '[]', '""'].includes((v[a - 1] ?? '') + next)) { input.setSelectionRange(a - 1, a + 1); put(input, ''); return true; }
  return false;
}
function suggest(input, mode) {
  let list = [], at = -1; const pop = popup();
  const show = (asked = false) => { const before = input.value.slice(0, input.selectionStart); list = asked || /\w\w$|\.\w*$/.test(before) ? choices(state, before, mode, { scripts, asked }).slice(0, asked ? 40 : 8) : []; at = -1; draw(); };
  const draw = () => { pop.hidden = !list.length; pop.innerHTML = listHtml(list, at); const r = input.getBoundingClientRect(); placePopup(pop, r.left, r.top, r.bottom); };
  const take = (i) => { input.focus(); fill(input, list[i]); grow(); list = []; draw(); };
  const grow = () => { if (mode === 'value') input.style.width = `${Math.max(9, input.value.length + 1)}ch`; };
  pop.onpointerdown = (e) => { e.preventDefault(); const d = e.target.closest('[data-i]'); if (d) take(+d.dataset.i); };
  input.addEventListener('input', () => { grow(); show(); }); grow(); pop.hidden = true;
  return { key(e) { // true when the key was used here
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') { show(true); return true; }
    if (pairs(e, input)) return true;
    if (pop.hidden) return false;
    if (e.key === 'Escape') { list = []; draw(); return true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % list.length; draw(); return true; }
    if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && at >= 0)) { take(Math.max(0, at)); return true; }
    return false;
  }, close() { pop.hidden = true; } };
}
function editValue(f) {
  if (f.querySelector('input')) return;
  const id = f.dataset.edit, old = f.textContent, html = f.innerHTML;
  f.innerHTML = ''; const i = Object.assign(el('input', 't'), { value: old }); i.setAttribute('aria-label', 'Value'); f.append(i); const s = suggest(i, 'value'); i.focus(); i.select();
  let done = false;
  const finish = (save) => { if (done) return; if (save && i.value.trim() && i.value !== old) { done = true; const err = setText(setValue(state, id, i.value), strict); if (!err) return s.close(); say(err); if (save !== 'blur') { done = false; return; } } done = true; s.close(); f.innerHTML = html; };
  i.onkeydown = (e) => { e.stopPropagation(); if (s.key(e)) return e.preventDefault(); if (e.key === 'Enter') { finish(true); if (done) $('view').focus({ preventScroll: true }); } else if (e.key === 'Escape') { finish(false); $('view').focus({ preventScroll: true }); } };
  i.onblur = () => finish('blur');
}
const say = (d) => { const m = messageOf(d), h = $('msg'); h.className = 'bad'; h.textContent = `${m.text} ${m.help ?? ''}`; const hint = $('hint'); hint.textContent = h.textContent; hint.style.color = '#ffb3a8'; clearTimeout(say.t); say.t = setTimeout(() => { hint.style.color = ''; hint.textContent = HINT; }, 5000); };
const HINT = $('hint').textContent;

/**
 * The menu for a new node, as in Blueprint: type any part of a name, or a whole line. Without typing, the likely next ones are on
 * top. `at` is where the node goes, `x` and `y` where the menu opens (in pixels), `from` a value that was dragged there.
 */
let menu = null;
function openMenu({ at, x, y, from, query = '' }) {
  closeMenu();
  const b = plusFor(at), v = view.getBoundingClientRect();
  if (x === undefined && b) { bring(b); const now = b.getBoundingClientRect(); x = now.left + now.width / 2; y = now.top + now.height / 2; }
  x ??= v.left + 60; y ??= v.top + 60;
  const box = Object.assign(el('div', '', '<div class="to"></div><input class="t" aria-label="Name of the node" role="combobox" aria-expanded="true" aria-controls="found" autocomplete="off" spellcheck="false"><div class="list" id="found" role="listbox"></div>'), { id: 'menu' }), i = box.querySelector('input'), list = box.querySelector('.list');
  i.placeholder = from ? `What to do with ${from}?` : 'end' in at ? 'Search an event, like tick' : 'Search a node, or type a line'; i.value = query;
  $('page').append(box);
  const page = $('page').getBoundingClientRect(), W = Math.min(380, page.width - 16), H = Math.min(400, page.height - 16);
  box.style.cssText = `width:${W}px;max-height:${H}px;left:${Math.max(8, Math.min(x - page.left, page.width - W - 8))}px;top:${Math.max(8, Math.min(y - page.top + 8, page.height - H - 8))}px`;
  let found = [], on = 0, pinned = null;
  const me = menu = { at, close, box, retarget(to) { me.at = to; pinned = null; show(); i.focus({ preventScroll: true }); } };
  const ghost = () => { // the wire that will be there
    const p = plusFor((found[on]?.at ?? me.at)), g = $('ghost'); root.querySelectorAll('.add.drop').forEach((e) => e.classList.remove('drop'));
    p?.classList.add('drop'); if (!p) { g.innerHTML = ''; return; }
    const w = $('world').getBoundingClientRect(), r = p.getBoundingClientRect(), a = (r.left + r.width / 2 - w.left) / cam.z, c = (r.top + r.height / 2 - w.top) / cam.z, m = box.getBoundingClientRect();
    const tx = (Math.max(m.left, Math.min(r.left, m.right)) - w.left) / cam.z, ty = (Math.max(m.top, Math.min(r.top, m.bottom)) - w.top) / cam.z;
    g.innerHTML = `<path d="${curve(a, c, tx, ty)}"/>`;
  };
  const show = () => {
    found = nodeChoices(state, me.at, i.value, { scripts, blueprint: bp, ...(from ? { from } : {}) });
    if (pinned && found[0]?.group === 'As typed') found = [{ ...found[0], at: pinned }];
    if (!i.value) pinned = null;
    on = 0; draw();
  };
  const draw = () => {
    let group = '';
    list.innerHTML = found.map((c, k) => { const head = c.group !== group && !i.value ? `<h4>${esc(c.group)}</h4>` : ''; group = c.group; return `${head}<div role="option" id="c${k}" aria-selected="${k === on}" class="${k === on ? 'on' : ''}" data-i="${k}" title="${esc(c.about)}" style="--c:${COLORS[c.kind] ?? '#45a045'};--k:${KITCHEN[c.kind]}"><svg viewBox="0 0 16 16"><path d="${ICONS[c.kind]}"/></svg><b>${esc(c.title)}</b><i>${esc(c.about)}</i></div>`; }).join('') || `<p>${i.value ? 'No node is called that. Enter adds it as a line, if it can be read.' : 'Nothing fits here.'}</p>`;
    i.setAttribute('aria-activedescendant', `c${on}`); $('found').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    box.querySelector('.to').innerHTML = placeText(found[on]?.at ?? me.at); ghost();
  };
  const take = (k) => {
    const c = found[k], text = c?.text ?? i.value.trim(), to = c?.at ?? me.at; if (!text) return close(true);
    if (c?.name) { i.value = text; pinned = to; show(); i.focus({ preventScroll: true }); i.setSelectionRange(...c.name); return; }
    const before = me.at.after ?? null, r = insert(to, text);
    if (r.err) { const m = messageOf(r.err); list.innerHTML = `<p class="bad">${esc(`${m.text} ${m.help ?? ''}`)}</p>`; return; }
    close(true);
    if (text === 'else') { const n = vnodes.get(before); if (n) { select(n.n.id); openMenu({ at: { into: n.n.slots.at(-1).id } }); } return; }
    if (r.node) { select(r.node); bring(vnodes.get(r.node).e); }
    // Its first value is ready for typing, unless it was typed or dragged here already.
    const f = r.field && c?.group !== 'As typed' && !from && root.querySelector(`[data-edit="${r.field}"]`); if (f) editValue(f);
  };
  function close(back) { if (menu !== me) return; menu = null; box.remove(); $('ghost').innerHTML = ''; root.querySelectorAll('.add.drop').forEach((e) => e.classList.remove('drop')); if (back) view.focus({ preventScroll: true }); }
  list.onpointerdown = (e) => { e.preventDefault(); const d = e.target.closest('[data-i]'); if (d) take(+d.dataset.i); };
  list.onpointermove = (e) => { const d = e.target.closest('[data-i]'); if (d && +d.dataset.i !== on && (e.movementX || e.movementY)) { list.querySelector('.on')?.classList.remove('on'); on = +d.dataset.i; d.classList.add('on'); box.querySelector('.to').innerHTML = placeText(found[on].at); ghost(); } };
  i.oninput = show;
  i.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (found.length) { on = (on + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; draw(); } } else if (e.key === 'Escape') { e.preventDefault(); close(true); } else if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); const p = parentOf(me.at); if (p) me.retarget(p); } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); take(on); } else if (pairs(e, i)) e.preventDefault();
  };
  i.onblur = () => setTimeout(() => { if (menu === me && !root.activeElement?.closest?.('#menu')) close(); }, 150);
  show(); i.focus({ preventScroll: true });
}
const closeMenu = () => menu?.close();
const plusFor = (at) => ('top' in at ? root.querySelector('[data-top]') : [...root.querySelectorAll('.add')].find((x) => x.dataset.at === JSON.stringify(at)) ?? null);
/** "after print, in on tick": where a new node goes, in words. */
function placeText(at) {
  if ('end' in at) return 'A new block of its own'; if ('top' in at) return 'At the top of the script';
  const name = (n) => `<b>${esc(`${n.word} ${n.target ? `${n.target.text} ` : ''}${n.title}`.trim())}</b>`;
  if ('after' in at) { const v = vnodes.get(at.after); return v ? `Goes after ${name(v.n)}` : ''; }
  for (const v of vnodes.values()) { const k = v.n.slots.findIndex((s) => s.id === at.into); if (k >= 0) { const label = v.n.kind === 'if' && k ? (nodeOf(state, at.into)?.kind === 'otherwise' ? '<b>else</b> of ' : '<b>elif</b> of ') : ''; return `Goes ${v.n.slots[k].items.length ? 'first ' : ''}inside ${label}${name(v.n)}`; } }
  return '';
}
/** The place a new node most likely belongs to: the nearest +, rather above or left of the pointer than below or right of it. */
function placeNear(x, y, ok = () => true) {
  let best = null, least = Infinity;
  for (const b of root.querySelectorAll('.add')) {
    const at = JSON.parse(b.dataset.at); if ('end' in at || !ok(at)) continue;
    const r = b.getBoundingClientRect(), dx = x - r.left - r.width / 2, dy = y - r.top - r.height / 2, d = Math.hypot(dx, dy) * (dx < -30 || dy < -30 ? 1.6 : 1);
    if (d < least) { least = d; best = at; }
  }
  return best ?? { end: true };
}
function parentOf(at) { const v = at.after ? vnodes.get(at.after)?.parent : [...vnodes.values()].find((x) => x.n.slots.some((k) => k.id === at.into)); return v && v.parent ? { after: v.n.id } : null; }
const ask = (at) => openMenu({ at });

// ---------------------------------------------------------------- pointer, keys, camera
/** The dotted ground. It moves and grows with the view; far out, the fine dots thin out so it stays calm. */
function drawDots() {
  const [fine, strong] = [0.21, 0.3];
  let g = 24 * cam.z; while (g < 15) g *= 2;
  const far = Math.max(0.12, Math.min(1, (g - 12) / 12)), dot = Math.max(0.8, Math.min(1.5, cam.z * 1.15)), big = g * 5;
  const at = (s) => `${cam.x}px ${cam.y}px/${s}px ${s}px`, spot = (r, a) => `radial-gradient(circle at 0 0,rgb(255 255 255/${a}) ${r}px,#0000 ${r + 0.6}px)`;
  if (kitchen) { // the line grid of the suite's viewports
    const lines = (size, a) => ['90deg', '180deg'].map((d) => `linear-gradient(${d},rgb(255 255 255/${a}) 1px,#0000 1px) ${at(size)}`);
    view.style.background = [...lines(big, 0.055), ...lines(g, (0.028 * far).toFixed(3))].join(',') + ',var(--bg)';
    return;
  }
  // A dot sits on the corner of its tile, so each of the four tiles around it paints one quarter.
  const quarter = (r, a) => ['0 0', '100% 0', '0 100%', '100% 100%'].map((c) => spot(r, a).replace('0 0', c));
  view.style.background = [...quarter(dot + 0.5, strong).map((b) => `${b} ${at(big)}`), ...quarter(dot, (fine * far).toFixed(3)).map((b) => `${b} ${at(g)}`)].join(',') + ',var(--bg)';
}
const view = $('view'), setCam = () => { $('world').style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`; drawDots(); };
function bring(e) { const r = e.getBoundingClientRect(), v = view.getBoundingClientRect(), p = 30; if (r.right > v.right - p) cam.x -= r.right - v.right + p; if (r.left < v.left + p) cam.x += v.left + p - r.left; if (r.bottom > v.bottom - 150) cam.y -= r.bottom - v.bottom + 150; if (r.top < v.top + p) cam.y += v.top + p - r.top; setCam(); }
/** `all`: everything on the screen, however small. Otherwise it stays large enough to read. */
function fit(all) {
  closeMenu();
  let w = 1, h = 1; for (const e of $('nodes').querySelectorAll('.n')) { const m = new DOMMatrix(getComputedStyle(e).transform); w = Math.max(w, m.e + e.offsetWidth); h = Math.max(h, m.f + e.offsetHeight); }
  const W = view.clientWidth, H = view.clientHeight; cam.z = Math.max(all === true ? 0.2 : 0.82, Math.min(1, (W - 60) / w, (H - 90) / h)); cam.x = 30; cam.y = kitchen ? 62 : 34; setCam(); drawValues();
}
function zoom(k, x, y) { const z = Math.max(0.2, Math.min(2, cam.z * k)); cam.x = x - (x - cam.x) * (z / cam.z); cam.y = y - (y - cam.y) * (z / cam.z); cam.z = z; setCam(); }
view.addEventListener('wheel', (e) => { e.preventDefault(); closeMenu(); const r = view.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0014)), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
const touch = new Map(); let gap = 0;
function drag2(e, move, cls, end) {
  touch.delete(e.pointerId); const c = { ...cam }; view.classList.add(cls);
  const on = (m) => move(m.clientX - e.clientX, m.clientY - e.clientY, c), up = (u) => { removeEventListener('pointermove', on); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); view.classList.remove(cls); end?.(Math.hypot(u.clientX - e.clientX, u.clientY - e.clientY) < 5 && u.type === 'pointerup'); };
  addEventListener('pointermove', on); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
/** Dragging over empty canvas draws a frame; what it touches is chosen. Steps of different blocks count as the step around them. */
function marquee(e, click) {
  const r = view.getBoundingClientRect(), box = el('div', ''); box.id = 'frame'; view.append(box); select(null);
  drag2(e, (dx, dy) => {
    const a = { left: Math.min(e.clientX, e.clientX + dx), top: Math.min(e.clientY, e.clientY + dy), right: Math.max(e.clientX, e.clientX + dx), bottom: Math.max(e.clientY, e.clientY + dy) };
    box.style.cssText = `left:${a.left - r.left}px;top:${a.top - r.top}px;width:${a.right - a.left}px;height:${a.bottom - a.top}px`;
    if (Math.hypot(dx, dy) < 5) return;
    let hit = [...vnodes.values()].filter((v) => { const q = v.e.getBoundingClientRect(); return q.left < a.right && q.right > a.left && q.top < a.bottom && q.bottom > a.top; });
    const depth = (v) => { let d = 0; for (let p = v.parent; p; p = p.parent) d++; return d; }, one = () => hit.every((v) => v === hit[0] || siblings(v) === siblings(hit[0]));
    while (hit.length > 1 && !one()) { const d = Math.max(...hit.map(depth)); if (!d) { hit = [hit[0]]; break; } hit = [...new Set(hit.map((v) => (depth(v) === d ? v.parent : v)))]; }
    if (!hit.length) { select(null); return; }
    const all = siblings(hit[0]), at = hit.map((v) => all.indexOf(v)); select(all[Math.min(...at)].n.id, false); if (hit.length > 1) extend(all[Math.max(...at)].n.id);
  }, 'framing', (still) => { box.remove(); view.focus({ preventScroll: true }); if (still && click) openMenu({ at: placeNear(e.clientX, e.clientY), x: e.clientX, y: e.clientY }); });
}
/**
 * Pulling a wire out of a pin. From a white pin or a +: onto a node moves that node there, onto empty space asks for a new one.
 * From a value: onto a field writes its name there, onto empty space asks what to do with it.
 */
function pull(e, { at, name, colour }) {
  const src = e.target.closest('.o,.add,b') ?? e.target, r0 = (src.querySelector?.('.f,.p') ?? src).getBoundingClientRect(), g = $('ghost'), w = () => $('world').getBoundingClientRect();
  let goal = null, moved = false, px = 0, py = 0; view.focus({ preventScroll: true });
  const put_ = (t) => { if (goal !== t) { goal?.classList.remove('goal'); goal = t; goal?.classList.add('goal'); } };
  const targetAt = (x, y) => {
    const t = root.elementFromPoint(x, y); if (!t) return null;
    if (name) return t.closest('.v[data-edit]') ?? null;
    const n = t.closest('.n[data-id]'), v = n && vnodes.get(n.dataset.id); if (!v?.parent) return null;
    for (let p = vnodes.get(at.after) ?? [...vnodes.values()].find((x) => x.n.slots.some((k) => k.id === at.into)); p; p = p.parent) if (p === v) return null; // not into itself
    return n;
  };
  drag2(e, (dx, dy) => {
    if (!moved && Math.hypot(dx, dy) < 5) return; moved = true;
    const x = e.clientX + dx, y = e.clientY + dy, o = w(), a = [(r0.left + r0.width / 2 - o.left) / cam.z, (r0.top + r0.height / 2 - o.top) / cam.z], c = [(x - o.left) / cam.z, (y - o.top) / cam.z];
    g.innerHTML = `<path class="pull" style="${colour ? `stroke:var(--${colour})` : ''}" d="${curve(...a, ...c)}"/>`; put_(targetAt(x, y));
    px = x; py = y;
  }, 'pulling', (still) => {
    const t = goal; put_(null); g.innerHTML = '';
    if (still || !moved) return name ? hintNow(`Drag ${name} onto a field to use it there, or to empty space for a new node.`) : openMenu({ at });
    if (t && name) { setText(setValue(state, t.dataset.edit, name), strict); return; }
    if (t) { if (at.after !== t.dataset.id) move([t.dataset.id], at); return; }
    if (root.elementFromPoint(px, py)?.closest('.n')) return hintNow(name ? 'Let go on a field of the node, or on empty space.' : 'It cannot go inside itself. Let go on empty space for a new node.');
    if (!name) return openMenu({ at, x: px, y: py });
    const to = placeNear(px, py, (p) => namesAt(state, p, scripts).some((n) => n.name === name));
    if ('end' in to) return hintNow(`${name} cannot be used anywhere yet. Add an event first.`);
    openMenu({ at: to, x: px, y: py, from: name });
  });
}
view.addEventListener('contextmenu', (e) => e.preventDefault());
view.addEventListener('pointerdown', (e) => {
  const t = e.target; if (t.closest('input,textarea')) return;
  // A click beside an open menu or field only closes it.
  const busy = !!menu || root.activeElement?.matches?.('input.t,textarea.t');
  touch.set(e.pointerId, e);
  if (e.button) { e.preventDefault(); return drag2(e, (dx, dy, c) => { cam.x = c.x + dx; cam.y = c.y + dy; setCam(); }, 'pan', (still) => { if (still && e.button === 2 && !busy && !t.closest('.n,.bar,.ptab')) { closeMenu(); openMenu({ at: placeNear(e.clientX, e.clientY), x: e.clientX, y: e.clientY }); } }); } // right and middle button move the view
  const add = t.closest('.add'), n = t.closest('.n');
  if (add) { e.preventDefault(); const at = JSON.parse(add.dataset.at); if (menu) return menu.retarget(at); return 'end' in at ? ask(at) : pull(e, { at }); }
  closeMenu();
  if (t.closest('[data-top]')) { e.preventDefault(); return ask({ top: true }); }
  const gone = t.closest('[data-undecl]'); if (gone) return remove([gone.dataset.undecl]);
  const wire = t.closest('.o.w'), out = wire?.querySelector('[data-out]'), src = wire?.querySelector('[data-src]'), own = t.closest('.g .r > b[data-use]');
  if (out) { e.preventDefault(); root.activeElement?.blur?.(); return pull(e, { at: { into: out.dataset.out } }); }
  if (src || own) { e.preventDefault(); root.activeElement?.blur?.(); const s_ = src ?? own.closest('.r').querySelector('[data-src]'); if (s_?.dataset.name) return pull(e, { name: s_.dataset.name, colour: /--(\w+)\)/.exec(s_.getAttribute('style'))?.[1] }); }
  if (t.closest('[data-del]')) return remove([n.dataset.id]);
  if (t.closest('[data-fold]')) { const id = n.dataset.id; if (!folded.delete(id)) folded.add(id); return build(); }
  const more = t.closest('[data-more]');
  if (more) {
    e.preventDefault();
    const id = n.dataset.id; setText(growIf(state, id, more.dataset.more), strict);
    const v = vnodes.get(id), last = v.n.slots.at(more.dataset.more === 'elif' && v.n.more.length === 1 ? -2 : -1);
    if (more.dataset.more === 'else') { select(id); return ask({ into: last.id }); }
    const f = root.querySelector(`[data-out="${last.id}"]`)?.closest('.r').querySelector('[data-edit]'); if (f) editValue(f);
    return;
  }
  const f = t.closest('[data-edit]'); if (f) { e.preventDefault(); if (n.dataset.id) select(n.dataset.id); return editValue(f); }
  const note = t.closest('[data-note]'), bar = note?.classList.contains('bar') ? note.parentNode : null;
  if (note && !bar) { e.preventDefault(); return editComment(note.dataset.note); }
  root.activeElement?.blur?.(); view.focus({ preventScroll: true });
  if (e.shiftKey && n?.dataset.id && sel) { touch.delete(e.pointerId); e.preventDefault(); return extend(n.dataset.id); }
  if (!n && !bar && !t.closest('.ptab') && e.pointerType !== 'touch') return marquee(e, !busy);
  const from = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y }; let drag = null, target = null;
  const many = n && chosen().some((x) => x.e === n) && chosen().length > 1 ? chosen() : null;
  if (n?.dataset.id) { if (!many) select(n.dataset.id); } else if (!n) select(null);
  const v = bar ? vnodes.get(note.dataset.note) : n && vnodes.get(n.dataset.id), movable = v && v.parent, held = bar ?? n;
  const onMove = (m) => {
    if (touch.size === 2) { touch.set(m.pointerId, m); const [a, b] = [...touch.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), r = view.getBoundingClientRect(); if (gap) zoom(d / gap, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top); gap = d; return; }
    const dx = m.clientX - from.x, dy = m.clientY - from.y;
    if (movable) {
      if (!drag && Math.hypot(dx, dy) < 6) return;
      if (!drag) { drag = held.cloneNode(true); drag.style.cssText += `;transform:none;left:0;top:0;z-index:8;pointer-events:none;opacity:.85`; $('nodes').append(drag); held.classList.add('lift'); if (bar) { drag.style.height = 'auto'; drag.style.width = 'auto'; } }
      const r = view.getBoundingClientRect(); drag.style.transform = `translate(${(m.clientX - r.left - cam.x) / cam.z + 14}px,${(m.clientY - r.top - cam.y) / cam.z + 14}px)`;
      target?.classList.remove('drop'); let best = 110; target = null;
      for (const b of root.querySelectorAll('.add')) { if (b.dataset.at.includes('"end"')) continue; const q = b.getBoundingClientRect(), d = Math.hypot(q.left + q.width / 2 - m.clientX, q.top + q.height / 2 - m.clientY); if (d < best) { best = d; target = b; } }
      target?.classList.add('drop');
    } else { view.classList.add('pan'); cam.x = from.cx + dx; cam.y = from.cy + dy; setCam(); }
  };
  const up = (m) => { if (!n && !bar && !busy && touch.size === 1 && m.type === 'pointerup' && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 8) setTimeout(() => openMenu({ at: placeNear(m.clientX, m.clientY), x: m.clientX, y: m.clientY })); touch.delete(m.pointerId); gap = 0; removeEventListener('pointermove', onMove); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); view.classList.remove('pan'); drag?.remove(); held?.classList.remove('lift'); if (many && !drag && m.type === 'pointerup') select(n.dataset.id); if (bar && !drag && m.type === 'pointerup' && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 6) return editComment(note.dataset.note); if (target) { const at = JSON.parse(target.dataset.at); target.classList.remove('drop'); if (m.type === 'pointerup') { move(bar ? v.group.all.map((x) => x.n.id) : many ? many.map((x) => x.n.id) : [n.dataset.id], at); } } };
  addEventListener('pointermove', onMove); addEventListener('pointerup', up); addEventListener('pointercancel', up);
});
view.addEventListener('pointerover', (e) => { const k = e.target.closest?.('[data-use]')?.dataset.use ?? e.target.closest?.('.r')?.querySelector(':scope > .o [data-src]')?.dataset.src ?? ''; if (k !== lit) { lit = k; drawValues(); } });
view.addEventListener('pointerleave', () => { lit = ''; drawValues(); });
view.addEventListener('keydown', (e) => {
  const f = e.target.closest?.('[data-edit]'); if (f && e.key === 'Enter') { e.preventDefault(); return editValue(f); }
  if (e.target !== view && !f) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && 'cxvd'.includes(key)) {
    e.preventDefault(); e.stopPropagation();
    if (key === 'v') return pasteSteps();
    if (key === 'd') { const all = chosen(); if (all[0] && !all[0].parent) return hintNow('An event or function can only be there once.'); const was = clip, last = all.at(-1); if (copySteps()) { const r = insert({ after: last.n.id }, clip); if (!r.err && r.node) select(r.node); clip = was; } return; }
    if (copySteps() && key === 'x') remove(chosen().map((x) => x.n.id));
    return;
  }
  if (e.key === ' ') { e.preventDefault(); const v = vnodes.get(sel), q = view.getBoundingClientRect(); return openMenu({ at: v ? nextOf(v) : placeNear(q.left + q.width / 2, q.top + q.height / 2) }); }
  if ((key === 'f' || e.key === 'Home') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); return fit(true); }
  if (e.key === 'Escape') { select(null); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); remove(chosen().map((x) => x.n.id)); }
  if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); comment(); return; }
  if (e.key === 'Enter' && sel) { e.preventDefault(); ask(nextOf(vnodes.get(sel))); }
  if (e.key.startsWith('Arrow') && sel) { e.preventDefault(); const v = vnodes.get(sel), sib = v.parent?.slots.find((s) => s.items.includes(v))?.items ?? [...vnodes.values()].filter((x) => !x.parent), i = sib.indexOf(v), to = { ArrowDown: sib[i + 1], ArrowUp: sib[i - 1], ArrowLeft: v.parent, ArrowRight: v.slots.flatMap((s) => s.items)[0] }[e.key]; if (to) { select(to.n.id); bring(to.e); } }
});
root.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); clearTimeout(step.t); if (source !== $('src').value) setText($('src').value); return emit('save', { text: source }); } if (!(e.ctrlKey || e.metaKey) || /INPUT|TEXTAREA/.test(root.activeElement.tagName) && root.activeElement.id !== 'src') return; const k = e.key.toLowerCase(); if (k === 'z' && !e.shiftKey) { e.preventDefault(); step(past, future); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); step(future, past); } });
function step(a, b) { if (!a.length) return; b.push(source); setText(a.pop(), { silent: true }); }
$('undo').onclick = () => step(past, future); $('redo').onclick = () => step(future, past); $('fit').onclick = () => fit(true); $('new').onclick = () => { const v = vnodes.get(sel); openMenu({ at: v ? nextOf(v) : vnodes.size ? placeNear(view.getBoundingClientRect().right, view.getBoundingClientRect().bottom) : { end: true } }); };
$('comment').onclick = comment;
$('wires').onclick = (e) => { allWires = !allWires; e.currentTarget.setAttribute('aria-pressed', allWires); drawValues(); };
const setLook = (v) => { kitchen = v === 'kitchen'; $('page').classList.toggle('kitchen', kitchen); $('look').value = kitchen ? 'kitchen' : 'unreal'; };
const setNames = (v) => { bp = v === 'blueprint'; $('names').value = bp ? 'bp' : 'recipe'; };
const tellSetting = () => emit('setting', { look: kitchen ? 'kitchen' : 'unreal', names: bp ? 'blueprint' : 'recipe' });
$('look').onchange = (e) => { setLook(e.target.value); tellSetting(); if (state) { build(); fit(); } };
$('names').onchange = (e) => { setNames(e.target.value === 'bp' ? 'blueprint' : 'recipe'); tellSetting(); if (state) build(); };
/** The text panel: an ordinary text field without colours, on top of the same text in colour. */
function colour() {
  const enums = new Set(state?.doc.script.body.filter((d) => d.kind === 'enum').map((d) => d.name)), ls = $('src').value.split('\n');
  $('hl').innerHTML = ls.map((l) => pieces(l, enums).map(([c, t]) => (c ? `<i class="${c}">${esc(t)}</i>` : esc(t))).join('')).join('\n') + '\n';
  if ($('nums').childElementCount !== ls.length) $('nums').innerHTML = ls.map((_, i) => `<b>${i + 1}</b>`).join('');
}
function marks(r) {
  const at = r.diagnostics.filter((d) => d.span && d.id !== 'R4003').map((d) => { const [a, b] = [d.span.start, Math.max(d.span.end, d.span.start + 1)], from = r.source ?? source, l = from.slice(0, a).split('\n'), n = from.slice(a, b).split('\n')[0].length || 1; return `<u class="${d.severity === 'error' ? 'bad' : 'mild'}" style="top:${(l.length - 1) * 20}px;left:${l.at(-1).length}ch;width:${n}ch"></u>`; });
  $('errs').innerHTML = at.join('');
  const bad = new Set(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.span?.line)); [...$('nums').children].forEach((e, i) => e.classList.toggle('bad', bad.has(i + 1)));
}
const writer = { list: [], at: 0, close() { this.list = []; popup().hidden = true; } };
{
  const t = $('src'), here = () => { const v = t.value, a = t.selectionStart, s = v.lastIndexOf('\n', a - 1) + 1; return { a, b: t.selectionEnd, line: v.slice(s, a), start: s, rest: v.slice(a, (v.indexOf('\n', a) + 1 || v.length + 1) - 1), before: v.slice(0, a) }; };
  const show = (asked = false) => {
    if (!state) return;
    const h = here(), now = t.value === source ? state : read(t.value, { scripts, previous: state.doc });
    writer.list = h.a === h.b ? choicesAt(now.complete ? now : state, t.value, h.a, { scripts, asked }).slice(0, asked ? 60 : 8) : []; writer.at = asked ? 0 : -1;
    draw(h);
  };
  const draw = (h = here()) => {
    const pop = popup(), c = !writer.list.length && h.a === h.b && state && callHelp(state, h.line);
    // Inside a call, with nothing to choose: which inputs it takes, and which one this is.
    const help = c ? `<p>${esc(c.name)}(${c.inputs.map((n, i) => (i === c.at ? `<b>${esc(n)}</b>` : esc(n))).join(', ')})<i>${esc(c.about)}</i></p>` : '';
    pop.hidden = !writer.list.length && !help; if (pop.hidden) return;
    pop.innerHTML = writer.list.length ? listHtml(writer.list, writer.at) : help;
    const r = t.getBoundingClientRect(), ch = $('ruler').getBoundingClientRect().width / 20, y = r.top + 14 + (h.before.split('\n').length - 1) * 20 - t.scrollTop;
    placePopup(pop, r.left + 52 + (h.line.length - (writer.list[0]?.replaces ?? 0)) * ch - t.scrollLeft, y, y + 18, !writer.list.length);
  };
  const take = (i) => { t.focus(); const c = writer.list[i]; writer.close(); fill(t, c); if (/ (name|NAME|Name)( |\()/.test(c.text)) { const e = t.selectionStart, n = /(name|NAME|Name)/.exec(c.text), from = e - c.text.length + n.index; t.setSelectionRange(from, from + 4); writer.close(); } };
  popup().addEventListener('pointerdown', (e) => { if (!writer.list.length) return; e.preventDefault(); const d = e.target.closest('[data-i]'); if (d) take(+d.dataset.i); });
  t.addEventListener('input', () => {
    colour(); follow(); clearTimeout(step.t); step.t = setTimeout(() => { if (source !== t.value) setText(t.value); }, 120);
    const h = here(), deep = tooDeep(h.before.split('\n')); // else goes back under its if by itself
    if (deep && !h.rest) { t.setSelectionRange(h.start, h.start + deep); put(t, ''); t.setSelectionRange(h.a - deep, h.a - deep); return; }
    show();
  });
  const shift = (h, by) => { // whole lines in or out, or a comment on and off
    const v = t.value, end = (v.indexOf('\n', Math.max(h.a, h.b - 1)) + 1 || v.length + 1) - 1, ls = v.slice(h.start, end).split('\n'), off = ls.every((l) => !l.trim() || /^\s*#/.test(l));
    const out = ls.map((l) => (by === '#' ? (!l.trim() ? l : off ? l.replace(/^(\s*)# ?/, '$1') : l.replace(/^(\s*)/, '$1# ')) : by > 0 ? (l ? `    ${l}` : l) : l.replace(/^ {1,4}/, ''))).join('\n');
    t.setSelectionRange(h.start, end); put(t, out); if (h.a === h.b) { const p = Math.max(h.start, h.a + out.length - (end - h.start)); t.setSelectionRange(p, p); } else t.setSelectionRange(h.start, h.start + out.length); writer.close();
  };
  t.addEventListener('keydown', (e) => {
    const h = here();
    if (writer.list.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); writer.at = (writer.at + (e.key === 'ArrowDown' ? 1 : -1) + writer.list.length + (writer.at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % writer.list.length; return draw(h); }
      // Enter is a new line, unless a suggestion was picked with the arrows. Tab takes the first one.
      if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && !e.shiftKey && writer.at >= 0)) { e.preventDefault(); return take(Math.max(0, writer.at)); }
    }
    if (e.key === 'Escape') { if (popup().hidden) return; e.stopPropagation(); return writer.close(); }
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') { e.preventDefault(); return show(true); }
    if ((e.ctrlKey || e.metaKey) && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); return shift(h, '#'); }
    if (e.key === 'Tab') { e.preventDefault(); if (e.shiftKey || h.a !== h.b) shift(h, e.shiftKey ? -1 : 1); else put(t, ' '.repeat(4 - (h.line.length % 4))); return; }
    if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); const n = newLine(h.before, h.rest); put(t, n.text); if (n.back) back(t, n.back); return; }
    if (e.key === 'Backspace' && h.a === h.b && h.line && !h.line.trim()) { e.preventDefault(); t.setSelectionRange(h.a - ((h.line.length - 1) % 4 + 1), h.a); return put(t, ''); }
    if (pairs(e, t)) e.preventDefault();
  });
  t.addEventListener('blur', () => writer.close());
  for (const k of ['click', 'keyup']) t.addEventListener(k, (e) => { if (k === 'click' || /Arrow(Left|Right)|Home|End|Page/.test(e.key)) writer.close(); });
}
$('src').addEventListener('scroll', () => { follow(); if (!popup().hidden) writer.close(); });
$('src').addEventListener('click', () => { if (!state || source !== $('src').value) return; reveal(lineAt(source, $('src').selectionStart)); });
$('tabs').onclick = (e) => { const v = e.target.dataset.v; if (!v) return; $('page').classList.toggle('text', v === 'text'); for (const b of $('tabs').children) b.setAttribute('aria-pressed', b === e.target); if (v === 'nodes' && state) { build(); fit(); } };
/** Chooses the innermost node on a line, from 0. */
function reveal(line) { let hit = null; for (const [id, v] of vnodes) { const [a, b] = range(v); if (line >= a && line <= b) hit = id; } if (hit && hit !== sel) { select(hit, false); bring(vnodes.get(hit).e); } }

return {
  get text() { return source; },
  get diagnostics() { return state?.diagnostics ?? []; },
  /** `fresh`: another script, so there is nothing to undo and the view starts from the top. */
  show(text, fresh) {
    if (fresh) { state = null; past = []; future = []; sel = null; folded.clear(); }
    if (text === source && state) return;
    setText(text, { quiet: true, silent: fresh }); if (fresh) fit();
  },
  setScripts(m) { scripts = m; if (state) { const t = source; state = null; setText(t, { quiet: true, silent: true }); } },
  setLook(v) { setLook(v); if (state) { build(); fit(); } }, setNames(v) { setNames(v); if (state) build(); },
  reveal, fit, comment, undo: () => step(past, future), redo: () => step(future, past),
};
}

export class RecipeNodeView extends HTMLElement {
  static observedAttributes = ['look', 'names', 'panels', 'bare'];
  #view; #shown = false;
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open', delegatesFocus: true });
    root.innerHTML = `<style>${css}</style><div id="page" class="page">${page}</div>`;
    this.#view = mount(this, root);
  }
  get #page() { return this.shadowRoot.getElementById('page'); }
  attributeChangedCallback(name, _, value) {
    if (name === 'look') this.#view.setLook(value ?? 'unreal'); else if (name === 'names') this.#view.setNames(value ?? 'recipe');
    else if (name === 'panels') this.#page.classList.toggle('alone', value === 'nodes'); else this.#page.classList.toggle('bare', value !== null);
  }
  /** The text of the script. Setting it from outside is an edit that can be undone; `open` starts afresh. */
  get value() { return this.#view.text; }
  set value(text) { if (this.#shown) this.#view.show(text, false); else this.open(text); }
  open(text) { this.#shown = true; this.#view.show(text, true); }
  /** Outlines of the other scripts, by name. */
  set scripts(map) { this.#view.setScripts(map); }
  get diagnostics() { return this.#view.diagnostics; }
  /** Chooses the node of a line, counted from 0. */
  reveal(line) { this.#view.reveal(line); }
  fit() { this.#view.fit(); }
  undo() { this.#view.undo(); }
  redo() { this.#view.redo(); }
}
if (!customElements.get('recipe-node-view')) customElements.define('recipe-node-view', RecipeNodeView);
