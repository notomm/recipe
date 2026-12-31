// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Runs inside the panel: the node view, and messages to the extension.
import '@kitchen-suite/recipe-node-view';

interface View extends HTMLElement { value: string; scripts: Map<string, unknown>; open(text: string): void; reveal(line: number): void }
declare function acquireVsCodeApi(): { postMessage: (m: unknown) => void };
type ToPage = { do: 'show'; text: string; fresh: boolean; scripts: { name: string; events: [string, unknown][] }[] } | { do: 'reveal'; line: number };

const host = acquireVsCodeApi(), view = document.getElementById('view') as View;
let known = '';
window.addEventListener('message', ({ data: m }: MessageEvent<ToPage>) => {
  if (m.do === 'reveal') return view.reveal(m.line);
  const scripts = JSON.stringify(m.scripts);
  if (scripts !== known) { known = scripts; view.scripts = new Map(m.scripts.map((s) => [s.name, { name: s.name, events: new Map(s.events) }])); }
  if (m.fresh) view.open(m.text); else view.value = m.text;
});
view.addEventListener('change', (e) => host.postMessage({ do: 'change', text: (e as CustomEvent<{ text: string }>).detail.text }));
view.addEventListener('cursor', (e) => host.postMessage({ do: 'cursor', line: (e as CustomEvent<{ line: number }>).detail.line }));
view.addEventListener('save', () => host.postMessage({ do: 'save' }));
view.addEventListener('setting', (e) => { const d = (e as CustomEvent<{ look: string; names: string }>).detail; view.setAttribute('look', d.look); host.postMessage({ do: 'setting', ...d }); });
host.postMessage({ do: 'ready' });
