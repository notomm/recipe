// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The commands. Exit codes: 0 fine, 1 the scripts have mistakes (or need formatting), 2 the command itself was wrong.
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { check, decode, encode, hasErrors, makeDiagnostic, messageOf, outline, parse, print, RECIPE_VERSION, renderDiagnostic, type Diagnostic, type IrDocument, type Outline } from '@kitchen-suite/recipe-core';
import { compare, findModule, generate, makeFolder, prelude, projectOf, TARGETS, usualOut, type Made, type Target } from './build.ts';

export interface Output { out: (s: string) => void; err: (s: string) => void }

const HELP = `Recipe ${RECIPE_VERSION}

  recipe check  [files or folders]    find mistakes
  recipe format [files or folders]    put scripts in the standard layout
  recipe sync   [files or folders]    write or update the .recp.ir.json next to each script
  recipe build  --target=<engine> [--out=<folder>] [files or folders]
                                      write engine code. Engines: unreal (C++ for Unreal Engine 5),
                                      godot (GDScript for Godot 4), csharp (C# for Godot 4 .NET)

  recipe serve  --root=<project>      the compiler for the Godot and Unreal plugins, and the node view for a browser

  --check    format, sync, build: change nothing, fail if something would change
  --json     check: print the problems as JSON
  --out=     build: where the code goes. Without it: recipe in a Godot project, Source/<Module>/Recipe in an Unreal one
  --module=  build for unreal: the C++ module, if it is not the one of the folder (the nearest .Build.cs)
  --force    build: also overwrite files that were changed by hand
  --version  --help

Without files, the current folder is searched for .recp files.`;

const SKIP = new Set(['node_modules', 'dist', '.git', '.godot', 'Intermediate', 'Binaries', 'Saved']);

/** The other scripts a list of files can listen to: all scripts of their projects. */
export function outlinesFor(files: string[]): Map<string, Outline> {
  const scripts = new Map<string, Outline>(), project: string[] = [];
  for (const dir of new Set(files.map(projectOf))) search(dir, project);
  for (const f of new Set([...files, ...project].map((p) => resolve(p)))) { const { script } = parse(readFileSync(f, 'utf8')).doc; if (!scripts.has(script.name)) scripts.set(script.name, outline(script)); }
  return scripts;
}

