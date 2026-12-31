// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// How Recipe values look while the reference interpreter runs. Vectors and enum values never change in place;
// lists and maps do, so they are copied whenever they are stored (in Recipe they are values, not references).

export interface Vec { readonly x: number; readonly y: number; readonly z?: number }
export interface EnumValue { readonly of: string; readonly item: string }
export interface Actor { name: string; tags: string[]; pos: Vec; forward: Vec; alive: boolean; text?: string; hidden?: boolean }
export type Value = number | boolean | string | null | Vec | EnumValue | Actor | Value[] | Map<Value, Value>;

export const isActor = (v: Value): v is Actor => typeof v === 'object' && v !== null && 'alive' in v;
export const isVec = (v: Value): v is Vec => typeof v === 'object' && v !== null && 'x' in v;
const isEnum = (v: Value): v is EnumValue => typeof v === 'object' && v !== null && 'item' in v;

export function copy(v: Value): Value {
  if (Array.isArray(v)) return v.map(copy);
  if (v instanceof Map) return new Map([...v].map(([k, x]) => [k, copy(x)]));
  return v;
}

/** An actor that was destroyed counts as none. */
export const alive = (v: Value): Value => (isActor(v) && !v.alive ? null : v);

export function same(a: Value, b: Value): boolean {
  a = alive(a); b = alive(b);
  if (a !== null && b !== null && isVec(a) && isVec(b)) return a.x === b.x && a.y === b.y && a.z === b.z;
  if (a !== null && b !== null && isEnum(a) && isEnum(b)) return a.of === b.of && a.item === b.item;
  return a === b;
}

/** How a value looks inside text. Every target must write it the same way: at most 3 decimals, no trailing zeros. */
export function show(v: Value): string {
  if (v === null) return 'none';
  if (typeof v === 'number') { const s = ((Math.sign(v) * Math.floor(Math.abs(v) * 1000 + 0.5)) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; }
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return `list(${v.map(show).join(', ')})`;
  if (v instanceof Map) return `dictionary(${[...v].map(([k, x]) => `${show(k)}: ${show(x)}`).join(', ')})`;
  if (isVec(v)) return `(${[v.x, v.y, ...(v.z === undefined ? [] : [v.z])].map(show).join(', ')})`;
  if (isEnum(v)) return v.item;
  return v.alive ? v.name : 'none';
}

export const vec = (x: number, y: number, z?: number): Vec => (z === undefined ? { x, y } : { x, y, z });
const zip = (a: Vec, b: Vec, f: (p: number, q: number) => number): Vec => (a.z === undefined ? vec(f(a.x, b.x), f(a.y, b.y)) : vec(f(a.x, b.x), f(a.y, b.y), f(a.z, b.z ?? 0)));
export const add = (a: Vec, b: Vec): Vec => zip(a, b, (p, q) => p + q);
export const sub = (a: Vec, b: Vec): Vec => zip(a, b, (p, q) => p - q);
export const scale = (a: Vec, n: number): Vec => zip(a, a, (p) => p * n);
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y + (a.z ?? 0) * (b.z ?? 0);
export const length = (a: Vec): number => Math.sqrt(dot(a, a));
export const unit = (a: Vec): Vec => { const l = length(a); return l > 1e-8 ? scale(a, 1 / l) : scale(a, 0); };
