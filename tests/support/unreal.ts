// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Builds generated Unreal C++ with g++ and the stand-in headers in tests/unreal-mock, and plays scenarios with it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateUnreal, type UnrealFiles } from '@kitchen-suite/recipe-transpiler-unreal-cpp';
import { messageOf, type IrDocument, type Scripts } from './core.ts';
import { frame, type Played } from './scenario.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
/** Not on Windows: g++ there lacks parts this needs, and tools/unreal-compile-check.ps1 does more. */
export const hasCompiler: boolean = process.platform !== 'win32' && spawnSync('g++', ['--version']).status === 0;

/** What the prelude reports, as the message IDs of the interpreter. */
const PROBLEMS: [string, string][] = [['There is no item', 'R6001'], ['Divided by zero', 'R6002'], ['This loop ran', 'R6003'], ['This actor no longer', 'R6006'], ['A step of 0', 'R6007']];
const number = (n: number): string => (Number.isInteger(n) ? `${n}.0` : String(n));
const wide = (s: string): string => `L${JSON.stringify(s)}`;

export const unreal = (doc: IrDocument, file: string, scripts?: Scripts): UnrealFiles => {
  const { files, diagnostics } = generateUnreal(doc, { module: 'MyGame', file, ...(scripts ? { scripts } : {}) });
  assert.ok(files, diagnostics.map((d) => messageOf(d).text).join('\n'));
  return files;
};

