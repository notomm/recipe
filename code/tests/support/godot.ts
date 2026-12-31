// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Plays scenarios with generated GDScript and C# in the real Godot, without a window. Set GODOT to the program, or have `godot`
// or `godot4` on the path. The same for GODOT_MONO and `godot-mono`, which is Godot .NET.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eventNames, generateCSharp, pascal } from '@kitchen-suite/recipe-transpiler-csharp';
import { generateGodot, signalOf, type GodotFiles } from '@kitchen-suite/recipe-transpiler-gdscript';
import { problemLine } from './compare.ts';
import { check, messageOf, type IrDocument, type Scripts, type Type } from './core.ts';
import type { Played } from './scenario.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const godot: string | null = [process.env['GODOT'], 'godot4', 'godot'].find((g) => g && spawnSync(g, ['--version']).status === 0) ?? null;

/** Godot .NET, and the dotnet command that builds for it: GODOT_MONO, or `godot-mono` on the path. */
export const godotMono: string | null = spawnSync('dotnet', ['--version']).status !== 0 ? null : ([process.env['GODOT_MONO'], 'godot-mono'].find((g) => g && spawnSync(g, ['--version']).status === 0) ?? null);

export function gdscript(doc: IrDocument, file: string, scripts?: Scripts): GodotFiles {
  const { files, diagnostics } = generateGodot(doc, { file, ...(scripts ? { scripts } : {}) });
  assert.ok(files, diagnostics.map((d) => messageOf(d).text).join('\n'));
  return files;
}
const runGodot = (program: string, args: string[], cwd: string): { status: number | null; text: string } => {
  const r = spawnSync(program, ['--headless', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 280_000 });
  return { status: r.status, text: `${r.stdout}${r.stderr}` };
};

/** What differs between the two languages of Godot. */
interface Language {
  program: string;
  write: (doc: IrDocument, scripts?: Scripts) => { name: string; source: string };
  event: (all: string[], name: string) => string;
  prop: (name: string) => string;
  overlap: [string, string];
  prelude: string;
}
const GDSCRIPT: Language = {
  program: godot!, write: (d, s) => { const f = gdscript(d, 'test.recp', s); return { name: f.fileName, source: f.source }; },
  event: (_, n) => signalOf(n), prop: (n) => n, overlap: ['_on_overlap', '_on_overlap_end'], prelude: 'transpiler-gdscript/prelude/recipe_prelude.gd',
};
const CSHARP: Language = {
  program: godotMono!, write: (d, s) => {
    const { files, diagnostics } = generateCSharp(d, { file: 'test.recp', ...(s ? { scripts: s } : {}) });
    assert.ok(files, diagnostics.map((x) => messageOf(x).text).join('\n'));
    return { name: files.fileName, source: files.source };
  },
  event: (all, n) => eventNames(all).get(n)!, prop: pascal, overlap: ['OnOverlap', 'OnOverlapEnd'], prelude: 'transpiler-csharp/prelude/RecipePrelude.cs',
};

/** The enum somewhere in a type, as Godot sees it: numbers for the names. */
const itemsOf = (doc: IrDocument, t: Type): Record<string, number> | null => {
  const name = t.t === 'enum' ? t.name : null, d = doc.script.body.find((x) => x.kind === 'enum' && x.name === name);
  return d?.kind === 'enum' ? Object.fromEntries(d.items.map((x, i) => [x, i])) : null;
};

