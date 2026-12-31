// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// One play-through of a script, described once and played by the interpreter and by every target.
import { show, Runner, vec, World } from '@kitchen-suite/recipe-interpreter';
import type { IrDocument, Scripts } from './core.ts';

/** Metres to the right, forward and up. */
type Spot = [right: number, forward: number, up?: number];
export type Step =
  | { tick: number; dt: number } | { press: string } | { release: string } | { hold: string[] }
  | { overlap: string } | { overlapEnd: string } | { put: string; at: Spot } | { destroy: string }
  /** Writes down what an actor shows, and how often the level was started again. */
  | { look: string }
  /** Writes down where the script's own actor is. */
  | { where: string };
export interface Scenario {
  name: string;
  self?: Spot;
  actors?: { name: string; at: Spot; tag?: string }[];
  props?: Record<string, number>;
  /** More scripts in the same world: which file, on which actor. They start and tick after the first one. */
  with?: { script: string; actor: string }[];
  steps: Step[];
}

export interface Played { doc: IrDocument; scenario: Scenario; /** The scripts of `with`. */ others?: IrDocument[]; scripts?: Scripts }

/** Frame times are floats in the engines. */
export const frame = (dt: number): number => Math.fround(dt);

/** The run as text: notes, log, events, then problems with the node they belong to. */
export function play({ doc, scenario: s, others = [], scripts }: Played, engine: 'unreal' | 'godot' = 'unreal'): string {
  const world = new World({ engine }), m = world.meter, at = ([r, f, u = 0]: Spot) => (engine === 'unreal' ? vec(f * m, r * m, u * m) : vec(r, u, -f));
  const self = world.spawn('Me', at(s.self ?? [0, 0]));
  for (const a of s.actors ?? []) world.spawn(a.name, at(a.at), ...(a.tag ? [a.tag] : []));
  const find = (n: string) => world.actors.find((a) => a.name === n)!;
  const more = others.map((o, i) => new Runner(o, { world, self: find(s.with![i]!.actor), ...(scripts ? { scripts } : {}), maxLoops: 1_000_000 }));
  const r = new Runner(doc, { world, self, ...(scripts ? { scripts } : {}), maxLoops: 1_000_000, ...(s.props ? { props: s.props } : {}) }).start();
  for (const m of more) m.start();
  const notes: string[] = [];
  for (const x of s.steps) {
    if ('tick' in x) for (let i = 0; i < x.tick; i++) { r.tick(frame(x.dt)); for (const m of more) m.fire('tick', undefined, frame(x.dt)); }
    else if ('press' in x) r.press(x.press);
    else if ('release' in x) r.release(x.release);
    else if ('hold' in x) { world.held.clear(); for (const a of x.hold) world.held.add(a); }
    else if ('overlap' in x) r.fire('overlap', undefined, find(x.overlap));
    else if ('overlapEnd' in x) r.fire('overlap_end', undefined, find(x.overlapEnd));
    else if ('put' in x) find(x.put).pos = at(x.at);
    else if ('destroy' in x) find(x.destroy).alive = false;
    else if ('look' in x) { const a = find(x.look); notes.push(`${x.look}: ${a.text ?? ''} ${a.hidden ? 'hidden' : 'shown'} ${world.restarts}`); }
    else notes.push(`${x.where}: ${show(self.pos)} ${show(self.forward)}`);
  }
  for (const x of [r, ...more]) x.fire('end');
  return [...notes, ...world.log, ...r.emitted.map((e) => `emit ${e.text}`), ...r.errors.map((e) => `error ${e.id} at ${e.node ?? ''}`)].join('\n');
}
