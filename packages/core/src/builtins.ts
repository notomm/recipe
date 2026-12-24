// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Everything a script can use without declaring it. The checker, the interpreter, the docs, completion and hover all read
// this table; a transpiler has to know how to write each entry, and a test holds it to that.
import { listOf, optional, T, typeText, type Type } from './types.ts';

/**
 * Placeholders: N is int or float (int only if every N is int), V is float, vec2 or vec3, D is vec2 or vec3, `any` is anything, `place` is an actor or a vec3.
 * For list and map members, `item`, `key` and `value` are the types inside it.
 */
export type Hole = { hole: 'N' | 'V' | 'D' | 'any' | 'item' | 'item-read' | 'items' | 'key' | 'keys' | 'value' | 'values' | 'same' | 'place' };
export type SigType = Type | Hole;
export interface SigParam {
  name: string;
  type: SigType;
  /** The word that may stand before this value instead of a comma: `to` in dist(a to b). */
  join?: string;
  /** May be left out. */
  optional?: true;
}
export interface Builtin {
  name: string;
  params: SigParam[];
  returns: SigType;
  /** One line for hover and the manual. */
  doc: string;
  /** Same inputs, same result, nothing else happens: allowed in constants and property defaults. */
  fixed?: true;
  /** Changes the list, map or actor it is called on. */
  changes?: true;
}
export interface Member { name: string; type: SigType; doc: string; canSet?: true }

const TYPES: Record<string, SigType> = {
  ...T, 'actor?': optional(T.actor), 'int?': optional(T.int), 'list of actor': listOf(T.actor), 'list of vec3': listOf(T.vec3), 'list of vec2': listOf(T.vec2),
  ...Object.fromEntries((['N', 'V', 'D', 'any', 'item', 'item-read', 'items', 'key', 'keys', 'value', 'values', 'same', 'place'] as const).map((h) => [h, { hole: h }])),
};
const typeNamed = (s: string): SigType => { const t = TYPES[s.trim()]; if (!t) throw new Error(`builtin table: ${s}`); return t; };

/** Reads "name(a: float to b: float) -> float | what it does". A word between two inputs is their joining word. */
function sig(line: string, extra: Partial<Builtin> = {}): Builtin {
  const m = /^(\w+)\((.*?)\)(?: -> ([^|]+))? \| (.+)$/.exec(line)!;
  const params: SigParam[] = [];
  for (const p of (m[2] ?? '').matchAll(/(?:, |^| (to|by|at|in|around|from|within) )(\w+)(\??): ((?:list of )?[\w-]+\??)/g)) {
    params.push({ name: p[2]!, type: typeNamed(p[4]!), ...(p[1] ? { join: p[1] } : {}), ...(p[3] ? { optional: true as const } : {}) });
  }
  return { name: m[1]!, params, returns: m[3] ? typeNamed(m[3]) : T.nothing, doc: m[4]!, ...extra };
}
const table = <X extends { name: string }>(xs: X[]): ReadonlyMap<string, X> => new Map(xs.map((x) => [x.name, x]));
const fixed = { fixed: true } as const, changes = { changes: true } as const;

