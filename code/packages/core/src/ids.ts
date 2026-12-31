// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Node IDs: random, never derived from position or content, so they survive edits around them.

export type IdSource = () => string;

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** IDs like "n4k2x9qap". Pass a random source to get a repeatable sequence in tests. */
export function randomIds(random: () => number = Math.random): IdSource {
  return () => {
    let id = 'n';
    for (let i = 0; i < 9; i++) id += ALPHABET[Math.floor(random() * 36)];
    return id;
  };
}

/** A small repeatable random generator (mulberry32), used by tests and by the interpreter's `rand`. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