function main(p: Played, files: UnrealFiles, others: UnrealFiles[], index: number): string {
  const { doc, scenario: s } = p, m = 100, at = ([r, f, u = 0]: [number, number, number?]): string => `FVector(${number(f * m)}, ${number(r * m)}, ${number(u * m)})`;
  const pascal = (n: string): string => n.split('_').map((w) => w[0]!.toUpperCase() + w.slice(1)).join('');
  const key = (a: string): string => `EKeys::${{ left: 'A', right: 'D', forward: 'W', back: 'S', jump: 'SpaceBar', fire: 'LeftMouseButton' }[a]}`;
  const lines = [`static void Play${index}()`, '{', '\tUWorld World;', '\tstd::map<std::string, AActor> All;', '\tstd::vector<std::wstring> Notes, Emits;', '\tFMockLog::Lines().clear();', '\tFMockLog::Errors().clear();'];
  for (const a of [{ name: 'Me', at: s.self ?? [0, 0] as [number, number] }, ...(s.actors ?? [])]) {
    lines.push(`\t{ AActor& A = All["${a.name}"]; A.World = &World; A.Label = ${wide(a.name)}; A.SetActorLocation(${at(a.at)});${'tag' in a && a.tag ? ` A.Tags.push_back(FName(${wide(a.tag)}));` : ''} World.Actors.push_back(&A); }`);
  }
  lines.push(`\t${files.className} C;`, '\tAActor& Me = All["Me"];', '\tC.OwnerActor = &Me;');
  for (const [k, v] of Object.entries(s.props ?? {})) lines.push(`\tC.${pascal(k)} = ${v};`);
  for (const d of doc.script.body) if (d.kind === 'event') {
    const names = d.params.map((_, i) => `A${i}`);
    lines.push(`\tC.${pascal(d.name)}.Listeners.push_back([&](${names.map((n) => `const auto& ${n}`).join(', ')}) { Emits.push_back((FString(${wide(`emit ${d.name}(`)})${names.map((n, i) => `${i ? ' + TEXT(", ")' : ''} + Recipe::Show(${n})`).join('')} + TEXT(")")).Std()); });`);
  }
  others.forEach((o, i) => lines.push(`\t${o.className} C${i};`, `\tC${i}.OwnerActor = &All["${s.with![i]!.actor}"];`));
  lines.push(`\tconst std::vector<UActorComponent*> Bases = { ${['C', ...others.map((_, i) => `C${i}`)].map((c) => `&${c}`).join(', ')} };`, '\tfor (auto* B : Bases) { B->BeginPlay(); }');
  const tick = '{ World.Time += Dt; World.Delta = Dt; for (auto* B : Bases) if (B->PrimaryComponentTick.bCanEverTick) { B->TickComponent(static_cast<float>(Dt), LEVELTICK_All, nullptr); } World.Controller.Pressed.clear(); World.Controller.Released.clear(); }';
  for (const x of s.steps) {
    if ('tick' in x) lines.push(`\tfor (int32 I = 0; I < ${x.tick}; ++I) { const double Dt = ${frame(x.dt)}; ${tick} }`);
    else if ('press' in x) lines.push(`\tWorld.Controller.Down.insert(${key(x.press)}); World.Controller.Pressed.insert(${key(x.press)});`);
    else if ('release' in x) lines.push(`\tWorld.Controller.Down.erase(${key(x.release)}); World.Controller.Released.insert(${key(x.release)});`);
    else if ('hold' in x) lines.push(`\tWorld.Controller.Down = {${x.hold.map(key).join(', ')}};`);
    else if ('overlap' in x) lines.push(`\tfor (const auto& L : Me.OnActorBeginOverlap.Listeners) { L(&Me, &All["${x.overlap}"]); }`);
    else if ('overlapEnd' in x) lines.push(`\tfor (const auto& L : Me.OnActorEndOverlap.Listeners) { L(&Me, &All["${x.overlapEnd}"]); }`);
    else if ('put' in x) lines.push(`\tAll["${x.put}"].SetActorLocation(${at(x.at)});`);
    else if ('destroy' in x) lines.push(`\tAll["${x.destroy}"].Destroy();`);
    else if ('look' in x) lines.push(`\t{ AActor& A = All["${x.look}"]; Notes.push_back((FString(${wide(`${x.look}: `)}) + (A.Sign ? A.Sign->Text.Text : FString()) + (A.bHidden ? TEXT(" hidden ") : TEXT(" shown ")) + Recipe::Show(World.Restarts)).Std()); }`);
    else lines.push(`\tNotes.push_back((FString(${wide(`${x.where}: `)}) + Recipe::Show(Me.GetActorLocation()) + TEXT(" ") + Recipe::Show(Me.GetActorForwardVector())).Std());`);
  }
  lines.push('\tfor (auto* B : Bases) { B->EndPlay(EEndPlayReason::Destroyed); }', '\tPrint(Notes); Print(FMockLog::Lines()); Print(Emits); Print(FMockLog::Errors(), true);', '\tstd::fputs("\\x1e", stdout);', '}');
  return lines.join('\n');
}
const HEAD = `#include <clocale>
#include <cstdio>
static void Print(const std::vector<std::wstring>& Lines, bool bProblem = false)
{
	for (const std::wstring& Line : Lines) { for (const wchar_t C : Line) { char B[8]; const int N = std::wctomb(B, C); std::fwrite(B, 1, static_cast<std::size_t>(N > 0 ? N : 0), stdout); } std::fputs(bProblem ? " #problem\\n" : "\\n", stdout); }
}
`;

/** Compiles all scripts into one program and gives the trace of each scenario. */
export function playUnreal(all: Played[], extra: string[] = []): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-unreal-'));
  try {
    mkdirSync(join(dir, 'gen'));
    copyFileSync(join(root, 'packages/transpiler-unreal-cpp/prelude/RecipePrelude.h'), join(dir, 'gen/RecipePrelude.h'));
    const files = all.map((p) => unreal(p.doc, 'test.recp', p.scripts)), others = all.map((p) => (p.others ?? []).map((d) => unreal(d, 'test.recp', p.scripts))), units = new Map([...files, ...others.flat()].map((f) => [f.baseName, f]));
    for (const f of units.values()) { writeFileSync(join(dir, 'gen', `${f.baseName}.h`), f.header); writeFileSync(join(dir, 'gen', `${f.baseName}.cpp`), f.source); writeFileSync(join(dir, 'gen', `${f.baseName}.generated.h`), ''); }
    writeFileSync(join(dir, 'main.cpp'), [...[...units.keys()].flatMap((u) => [`#include "${u}.h"`, `#include "${u}.cpp"`]), HEAD, ...all.map((p, i) => main(p, files[i]!, others[i]!, i)), 'int main()', '{', '\tstd::setlocale(LC_ALL, "C.UTF-8");', ...all.map((_, i) => `\tPlay${i}();`), '}', ''].join('\n'));
    // The warnings Unreal's own builds treat as errors, and a few more. The generated code has to be free of them.
    const flags = ['-std=c++20', '-O0', '-fsanitize=undefined', '-fno-sanitize-recover=all', '-Wall', '-Wextra', '-Werror', '-Wshadow', '-Wconversion', '-Wno-float-conversion', '-Wno-unused-parameter', ...extra];
    const cc = spawnSync('g++', [...flags, '-I', join(dir, 'gen'), '-isystem', join(root, 'tests/unreal-mock/include'), join(dir, 'main.cpp'), '-o', join(dir, 'play')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `g++ refused the generated code:\n${cc.stderr.split('\n').slice(0, 60).join('\n')}`);
    const run = spawnSync(join(dir, 'play'), { encoding: 'utf8', maxBuffer: 1 << 28 });
    assert.equal(run.status, 0, `the program stopped:\n${run.stderr}\n${run.stdout.slice(-2000)}`);
    return run.stdout.split('\x1e').slice(0, all.length).map((t) => t.replace(/^(.*) #problem$/gm, (_, l: string) => `error ${PROBLEMS.find(([p]) => l.startsWith(p))?.[1] ?? l} at ${/\[(\w*)\]$/.exec(l)?.[1]}`).trimEnd());
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