export const FUNCTIONS = table([
  sig('abs(x: N) -> N | How far a number is from 0: 5 for 5 and for -5.', fixed),
  sig('min(a: N, b: N) -> N | The smaller of two numbers.', fixed),
  sig('max(a: N, b: N) -> N | The bigger of two numbers.', fixed),
  sig('clamp(x: N from low: N to high: N) -> N | x, but never below low or above high.', fixed),
  sig('sign(x: float) -> int | Which side of 0 a number is on: 1 above, -1 below, 0 for 0.', fixed),
  sig('floor(x: float) -> int | Rounds down.', fixed),
  sig('ceil(x: float) -> int | Rounds up.', fixed),
  sig('round(x: float) -> int | Rounds to the nearest whole number. Halves go away from zero.', fixed),
  sig('root(x: float) -> float | Square root: the number that gives x when multiplied by itself. 0 for negative numbers.', fixed),
  sig('pow(x: float, power: float) -> float | x multiplied by itself, power times.', fixed),
  sig('sin(degrees: float) -> float | Sine of an angle in degrees.', fixed),
  sig('cos(degrees: float) -> float | Cosine of an angle in degrees.', fixed),
  sig('angle(y: float, x: float) -> float | Angle of the direction (x, y) in degrees, from -180 to 180.', fixed),
  sig('lerp(a: V to b: V at t: float) -> V | The value between a and b: a at 0%, b at 100%.', fixed),

  sig('vec2(x: float, y: float) -> vec2 | A 2D vector.', fixed),
  sig('vec3(x: float, y: float, z: float) -> vec3 | A 3D vector, in the axes of the engine.', fixed),
  sig('dist(a: D to b: D) -> float | Distance between two points.', fixed),
  sig('dot(a: D, b: D) -> float | How much two directions agree. For directions of length 1: 1 the same way, 0 sideways, -1 opposite.', fixed),
  sig('angle_between(a: D, b: D) -> float | The angle between two directions in degrees, from 0 to 180.', fixed),
  sig('same_way(a: D, b: D) -> bool | Do two directions point roughly the same way? Up to 45 degrees apart.', fixed),
  sig('opposite_way(a: D, b: D) -> bool | Do two directions point roughly opposite ways?', fixed),
  sig('cross(a: vec3, b: vec3) -> vec3 | A direction that is sideways to both.', fixed),
  sig('move_to(from: V to goal: V by distance: float) -> V | from, moved towards goal by at most this distance. Never goes past it. Only works out the value; use move to move an actor.', fixed),
  sig('smooth_to(from: V to goal: V at speed: float, dt?: float) -> V | from, eased towards goal: fast at first, then slower. The same at any frame rate.'),
  sig('flat(v: vec3) -> vec3 | v without its up part.', fixed),
  sig('from_ground(v: vec2) -> vec3 | A point on the ground: x goes right, y goes forward.', fixed),
  sig('to_ground(v: vec3) -> vec2 | How far right (x) and forward (y) a point is.', fixed),
  sig('meters(n: float) -> float | n metres in the units of the engine: 1 in Godot, 100 in Unreal.', fixed),

  sig('rand(low: float to high: float) -> float | A random number between low and high.'),
  sig('rand_int(low: int to high: int) -> int | A random whole number, both ends included.'),
  sig('chance(p: float) -> bool | True this often: chance(20%) is true one time in five.'),

  sig('log(value: any) | Writes a value to the output window.'),
  sig('time() -> float | Seconds since the game started.'),
  sig('held(action: text) -> bool | Is this input action held down now?'),
  sig('axis(minus: text, plus: text) -> float | -1 to 1 from two input actions.'),
  sig('direction_from_keys(left: text, right: text, back: text, forward: text) -> vec2 | Which way four input actions point together: only right held gives (1, 0), right and left cancel out.'),
  // Commands without vectors. Distances and speeds are in metres, in every engine.
  sig('go_to(goal: place at speed: float, dt?: float) -> bool | Walks self to an actor or point, around obstacles. Speed in metres per second. True once it is there.'),
  sig('go_toward(target: place at speed: float) | Moves self straight towards an actor or point, and stops there. Speed in metres per second.'),
  sig('go_away_from(target: place at speed: float) | Moves self straight away from an actor or point. Speed in metres per second.'),
  sig('walk_with_keys(left: text, right: text, back: text, forward: text at speed: float) | Walks self with four input actions. Speed in metres per second.'),
  sig('distance_to(target: place) -> float | How many metres self is from an actor or point, measured along the ground.'),
  sig('is_near(target: place within distance: float) -> bool | Is self at most this many metres away?'),
  sig('is_facing(target: place) -> bool | Is an actor or point in front of self, up to 45 degrees to either side?'),
  sig('move(by: vec3) | Moves self by this much, stopping at walls.'),
  sig('look_at(target: place) | Turns self to face an actor or point, staying upright.'),
  sig('nav_path(from: vec3 to goal: vec3) -> list of vec3 | The way to goal on the navigation mesh. Empty if there is none.'),
  sig('grid_path(from: vec2 to goal: vec2 in size: vec2 around walls: list of vec2) -> list of vec2 | The shortest way on a grid whose cells start at (1, 1), without from itself. Empty if there is none.', fixed),
  sig('find(tag: text) -> actor? | The first actor with this tag, or none.'),
  sig('find_all(tag: text) -> list of actor | Every actor with this tag.'),
  sig('destroy(target: actor) | Removes an actor from the game.'),
  sig('set_text(target: actor to text: any) | Shows a text on an actor: on its text object, or above it if it has none.'),
  sig('set_visible(target: actor to visible: bool) | Shows or hides an actor. It can still be touched while it is hidden.'),
  sig('restart_level() | Starts the level again from the beginning.'),
]);

