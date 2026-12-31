// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The play-throughs every target has to get right: the three samples and the scripts in tests/conformance.
import assert from 'node:assert/strict';
import { check, outline, readRepo, renderDiagnostic } from './core.ts';
import type { Played, Scenario } from './scenario.ts';

export const SCENARIOS: Record<string, Scenario[]> = {
  'samples/movement/mover.recp': [{
    name: 'movement', steps: [
      { hold: ['right', 'forward'] }, { tick: 60, dt: 1 / 60 }, { where: 'after 1 s of walking' }, { hold: [] }, { tick: 60, dt: 1 / 60 }, { where: 'after letting go' },
      { press: 'jump' }, { tick: 30, dt: 1 / 60 }, { where: 'in the air' }, { press: 'jump' }, { tick: 60, dt: 1 / 60 }, { where: 'after a jump' },
    ],
  }, { name: 'movement, slower, from a hill', self: [1, 2, 3], props: { speed: 2 }, steps: [{ hold: ['left'] }, { press: 'jump' }, { tick: 45, dt: 1 / 30 }, { where: 'end' }] }],
  'samples/inventory/inventory.recp': [{ name: 'inventory', steps: [] }, { name: 'a bigger bag', props: { max_weight: 20 }, steps: [] }],
  'samples/chase/chaser.recp': [{
    name: 'chase', self: [2, 2], actors: [{ name: 'Hero', at: [8, 8], tag: 'player' }], steps: [
      { tick: 60, dt: 1 / 30 }, { where: 'player far away' }, { put: 'Hero', at: [7.8, 3] }, { tick: 30, dt: 1 / 30 }, { where: 'player comes near' }, { tick: 120, dt: 1 / 30 }, { where: 'four seconds later' },
      { tick: 80, dt: 1 / 30 }, { destroy: 'Hero' }, { tick: 30, dt: 1 / 30 }, { where: 'player gone' },
    ],
  }],
  'tests/conformance/numbers.recp': [{ name: 'numbers', props: { power: 7 }, steps: [] }],
  'tests/conformance/text.recp': [{ name: 'text and lists', steps: [] }],
  'tests/conformance/space.recp': [{
    name: 'space', self: [1, 1], actors: [{ name: 'Foe', at: [4, 5, 2], tag: 'foe' }, { name: 'Ann', at: [0, 9], tag: 'friend' }, { name: 'Bob', at: [9, 0], tag: 'friends' }], steps: [
      { tick: 4, dt: 0.25 }, { where: 'closer' }, { tick: 2, dt: 0.25 }, { hold: ['right', 'forward'] }, { tick: 2, dt: 0.25 }, { where: 'walked' }, { hold: [] }, { tick: 8, dt: 0.25 }, { where: 'there' },
      { overlap: 'Foe' }, { overlapEnd: 'Foe' }, { press: 'jump' }, { tick: 1, dt: 0.25 }, { release: 'jump' }, { destroy: 'Foe' }, { tick: 1, dt: 0.25 },
    ],
  }, { name: 'space, alone', steps: [{ tick: 1, dt: 0.1 }] }],
  'tests/conformance/ears.recp': [{ name: 'hearing', actors: [{ name: 'Penny', at: [3, 0], tag: 'friend' }, { name: 'Cent', at: [5, 0] }], with: [{ script: 'tests/conformance/coin.recp', actor: 'Penny' }, { script: 'tests/conformance/coin.recp', actor: 'Cent' }], steps: [{ tick: 3, dt: 0.25 }] }],
  'tests/conformance/coin.recp': [{ name: 'heard by one that starts later', actors: [{ name: 'Penny', at: [3, 0], tag: 'friend' }], with: [{ script: 'tests/conformance/ears.recp', actor: 'Penny' }], steps: [{ tick: 2, dt: 0.25 }] }],
  'tests/conformance/signs.recp': [{ name: 'texts and hiding', actors: [{ name: 'Board', at: [3, 0], tag: 'board' }], steps: [{ tick: 1, dt: 0.25 }, { look: 'Board' }, { look: 'Me' }, { tick: 2, dt: 0.25 }, { look: 'Board' }, { look: 'Me' }, { destroy: 'Board' }, { tick: 1, dt: 0.25 }] }],
  'tests/conformance/names.recp': [{ name: 'names', steps: [] }],
  'tests/conformance/luck.recp': [{ name: 'luck', steps: [] }],
};

export function scenarios(): Played[] {
  const docs = new Map(Object.keys(SCENARIOS).map((p) => [p, check(readRepo(p)).doc])), scripts = new Map([...docs.values()].map((d) => [d.script.name, outline(d.script)]));
  return Object.entries(SCENARIOS).flatMap(([path, list]) => {
    const source = readRepo(path), { doc, diagnostics } = check(source, { scripts });
    assert.deepEqual(diagnostics.filter((d) => d.severity === 'error').map((d) => renderDiagnostic(d, { source })), [], path);
    return list.map((scenario) => ({ doc, scenario, scripts, others: (scenario.with ?? []).map((w) => docs.get(w.script)!) }));
  });
}
