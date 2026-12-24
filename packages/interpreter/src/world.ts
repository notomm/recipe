// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { seededRandom } from '@kitchen-suite/recipe-core';
import { add, vec, type Actor, type Value, type Vec } from './values.ts';

export interface WorldOptions {
  /** Which way is up, and how many units a metre is. `godot` is Y up and 1; `unreal` is Z up and 100. */
  engine?: 'godot' | 'unreal';
  seed?: number;
  /** Where a move ends up. By default nothing is in the way. */
  collide?: (from: Vec, to: Vec) => Vec;
  /** The navigation mesh. By default a straight line. */
  navigate?: (from: Vec, goal: Vec) => Vec[];
}

/** A stand-in for a game engine: actors, input, time and a log, all under the control of the test. */
export class World {
  readonly up: Vec; readonly right: Vec; readonly forward: Vec; readonly meter: number;
  readonly actors: Actor[] = [];
  readonly held = new Set<string>();
  readonly log: string[] = [];
  readonly random: () => number;
  readonly collide: (from: Vec, to: Vec) => Vec;
  readonly navigate: (from: Vec, goal: Vec) => Vec[];
  /** The scripts that are running, for events between them. */
  readonly hearing: { hear: (script: string, event: string, args: Value[], sender: Actor) => void }[] = [];
  time = 0;
  /** How often a script asked to start the level again. */
  restarts = 0;
  /** How long the current frame took. */
  dt = 0;

  constructor(o: WorldOptions = {}) {
    const unreal = o.engine === 'unreal';
    this.up = unreal ? vec(0, 0, 1) : vec(0, 1, 0);
    this.right = unreal ? vec(0, 1, 0) : vec(1, 0, 0);
    this.forward = unreal ? vec(1, 0, 0) : vec(0, 0, -1);
    this.meter = unreal ? 100 : 1;
    this.random = seededRandom(o.seed ?? 1);
    this.collide = o.collide ?? ((_, to) => to);
    this.navigate = o.navigate ?? ((_, goal) => [goal]);
  }

  spawn(name: string, pos: Vec = vec(0, 0, 0), ...tags: string[]): Actor {
    const a: Actor = { name, tags, pos, forward: this.forward, alive: true };
    this.actors.push(a);
    return a;
  }
  find(tag: string): Actor[] { return this.actors.filter((a) => a.alive && a.tags.includes(tag)); }
  move(a: Actor, by: Vec): void { a.pos = this.collide(a.pos, add(a.pos, by)); }
}
