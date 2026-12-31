// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Types as the checker sees them, and how they are written.
import type { TypeRef } from './ast.ts';

/** `unknown` means an earlier error or a type still being worked out: it agrees with everything, so one mistake gives one message. */
export type Type = TypeRef | { t: 'unknown' } | { t: 'none' } | { t: 'nothing' } | { t: 'list' | 'array'; item: Type } | { t: 'dictionary'; key: Type; value: Type } | { t: 'optional'; of: Type };

export const T = {
  float: { t: 'float' }, int: { t: 'int' }, bool: { t: 'bool' }, text: { t: 'text' }, vec2: { t: 'vec2' }, vec3: { t: 'vec3' }, actor: { t: 'actor' },
  unknown: { t: 'unknown' }, none: { t: 'none' }, nothing: { t: 'nothing' },
} as const satisfies Record<string, Type>;
export const listOf = (item: Type): Type => ({ t: 'list', item });
export const arrayOf = (item: Type): Type => ({ t: 'array', item });
/** Lists and arrays are one kind of value. They only differ in how they count: a list from 1, an array from 0. */
export type ListLike = Extract<Type, { t: 'list' | 'array' }>;
export const isList = (t: Type): t is ListLike => t.t === 'list' || t.t === 'array';
export const mapOf = (key: Type, value: Type): Type => ({ t: 'dictionary', key, value });
export const optional = (of: Type): Type => (of.t === 'optional' || of.t === 'unknown' || of.t === 'none' ? of : { t: 'optional', of });

export function sameType(a: Type, b: Type): boolean {
  if (a.t !== b.t && !(isList(a) && isList(b))) return false;
  if (isList(a) && isList(b)) return sameType(a.item, b.item);
  if (a.t === 'dictionary' && b.t === 'dictionary') return sameType(a.key, b.key) && sameType(a.value, b.value);
  if (a.t === 'optional' && b.t === 'optional') return sameType(a.of, b.of);
  if (a.t === 'enum' && b.t === 'enum') return a.name === b.name;
  return true;
}

/** Writes a type the way a script does. */
export function typeText(t: Type): string {
  switch (t.t) {
    case 'list': case 'array': return 'brackets' in t && t.brackets ? `${t.t}(${typeText(t.item)})` : `${t.t} of ${typeText(t.item)}`;
    case 'dictionary': if ('brackets' in t && t.brackets) return `${('word' in t && t.word) || t.t}(${typeText(t.key)}: ${typeText(t.value)})`; return `${('word' in t && t.word) || t.t} of ${typeText(t.key)} to ${typeText(t.value)}`;
    case 'optional': return (isList(t.of) || t.of.t === 'dictionary') && !('brackets' in t.of && t.of.brackets) ? `(${typeText(t.of)})?` : `${typeText(t.of)}?`;
    case 'enum': return t.name;
    case 'unknown': return 'unknown';
    default: return ('word' in t && t.word) || t.t;
  }
}

/** Can a value of type `from` go where `to` is expected? The only automatic changes are int to float, and T to T?. */
export function fits(from: Type, to: Type): boolean {
  if (from.t === 'unknown' || to.t === 'unknown') return true;
  if (to.t === 'optional') return from.t === 'none' || fits(from.t === 'optional' ? from.of : from, to.of);
  if (from.t === 'int' && to.t === 'float') return true;
  if (isList(from) && isList(to)) return invariant(from.item, to.item);
  if (from.t === 'dictionary' && to.t === 'dictionary') return invariant(from.key, to.key) && invariant(from.value, to.value);
  return sameType(from, to);
}

/** Inside a list or map the types must be equal: a list of int is not a list of float in any target language. */
function invariant(a: Type, b: Type): boolean {
  if (a.t === 'unknown' || b.t === 'unknown') return true;
  if (isList(a) && isList(b)) return invariant(a.item, b.item);
  if (a.t === 'dictionary' && b.t === 'dictionary') return invariant(a.key, b.key) && invariant(a.value, b.value);
  if (a.t === 'optional' && b.t === 'optional') return invariant(a.of, b.of);
  return sameType(a, b);
}

/** The smallest type that holds both, or null. */
export function join(a: Type, b: Type): Type | null {
  if (a.t === 'unknown') return b;
  if (b.t === 'unknown') return a;
  if (a.t === 'none') return optional(b);
  if (b.t === 'none') return optional(a);
  if (a.t === 'optional' || b.t === 'optional') {
    const inner = join(a.t === 'optional' ? a.of : a, b.t === 'optional' ? b.of : b);
    return inner && optional(inner);
  }
  if (isList(a) && isList(b)) { const item = joinInside(a.item, b.item); return item && { t: a.t as 'list' | 'array', item }; }
  if (a.t === 'dictionary' && b.t === 'dictionary') {
    const key = joinInside(a.key, b.key), value = joinInside(a.value, b.value);
    return key && value && mapOf(key, value);
  }
  if (fits(a, b)) return b;
  if (fits(b, a)) return a;
  return null;
}
const joinInside = (a: Type, b: Type): Type | null => (invariant(a, b) ? (hasUnknown(a) ? b : a) : null);

export function hasUnknown(t: Type): boolean {
  switch (t.t) {
    case 'unknown': return true;
    case 'list': case 'array': return hasUnknown(t.item);
    case 'dictionary': return hasUnknown(t.key) || hasUnknown(t.value);
    case 'optional': return hasUnknown(t.of);
    default: return false;
  }
}

/** Whether a variable of this type can start without a value (0, false, "", an empty list, none). An actor cannot. */
export const hasDefault = (t: Type): boolean => t.t !== 'actor' && t.t !== 'none' && t.t !== 'nothing';

/** What reading an item gives: the item, or `actor?` for types with no value to fall back on. */
export const itemRead = (t: Type): Type => (t.t === 'actor' ? optional(t) : t);

/** Types that can be a map key: the ones every target can hash the same way. */
export const canBeKey = (t: Type): boolean => ['int', 'text', 'enum', 'actor', 'unknown'].includes(t.t);
