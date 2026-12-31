// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Comparing the trace of a target with the one of the reference interpreter.

/** What the preludes report, as the message IDs of the interpreter. */
const PROBLEMS: [string, string][] = [['There is no item', 'R6001'], ['Divided by zero', 'R6002'], ['This loop ran', 'R6003'], ['This actor no longer', 'R6006'], ['A step of 0', 'R6007']];
export const problemLine = (text: string, node: string): string => `error ${PROBLEMS.find(([p]) => text.startsWith(p))?.[1] ?? text} at ${node}`;

/** A target may meet two problems in one line in another order. */
export const sorted = (trace: string): string => { const lines = trace.trimEnd().split('\n'), bad = (l: string): boolean => l.startsWith('error '); return [...lines.filter((l) => !bad(l)), ...lines.filter(bad).sort()].join('\n'); };

const NUMBER = /-?\d+(?:\.\d+)?/g;
/** Godot keeps vectors in 32 bits, so the last decimal may differ. Gives the first line that differs by more, or null. */
export function difference(got: string, want: string): string | null {
  const a = sorted(got).split('\n'), b = sorted(want).split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? '(nothing)', y = b[i] ?? '(nothing)';
    if (x === y) continue;
    const p = x.match(NUMBER) ?? [], q = y.match(NUMBER) ?? [];
    const near = x.replace(NUMBER, '0') === y.replace(NUMBER, '0') && p.length === q.length && p.every((n, k) => Math.abs(+n - +q[k]!) <= 0.0021 + Math.abs(+n) * 1e-5);
    if (!near) return `line ${i + 1}\n  got  ${x}\n  want ${y}`;
  }
  return null;
}