/** The test project in a temporary folder, with these scripts in it. */
function inProject<X>(l: Language, files: { name: string; source: string }[], work: (dir: string) => X): X {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-godot-'));
  try {
    cpSync(join(root, 'tests/godot-fixture'), dir, { recursive: true, filter: (p) => !p.endsWith('csharp') });
    mkdirSync(join(dir, 'gen'));
    for (const p of new Set([GDSCRIPT.prelude, l.prelude])) cpSync(join(root, 'packages', p), join(dir, 'gen', p.split('/').at(-1)!));
    for (const f of files) writeFileSync(join(dir, 'gen', f.name), f.source);
    if (l === CSHARP) {
      cpSync(join(root, 'tests/godot-fixture/csharp'), dir, { recursive: true });
      // The packages that come with Godot, so nothing has to be downloaded.
      const packages = join(dirname(programPath(l.program)), 'GodotSharp/Tools/nupkgs');
      if (existsSync(packages)) writeFileSync(join(dir, 'nuget.config'), `<configuration><packageSources><clear/><add key="godot" value="${packages}"/></packageSources></configuration>`);
      const b = spawnSync('dotnet', ['build', '-nologo', '-v', 'q', '-clp:NoSummary'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
      assert.equal(b.status, 0, [...new Set(b.stdout.split('\n').filter((x) => x.includes('error')))].slice(0, 30).join('\n') || b.stdout + b.stderr);
      if (process.env['RECIPE_SHOW_WARNINGS']) console.log([...new Set(b.stdout.split('\n').filter((x) => x.includes('warning')))].join('\n'));
    }
    return work(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const programPath = (p: string): string => realpathSync(existsSync(p) ? p : (process.env['PATH'] ?? '').split(delimiter).map((d) => join(d, p)).find((x) => existsSync(x)) ?? p);

function playIn(l: Language, all: Played[]): string[] {
  const files = new Map<string, string>();
  const plays = all.map(({ doc, scenario: s, others = [], scripts: known }) => {
    const scripts = [doc, ...others].map((d, i) => {
      const f = l.write(d, known), events = d.script.body.filter((x) => x.kind === 'event');
      files.set(f.name, f.source);
      return {
        file: f.name, actor: i ? s.with![i - 1]!.actor : 'Me', props: i ? {} : Object.fromEntries(Object.entries(s.props ?? {}).map(([k, v]) => [l.prop(k), v])),
        events: events.map((x) => ({ name: x.name, signal: l.event(events.map((e) => e.name), x.name), enums: x.params.map((q) => (q.type ? itemsOf(d, q.type) : null)) })),
      };
    });
    return { actors: [{ name: 'Me', at: s.self ?? [0, 0] }, ...(s.actors ?? [])], scripts, steps: s.steps, overlap: l.overlap[0], overlapEnd: l.overlap[1] };
  });
  return inProject(l, [...files].map(([name, source]) => ({ name, source })), (dir) => {
    writeFileSync(join(dir, 'scenarios.json'), JSON.stringify(plays));
    const run = runGodot(l.program, ['--path', dir, '--fixed-fps', '60'], dir), out = join(dir, 'out.json');
    assert.deepEqual(run.text.split('\n').filter((x) => /^(SCRIPT )?ERROR|Unhandled|Exception:/.test(x)).slice(0, 20), [], `Godot complained:\n${run.text.slice(0, 6000)}`);
    assert.ok(existsSync(out), run.text.slice(0, 4000));
    return (JSON.parse(readFileSync(out, 'utf8')) as { notes: string[]; lines: string[]; emits: string[]; problems: string[] }[])
      .map((o) => [...o.notes, ...o.lines, ...o.emits, ...o.problems.map((x) => problemLine(...(x.split(' @@ ') as [string, string])))].join('\n'));
  });
}
export const playGodot = (all: Played[]): string[] => playIn(GDSCRIPT, all);
export const playCSharp = (all: Played[]): string[] => playIn(CSHARP, all);

/** tests/godot-fixture/world.gd: real physics, touching, keys and navigation. */
export function checkWorld(language: 'gdscript' | 'csharp'): void {
  const l = language === 'csharp' ? CSHARP : GDSCRIPT;
  const text = inProject(l, [l.write(check(readFileSync(join(root, 'tests/godot-fixture/world.recp'), 'utf8')).doc)], (dir) => runGodot(l.program, ['--path', dir, '--fixed-fps', '60', 'res://world.tscn'], dir).text);
  const line = text.split('\n').find((x) => x.startsWith('RESULT '));
  assert.ok(line, text.slice(0, 4000));
  assert.doesNotMatch(text, /ERROR/);
  const w = JSON.parse(line.slice(7)) as { lines: string[]; walker: number[]; keys: number[]; passer: number[]; path: number[]; west: number };
  const near = (a: number[], b: number[], what: string): void => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]!) < 0.12, `${what}: ${a.join(', ')}`));
  // 7 seconds at (2, 0, -2) per second: stopped by the wall at x = 2.65, but not slowed down by it.
  near(w.walker, [2.65, 0, -14], 'slides along the wall');
  near(w.keys, [-1.59, 0, -1.41], 'walks with D and W, not faster on the diagonal');
  near(w.path, [-11, 0, 16.5], 'arrives');
  assert.ok(w.west < -18.9, `goes around the hole: ${w.west}`);
  for (const x of ['zone: touches Passer', 'zone: lets go of Passer', 'zone: touches Walker', 'keys: jump', 'keys: jump over', 'zone hears path from Path', 'there hears path from Path']) assert.equal(w.lines.filter((y) => y === x).length, 1, x);
  assert.deepEqual(w.lines.filter((x) => x.startsWith('problem')), []);
}