export function run(argv: string[], io: Output): number {
  const flags = new Set(argv.filter((a) => a.startsWith('-'))), rest = argv.filter((a) => !a.startsWith('-'));
  if (flags.has('--version') || flags.has('-v')) { io.out(RECIPE_VERSION); return 0; }
  const command = rest.shift();
  if (flags.has('--help') || flags.has('-h')) { io.out(HELP); return 0; }
  if (!command) { io.err(HELP); return 2; }
  const allowed: Record<string, string[]> = { check: ['--json'], format: ['--check'], sync: ['--check'], build: ['--check', '--force', '--target', '--out', '--module'] };
  if (!Object.hasOwn(allowed, command)) { io.err(`Unknown command: ${command}\n\n${HELP}`); return 2; }

  const value = (name: string): string | undefined => [...flags].find((f) => f.startsWith(`${name}=`))?.slice(name.length + 1) || undefined;
  const target = value('--target'); let out = value('--out');
  const odd = [...flags].find((f) => !allowed[command]!.includes(f.split('=')[0]!) || (command !== 'build' && f.includes('=')));
  if (odd) { io.err(`Unknown option for ${command}: ${odd}`); return 2; }
  if (command === 'build') {
    if (!TARGETS.includes(target as Target)) { io.err(`Pick a target: ${TARGETS.map((t) => `--target=${t}`).join(', ')}`); return 2; }
    out ??= usualOut(target as Target, projectOf(join(rest[0] && existsSync(rest[0]) && statSync(rest[0]).isDirectory() ? rest[0] : dirname(rest[0] ?? '.'), 'x.recp'))) ?? undefined;
    if (!out) { io.err(`Say where the files go, for example: --out=${target === 'unreal' ? 'Source/MyGame/Recipe' : 'recipe'}`); return 2; }
    if (target !== 'unreal' && value('--module')) { io.err('--module is only for unreal.'); return 2; }
  }
  const module = target === 'unreal' ? (value('--module') ?? findModule(out!)) : null;
  if (target === 'unreal' && !module) { io.err(`There is no .Build.cs in or above ${out}, so name the C++ module: --module=MyGame`); return 2; }
  if (module && !/^[A-Za-z_]\w*$/.test(module)) { io.err(`Not a module name: ${module}`); return 2; }

  const files: string[] = [];
  for (const p of rest.length ? rest : ['.']) {
    if (!existsSync(p)) { io.err(`Not found: ${p}`); return 2; }
    if (statSync(p).isDirectory()) search(p, files);
    else if (p.endsWith('.recp')) files.push(p);
    else { io.err(`Not a .recp file: ${p}`); return 2; }
  }
  if (!files.length) { io.err('No .recp files found.'); return 2; }

  // What the scripts of a project know of each other: their events.
  const scripts = command === 'check' || command === 'build' ? outlinesFor(files) : new Map<string, Outline>();

  let errors = 0, warnings = 0, changes = 0;
  const report: unknown[] = [], made: Made[] = [], names = new Map<string, string>();
  for (const file of files) {
    const source = readFileSync(file, 'utf8'), name = relative('.', file) || file;
    const side = readSidecar(file);
    const r = check(source, { ...(side.doc ? { previous: side.doc } : {}), ...(command === 'check' || command === 'build' ? { scripts } : {}) });
    const built = command === 'build' && !hasErrors(r.diagnostics) && !side.diagnostics.length ? generate(target as Target, r.doc, file, out!, module, scripts) : null;
    // The generator knows nodes, the reader wants lines.
    const late = (built?.diagnostics ?? []).filter((d) => d.severity === 'error').map((d) => { const span = d.node && r.spans.get(d.node)?.span; return span ? { ...d, span } : d; });
    const problems = [...late, ...side.diagnostics, ...(command === 'check' || command === 'build' ? r.diagnostics : r.diagnostics.filter((d) => /^R1/.test(d.id)))];
    errors += problems.filter((d) => d.severity === 'error').length;
    warnings += problems.filter((d) => d.severity === 'warning').length;
    if (flags.has('--json')) report.push(...problems.map((d) => ({ file: name, ...d, message: messageOf(d) })));
    else for (const d of problems) io.err(renderDiagnostic(d, { file: name, source }));
    // Files with writing mistakes are never rewritten: the tree would be missing lines.
    if (command === 'check' || !r.complete || side.diagnostics.length) continue;

    const text = print(r.doc);
    const updates: [string, string, string][] = [];
    if (command === 'format' && text !== source) updates.push([file, text, `${name}: formatted`]);
    // Generated code names nodes, and their names live in the .ir.json: without it, every build would look like a change.
    if (command === 'sync' || (command === 'build' && built?.files.length)) { const ir = encode(r.doc); if (ir !== side.text) updates.push([`${file}.ir.json`, ir, `${name}.ir.json: ${side.text === null ? 'made' : 'updated'}`]); }
    if (built?.files.length) {
      const twin = names.get(built.name.toLowerCase());
      if (twin) { errors++; io.err(`${name}: error: has the same script name as ${twin}, and every class needs its own.`); }
      else { names.set(built.name.toLowerCase(), name); made.push(...built.files); }
    }
    for (const [path, content, done] of updates) {
      changes++;
      if (flags.has('--check')) io.err(`${done.split(':')[0]}: needs ${command === 'format' ? 'formatting: recipe format' : `an update: recipe ${command}`}`);
      else { replaceFile(path, content); io.out(done); }
    }
  }
  if (made.length) made.unshift(prelude(target as Target, out!));
  let kept = 0;
  for (const f of made) {
    const name = relative('.', f.path) || f.path, state = compare(f);
    if (state === 'same') continue;
    if ((state === 'edited' || state === 'foreign') && !flags.has('--force')) {
      kept++;
      io.err(state === 'edited' ? `${name}: warning: was changed by hand, so it was left alone. Move the change to the .recp file, or overwrite it with --force.` : `${name}: warning: was not made by Recipe, so it was left alone. Rename it, or overwrite it with --force.`);
      continue;
    }
    changes++;
    if (flags.has('--check')) { io.err(`${name}: needs an update: recipe build`); continue; }
    makeFolder(dirname(f.path));
    replaceFile(f.path, f.text);
    io.out(`${name}: ${state === 'new' ? 'made' : 'updated'}`);
  }
  if (flags.has('--json')) io.out(JSON.stringify(report, null, 2));
  else {
    const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
    io.out(`${count(files.length, 'script')}, ${count(errors, 'error')}${command === 'check' ? `, ${count(warnings, 'warning')}` : ''}`);
  }
  return errors || kept || (changes && flags.has('--check')) ? 1 : 0;
}

export function search(dir: string, out: string[]): void {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) search(join(dir, e.name), out); }
    else if (e.name.endsWith('.recp')) out.push(join(dir, e.name));
  }
}

export function readSidecar(file: string): { doc: IrDocument | null; text: string | null; diagnostics: Diagnostic[] } {
  const path = `${file}.ir.json`;
  if (!existsSync(path)) return { doc: null, text: null, diagnostics: [] };
  try {
    const text = readFileSync(path, 'utf8');
    return { text, ...decode(text) };
  } catch (e) { return { doc: null, text: '', diagnostics: [makeDiagnostic('R5002', { why: (e as Error).message })] }; }
}

/** Writes next to the file first, so a crash halfway never leaves half a script. */
export function replaceFile(path: string, content: string): void {
  const temp = `${path}.tmp`;
  writeFileSync(temp, content);
  renameSync(temp, path);
}
