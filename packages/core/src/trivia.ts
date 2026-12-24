// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The one tidy form for comments and blank lines. Parser, codec and builder all pass through here.

/** Blank lines collapse to one. `blockStart`: no blank line right after a header. `blockEnd`: none at the very end. */
export function tidyLines(lines: string[], opts: { blockStart?: boolean; blockEnd?: boolean }): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (l === '' && (out.length ? out.at(-1) === '' : opts.blockStart)) continue;
    out.push(l);
  }
  if (opts.blockEnd) while (out.at(-1) === '') out.pop();
  return out;
}

/** Turns any text into comment lines that can be written safely. */
export function commentLines(text: string): string[] {
  return text.split(/\r\n|[\n\r\u2028\u2029]/).map((l) => (l.trim() === '' ? '#' : l.startsWith('#') ? l.trimEnd() : `# ${l.trimEnd()}`));
}

export const isCommentLine = (l: unknown): l is string => typeof l === 'string' && /^#[^\n\r]*$/.test(l) && l === l.trimEnd();