export const CONSTANTS = table<{ name: string; type: Type; doc: string }>([
  { name: 'PI', type: T.float, doc: '3.14159…' },
  { name: 'UP', type: T.vec3, doc: 'The up direction, length 1.' },
  { name: 'RIGHT', type: T.vec3, doc: 'The right direction, length 1.' },
  { name: 'FORWARD', type: T.vec3, doc: 'The forward direction, length 1.' },
]);

export type Holder = 'vec2' | 'vec3' | 'list' | 'dictionary' | 'text' | 'actor';
const m = (name: string, type: string, doc: string, canSet?: true): Member => ({ name, type: typeNamed(type), doc, ...(canSet ? { canSet } : {}) });

export const MEMBERS: Record<Holder, ReadonlyMap<string, Member>> = {
  vec2: table([m('x', 'float', 'The x part.', true), m('y', 'float', 'The y part.', true), m('length', 'float', 'How long the vector is.'), m('direction', 'same', 'Which way it points: the same direction, made exactly 1 long. Zero stays zero.')]),
  vec3: table([m('x', 'float', 'The x part.', true), m('y', 'float', 'The y part.', true), m('z', 'float', 'The z part.', true), m('length', 'float', 'How long the vector is.'), m('direction', 'same', 'Which way it points: the same direction, made exactly 1 long. Zero stays zero.')]),
  list: table([m('count', 'int', 'How many items there are.'), m('is_empty', 'bool', 'True when there are no items.'), m('first', 'item-read', 'The first item.'), m('last', 'item-read', 'The last item.')]),
  dictionary: table([m('count', 'int', 'How many entries there are.'), m('is_empty', 'bool', 'True when there are no entries.'), m('keys', 'keys', 'A list of the keys. Their order is not promised.'), m('values', 'values', 'A list of the values. Their order is not promised.')]),
  text: table([m('length', 'int', 'How many characters there are.'), m('is_empty', 'bool', 'True for "".'), m('uppercase', 'text', 'In capital letters.'), m('lowercase', 'text', 'In small letters.')]),
  actor: table([m('pos', 'vec3', 'Where the actor is. Setting it moves the actor at once, through walls.', true), m('forward', 'vec3', 'Where the actor is facing, length 1.'), m('name', 'text', 'The name of the actor.')]),
};

export const METHODS: Record<Holder, ReadonlyMap<string, Builtin>> = {
  vec2: table<Builtin>([]),
  vec3: table<Builtin>([]),
  list: table([
    sig('add(item: item) | Puts an item at the end.', changes),
    sig('insert(item: item at position: int) | Puts an item at a position and moves the rest back.', changes),
    sig('remove(item: item) | Removes the first item equal to this one, if there is one.', changes),
    sig('remove_at(position: int) | Removes the item at a position.', changes),
    sig('clear() | Removes everything.', changes),
    sig('sort() | Puts numbers or text in order, smallest first.', changes),
    sig('reverse() | Turns the order around.', changes),
    sig('shuffle() | Mixes the order at random.', changes),
    sig('has(item: item) -> bool | Is this item in the list?'),
    sig('find(item: item) -> int? | The position of an item, or none.'),
    sig('pick_random() -> item-read | A random item.'),
    sig('join(between: text) -> text | The items of a list of text as one text.'),
  ]),
  dictionary: table([
    sig('has(key: key) -> bool | Is there an entry with this key?'),
    sig('remove(key: key) | Removes an entry, if there is one.', changes),
    sig('clear() | Removes everything.', changes),
  ]),
  text: table([sig('has(part: text) -> bool | Does the text contain this part?')]),
  actor: table([sig('has_tag(tag: text) -> bool | Does the actor have this tag?')]),
};

