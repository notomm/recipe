// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// What the built-in functions do. This file is the definition: a target that disagrees with it is wrong.
import { add, dot, isActor, length, scale, same, show, sub, unit, vec, copy, type Actor, type Value, type Vec } from './values.ts';
import type { World } from './world.ts';

export interface Context { world: World; self: Actor }
type Fn = (c: Context, ...args: never[]) => Value | void;

const rad = Math.PI / 180;
const both = <V extends number | Vec>(a: V, b: V, n: (x: number, y: number) => number, v: (x: Vec, y: Vec) => Vec): V =>
  (typeof a === 'number' ? n(a, b as number) : v(a as Vec, b as Vec)) as V;
const mix = (a: Vec, b: Vec, t: number): Vec => add(a, scale(sub(b, a), t));
export const roundAway = (x: number): number => { const r = Math.sign(x) * Math.floor(Math.abs(x) + 0.5); return r === 0 ? 0 : r; };
/** Remainder with the sign of the divisor, so -1 % 4 is 3: counting backwards wraps around. */
export const modulo = (a: number, b: number): number => { const r = a % b; return r !== 0 && (r < 0) !== (b < 0) ? r + b : r === 0 ? 0 : r; };

function moveTo<V extends number | Vec>(a: V, b: V, step: number): V {
  const s = Math.max(0, step);
  return both(a, b, (x, y) => (Math.abs(y - x) <= s ? y : x + Math.sign(y - x) * s), (x, y) => { const d = sub(y, x), l = length(d); return l <= s || l === 0 ? y : add(x, scale(d, s / l)); });
}

/**
 * Breadth-first search over cells (1, 1) to size, moving in 4 directions. Neighbours are tried in the order right, left,
 * forward (+y), back, and the first way found wins, so every target returns the same path among equally short ones.
 */
export function gridPath(from: Vec, goal: Vec, size: Vec, walls: Vec[]): Vec[] {
  const w = roundAway(size.x), h = roundAway(size.y);
  const cell = (v: Vec): number => { const x = roundAway(v.x), y = roundAway(v.y); return x < 1 || y < 1 || x > w || y > h ? -1 : (y - 1) * w + (x - 1); };
  const start = cell(from), end = cell(goal);
  if (start < 0 || end < 0 || start === end) return [];
  const blocked = new Set(walls.map(cell));
  if (blocked.has(end)) return [];
  const came = new Map<number, number>([[start, -1]]);
  const queue = [start];
  for (let at = 0; at < queue.length && !came.has(end); at++) {
    const c = queue[at]!, x = c % w, y = Math.floor(c / w);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      const n = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || blocked.has(n) || came.has(n)) continue;
      came.set(n, c);
      queue.push(n);
    }
  }
  if (!came.has(end)) return [];
  const path: Vec[] = [];
  for (let c = end; c !== start; c = came.get(c)!) path.push(vec((c % w) + 1, Math.floor(c / w) + 1));
  return path.reverse();
}

type Place = Actor | Vec;
/** A place is an actor or a point. */
const at = (p: Place): Vec => (isActor(p) ? p.pos : p);
/** The angle between two directions in degrees. */
const between = (a: Vec, b: Vec): number => { const l = length(a) * length(b); return l > 0 ? Math.acos(Math.min(1, Math.max(-1, dot(a, b) / l))) / rad : 0; };
const ground = (w: World, v: Vec): Vec => sub(v, scale(w.up, dot(v, w.up)));
const table = <T extends Record<string, Fn>>(t: T): Record<string, (c: Context, ...a: Value[]) => Value | void> => t as never;

