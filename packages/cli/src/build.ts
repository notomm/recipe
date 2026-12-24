// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Writes engine code. Files that somebody changed by hand are never overwritten without --force, and files that did not change
// are not touched, so the engine only compiles what is new.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectGenerated, RECIPE_VERSION, sealGenerated, type Diagnostic, type IrDocument, type Scripts } from '@kitchen-suite/recipe-core';
import { generateCSharp } from '@kitchen-suite/recipe-transpiler-csharp';
import { generateGodot } from '@kitchen-suite/recipe-transpiler-gdscript';
import { generateUnreal } from '@kitchen-suite/recipe-transpiler-unreal-cpp';

export interface Made { path: string; text: string }
export interface Generated { files: Made[]; diagnostics: Diagnostic[]; /** The class, which only one script can have. */ name: string }
export type Target = 'unreal' | 'godot' | 'csharp';
export const TARGETS: readonly Target[] = ['unreal', 'godot', 'csharp'];

/** The module a folder belongs to: the name of the nearest .Build.cs. */
export function findModule(folder: string): string | null {
  for (let dir = resolve(folder); ; dir = dirname(dir)) {
    const rules = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith('.Build.cs')) : undefined;
    if (rules) return rules.slice(0, -'.Build.cs'.length);
    if (dirname(dir) === dir) return null;
  }
}

export function generate(target: Target, doc: IrDocument, file: string, out: string, module: string | null, scripts: Scripts): Generated {
  const options = { file: basename(file), scripts };
  if (target === 'unreal') {
    const { files: f, diagnostics } = generateUnreal(doc, { ...options, module: module! });
    return { diagnostics, name: f?.baseName ?? '', files: f ? [{ path: join(out, `${f.baseName}.h`), text: f.header }, { path: join(out, `${f.baseName}.cpp`), text: f.source }] : [] };
  }
  const { files: f, diagnostics } = target === 'godot' ? generateGodot(doc, options) : generateCSharp(doc, options);
  return { diagnostics, name: f?.className ?? '', files: f ? [{ path: join(out, f.fileName), text: f.source }] : [] };
}

/** Set when everything is in one file: the helpers and the page of the node view, by name. */
declare const RECIPE_FILES: Record<string, string>;
export const bundled: Record<string, string> | null = typeof RECIPE_FILES === 'undefined' ? null : RECIPE_FILES;

/** The helpers that generated code needs, copied next to it. */
export function prelude(target: Target, out: string): Made {
  const [pack, name] = target === 'unreal' ? ['unreal-cpp', 'RecipePrelude.h'] : target === 'godot' ? ['gdscript', 'recipe_prelude.gd'] : ['csharp', 'RecipePrelude.cs'];
  const text = bundled?.[name!] ?? readFileSync(fileURLToPath(new URL(`../prelude/${name}`, import.meta.resolve(`@kitchen-suite/recipe-transpiler-${pack}`))), 'utf8');
  return { path: join(out, name!), text: sealGenerated(text.replaceAll('\r\n', '\n'), { file: 'the Recipe package', recipeVersion: RECIPE_VERSION, comment: target === 'godot' ? '#' : '//' }) };
}

/** The folder of the game a script is part of: the nearest one with a project file. Without one, the folder of the script. */
export function projectOf(file: string): string {
  const start = dirname(resolve(file));
  for (let dir = start; dirname(dir) !== dir; dir = dirname(dir)) if (readdirSync(dir).some((f) => f === 'project.godot' || f.endsWith('.uproject'))) return dir;
  return start;
}

/** Where code goes when nobody said: `recipe` in a Godot project, `Source/<Module>/Recipe` in an Unreal one. */
export function usualOut(target: Target, project: string): string | null {
  if (target !== 'unreal') return existsSync(join(project, 'project.godot')) ? join(project, 'recipe') : null;
  const source = join(project, 'Source'), own = existsSync(source) ? readdirSync(source).filter((d) => existsSync(join(source, d, `${d}.Build.cs`))) : [];
  const name = readdirSync(project).find((f) => f.endsWith('.uproject'))?.slice(0, -'.uproject'.length), pick = own.find((d) => d === name) ?? own[0];
  return pick ? join(source, pick, 'Recipe') : null;
}

/** What has to happen to a file. */
export function compare(f: Made): 'new' | 'same' | 'changed' | 'edited' | 'foreign' {
  if (!existsSync(f.path)) return 'new';
  const old = readFileSync(f.path, 'utf8').replaceAll('\r\n', '\n');
  if (old === f.text) return 'same';
  const state = inspectGenerated(old);
  return state === 'ours' ? 'changed' : state;
}
export const makeFolder = (dir: string): void => { mkdirSync(dir, { recursive: true }); };