/** The handlers an engine calls. */
export const EVENTS: ReadonlyMap<string, { name: string; args: { name: string; type: Type }[]; filter?: true; doc: string }> = table([
  { name: 'start', args: [], doc: 'Once, when the actor enters the game.' },
  { name: 'tick', args: [{ name: 'dt', type: T.float }], doc: 'Every frame. dt is the time since the last one, in seconds.' },
  { name: 'end', args: [], doc: 'Once, when the actor leaves the game.' },
  { name: 'press', args: [], filter: true as const, doc: 'When an input action is pressed: on press "jump"' },
  { name: 'release', args: [], filter: true as const, doc: 'When an input action is let go: on release "jump"' },
  { name: 'overlap', args: [{ name: 'other', type: T.actor }], doc: 'When another actor touches this one.' },
  { name: 'overlap_end', args: [{ name: 'other', type: T.actor }], doc: 'When another actor stops touching this one.' },
]);

/** Second accepted spellings of built-in names. A script keeps the one its author used; everything else goes through the lookups below. */
export const ALSO_CALLED = {
  functions: {
    print: 'log', linear_interpolate: 'lerp', absolute: 'abs', distance_from_zero: 'abs', sqrt: 'root', square_root: 'root', power: 'pow', distance: 'dist',
    stick: 'direction_from_keys', sideways: 'cross',
  },
  members: { empty: 'is_empty', upper: 'uppercase', lower: 'lowercase', unit: 'direction', normalized: 'direction', how_many: 'count', size: 'count', length: 'count' },
  methods: { pick: 'pick_random', in_group: 'has_tag' },
  events: { exit: 'end', remove: 'end' },
} as const satisfies Record<string, Record<string, string>>;
const main = (names: Record<string, string>, n: string): string => (Object.hasOwn(names, n) ? names[n]! : n);
export const eventName = (n: string): string => main(ALSO_CALLED.events, n);
export const findFunction = (n: string): Builtin | undefined => FUNCTIONS.get(main(ALSO_CALLED.functions, n));
export const findMember = (h: Holder, n: string): Member | undefined => MEMBERS[h].get(n) ?? MEMBERS[h].get(main(ALSO_CALLED.members, n)); // a vector and a text have a length of their own
export const findMethod = (h: Holder, n: string): Builtin | undefined => METHODS[h].get(main(ALSO_CALLED.methods, n));
export const findEvent = (n: string): ReturnType<typeof EVENTS.get> => EVENTS.get(eventName(n));
/** Functions that may also start with the word from: dist(from a to b). */
const FROM = new Set(['dist', 'lerp', 'move_to', 'smooth_to', 'rand', 'rand_int', 'nav_path', 'grid_path']);
export const startsWithFrom = (name: string): boolean => FROM.has(main(ALSO_CALLED.functions, name));

/** Functions whose `at` may be spelled out: go_to(foe at speed 4). */
export const takesSpeed = (name: string): boolean => !!findFunction(name)?.params.some((p) => p.join === 'at' && p.name === 'speed');

/** The joining words of a call: for each input after the first, the word or undefined. Null when it has none. */
export function joinsOf(kind: 'call' | 'method', name: string): (string | undefined)[] | null {
  const b = kind === 'call' ? findFunction(name) : Object.values(METHODS).map((m) => m.get(main(ALSO_CALLED.methods, name))).find(Boolean);
  const joins = b?.params.slice(1).map((p) => p.join) ?? [];
  return joins.some(Boolean) ? joins : null;
}

const HOLES: Record<Hole['hole'], string> = {
  N: 'float', V: 'float or vector', D: 'vector', any: 'anything', item: 'item', 'item-read': 'item', items: 'list', key: 'key', keys: 'list of keys', value: 'value', values: 'list of values', same: 'vector', place: 'actor or vec3',
};
export const sigTypeText = (t: SigType): string => ('hole' in t ? HOLES[t.hole] : typeText(t));
/** "clamp(x: float, low: float, high: float) -> float", for hover, completion and the manual. */
export function signatureText(b: Builtin): string {
  const params = b.params.map((p, i) => `${i === 0 ? '' : p.join ? ` ${p.join} ` : ', '}${p.name}${p.optional ? '?' : ''}: ${sigTypeText(p.type)}`).join('');
  return `${b.name}(${params})${'t' in b.returns && b.returns.t === 'nothing' ? '' : ` -> ${sigTypeText(b.returns)}`}`;
}