export const functions = table({
  abs: (_, x: number) => Math.abs(x), min: (_, a: number, b: number) => Math.min(a, b), max: (_, a: number, b: number) => Math.max(a, b),
  clamp: (_, x: number, low: number, high: number) => Math.min(Math.max(x, low), high),
  sign: (_, x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0), floor: (_, x: number) => Math.floor(x), ceil: (_, x: number) => Math.ceil(x), round: (_, x: number) => roundAway(x),
  root: (_, x: number) => Math.sqrt(Math.max(0, x)), pow: (_, x: number, p: number) => x ** p,
  sin: (_, d: number) => Math.sin(d * rad), cos: (_, d: number) => Math.cos(d * rad), angle: (_, y: number, x: number) => Math.atan2(y, x) / rad,
  lerp: (_, a: number | Vec, b: number | Vec, t: number) => both(a, b, (x, y) => x + (y - x) * t, (x, y) => mix(x, y, t)),
  vec2: (_, x: number, y: number) => vec(x, y), vec3: (_, x: number, y: number, z: number) => vec(x, y, z),
  dist: (_, a: Vec, b: Vec) => length(sub(a, b)), dot: (_, a: Vec, b: Vec) => dot(a, b),
  angle_between: (_, a: Vec, b: Vec) => between(a, b), same_way: (_, a: Vec, b: Vec) => between(a, b) <= 45 + 1e-9, opposite_way: (_, a: Vec, b: Vec) => between(a, b) >= 135 - 1e-9,
  cross: (_, a: Vec, b: Vec) => vec(a.y * b.z! - a.z! * b.y, a.z! * b.x - a.x * b.z!, a.x * b.y - a.y * b.x),
  move_to: (_, a: number | Vec, b: number | Vec, step: number) => moveTo(a, b, step),
  smooth_to: ({ world }, a: number | Vec, b: number | Vec, speed: number, dt = world.dt) => { const t = 1 - Math.exp(-speed * dt); return both(a, b, (x, y) => x + (y - x) * t, (x, y) => mix(x, y, t)); },
  flat: ({ world }, v: Vec) => ground(world, v),
  from_ground: ({ world }, v: Vec) => add(scale(world.right, v.x), scale(world.forward, v.y)),
  to_ground: ({ world }, v: Vec) => vec(dot(v, world.right), dot(v, world.forward)),
  meters: ({ world }, n: number) => n * world.meter,
  rand: ({ world }, a: number, b: number) => a + (b - a) * world.random(),
  rand_int: ({ world }, a: number, b: number) => (b <= a ? a : a + Math.floor(world.random() * (b - a + 1))),
  chance: ({ world }, p: number) => world.random() < p,
  log: ({ world }, v: Value) => { world.log.push(show(v)); },
  time: ({ world }) => world.time,
  held: ({ world }, a: string) => world.held.has(a),
  axis: ({ world }, minus: string, plus: string) => (world.held.has(plus) ? 1 : 0) - (world.held.has(minus) ? 1 : 0),
  direction_from_keys: ({ world }, l: string, r: string, b: string, f: string) => {
    const on = (a: string): number => (world.held.has(a) ? 1 : 0), v = vec(on(r) - on(l), on(f) - on(b)), n = length(v);
    return n > 1 ? scale(v, 1 / n) : v;
  },
  move: ({ world, self }, by: Vec) => { world.move(self, by); },
  look_at: ({ world, self }, to: Place) => { const d = ground(world, sub(at(to), self.pos)); if (length(d) > 1e-8) self.forward = unit(d); },
  go_to: ({ world, self }, to: Place, speed: number, dt = world.dt) => {
    const goal = at(to);
    let step = speed * world.meter * dt;
    // The points of a navigation mesh lie on the floor and an actor's position does not, so only the way along the ground counts.
    for (const p of world.navigate(self.pos, goal)) {
      const way = ground(world, sub(p, self.pos)), d = length(way);
      world.move(self, d <= step ? way : scale(way, step / d));
      step -= d;
      if (step <= 0) break;
    }
    return length(ground(world, sub(goal, self.pos))) < 0.01 * world.meter;
  },
  go_toward: ({ world, self }, to: Place, speed: number) => { world.move(self, sub(moveTo(self.pos, add(self.pos, ground(world, sub(at(to), self.pos))), speed * world.meter * world.dt), self.pos)); },
  go_away_from: ({ world, self }, from: Place, speed: number) => { world.move(self, scale(unit(ground(world, sub(self.pos, at(from)))), speed * world.meter * world.dt)); },
  walk_with_keys: (c, l: string, r: string, b: string, f: string, speed: number) => {
    const { world, self } = c, v = functions['direction_from_keys']!(c, l, r, b, f) as Vec;
    world.move(self, scale(add(scale(world.right, v.x), scale(world.forward, v.y)), speed * world.meter * world.dt));
  },
  distance_to: ({ world, self }, to: Place) => length(ground(world, sub(at(to), self.pos))) / world.meter,
  is_near: ({ world, self }, to: Place, d: number) => length(ground(world, sub(at(to), self.pos))) / world.meter <= d,
  is_facing: ({ world, self }, to: Place) => between(ground(world, self.forward), ground(world, sub(at(to), self.pos))) <= 45 + 1e-9,
  nav_path: ({ world }, a: Vec, b: Vec) => world.navigate(a, b),
  grid_path: (_, a: Vec, b: Vec, size: Vec, walls: Vec[]) => gridPath(a, b, size, walls),
  find: ({ world }, tag: string) => world.find(tag)[0] ?? null,
  find_all: ({ world }, tag: string) => world.find(tag),
  destroy: (_, a: Actor) => { a.alive = false; },
  set_text: (_, a: Actor, v: Value) => { a.text = show(v); },
  set_visible: (_, a: Actor, visible: boolean) => { a.hidden = !visible; },
  restart_level: ({ world }) => { world.restarts++; },
});

export const listMethods = table({
  add: (_, l: Value[], v: Value) => { l.push(copy(v)); }, clear: (_, l: Value[]) => { l.length = 0; }, reverse: (_, l: Value[]) => { l.reverse(); },
  remove: (_, l: Value[], v: Value) => { const i = l.findIndex((q) => same(q, v)); if (i >= 0) l.splice(i, 1); },
  sort: (_, l: (number | string)[]) => { l.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); },
  shuffle: ({ world }, l: Value[]) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(world.random() * (i + 1)); [l[i], l[j]] = [l[j]!, l[i]!]; } },
  has: (_, l: Value[], v: Value) => l.some((q) => same(q, v)),
  join: (_, l: string[], between: string) => l.join(between),
});
export const dictionaryMethods = table({
  has: (_, m: Map<Value, Value>, k: Value) => m.has(k), remove: (_, m: Map<Value, Value>, k: Value) => { m.delete(k); }, clear: (_, m: Map<Value, Value>) => { m.clear(); },
});

/** Reads a part of a value: v.x, list.count, actor.pos. */
export function readMember(v: Value, name: string): Value {
  if (typeof v === 'string') return name === 'length' ? [...v].length : name === 'is_empty' ? v === '' : name === 'uppercase' ? v.toUpperCase() : v.toLowerCase();
  if (Array.isArray(v)) return name === 'count' ? v.length : v.length === 0;
  if (v instanceof Map) return name === 'count' ? v.size : name === 'is_empty' ? v.size === 0 : name === 'keys' ? [...v.keys()] : [...v.values()].map(copy);
  if (isActor(v)) return name === 'pos' ? v.pos : name === 'forward' ? v.forward : v.name;
  const u = v as Vec;
  return name === 'length' ? length(u) : name === 'direction' ? unit(u) : u[name as 'x']!;
}
