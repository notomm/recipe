// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { check, outline } from '../dist/recipe-node-view.js';
import { samples } from './samples.js';

const view = document.getElementById('view'), pick = document.getElementById('pick');
const saved = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
view.setAttribute('look', saved('recipe-look') ?? 'unreal'); view.setAttribute('names', saved('recipe-names') === 'blueprint' ? 'blueprint' : 'recipe');
view.addEventListener('setting', (e) => { view.setAttribute('look', e.detail.look); try { localStorage.setItem('recipe-look', e.detail.look); localStorage.setItem('recipe-names', e.detail.names); } catch { /* fine without */ } });
view.scripts = new Map(Object.values(samples).map((s) => outline(check(s).doc.script)).map((o) => [o.name, o]));
pick.append(...Object.keys(samples).map((k) => new Option(k)));
pick.onchange = () => view.open(samples[pick.value]);

const start = async (d) => { await document.fonts?.ready; if (d?.pick) pick.value = d.pick; view.open(typeof d?.source === 'string' ? d.source : samples[pick.value]); };
window.claude?.hot?.snapshot(() => ({ source: view.value, pick: pick.value }));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
