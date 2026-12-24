// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { commands, ProgressLocation, Uri, window, workspace, type ExtensionContext, type OutputChannel, type TextDocument } from 'vscode';
import { LanguageClient, TransportKind } from 'vscode-languageclient/node';
import { NodePanel } from './nodes.ts';

type Target = 'godot' | 'csharp' | 'unreal';
const NAMES: Record<Target, string> = { godot: 'Godot (GDScript)', csharp: 'Godot (C#)', unreal: 'Unreal (C++)' };
let client: LanguageClient | undefined;

export async function activate(context: ExtensionContext): Promise<void> {
  const output = window.createOutputChannel('Recipe', { log: true }), at = (f: string): string => context.asAbsolutePath(join('dist', f));
  client = new LanguageClient('recipe', 'Recipe', { module: at('server.cjs'), transport: TransportKind.ipc }, { documentSelector: [{ language: 'recipe' }], outputChannel: output });
  context.subscriptions.push(output, client);
  await client.start();

  const outlines = async (): Promise<unknown> => client?.sendRequest('recipe/outlines');
  context.subscriptions.push(
    commands.registerCommand('recipe.showNodes', () => { const d = window.activeTextEditor?.document; if (d?.languageId === 'recipe') NodePanel.show(context, d, outlines); else void window.showInformationMessage('Open a .recp file first.'); }),
    ...(Object.entries({ buildGodot: 'godot', buildCSharp: 'csharp', buildUnreal: 'unreal' }) as [string, Target][]).map(([name, target]) => commands.registerCommand(`recipe.${name}`, async () => { await workspace.saveAll(false); return build(at('recipe.mjs'), target, output, false); })),
    workspace.onDidSaveTextDocument((d) => { if (d.languageId === 'recipe') void saved(at('recipe.mjs'), d, output); }),
  );
}
export const deactivate = (): Promise<void> | undefined => client?.stop();

const recipe = (cli: string, args: string[], cwd: string): Promise<{ code: number; text: string }> => new Promise((done) => {
  // VS Code brings its own Node, so nobody has to install one.
  execFile(process.execPath, [cli, ...args], { cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, maxBuffer: 1 << 26 }, (e, out, err) => done({ code: e ? (typeof e.code === 'number' ? e.code : 2) : 0, text: [out, err, e && typeof e.code !== 'number' ? e.message : ''].map((t) => t.trim()).filter(Boolean).join('\n') }));
});

/** The folder of the game: the nearest one with a project file, else the open folder. */
export function projectOf(file: string): string | null {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(dir) && readdirSync(dir).some((f) => f === 'project.godot' || f.endsWith('.uproject'))) return dir;
    if (dirname(dir) === dir) return workspace.getWorkspaceFolder(Uri.file(file))?.uri.fsPath ?? null;
  }
}

async function saved(cli: string, d: TextDocument, output: OutputChannel): Promise<void> {
  // The companion file keeps the names of the nodes. Only kept up to date, never made here.
  if (existsSync(`${d.uri.fsPath}.ir.json`)) await recipe(cli, ['sync', d.uri.fsPath], dirname(d.uri.fsPath));
  const target = workspace.getConfiguration('recipe', d.uri).get<string>('buildOnSave', 'off');
  if (workspace.isTrusted && target !== 'off') await build(cli, target as Target, output, true, d);
}

async function build(cli: string, target: Target, output: OutputChannel, quiet: boolean, d?: TextDocument): Promise<boolean> {
  if (!workspace.isTrusted) { void window.showWarningMessage('Building writes files. Trust this folder first.'); return false; }
  const file = (d ?? window.activeTextEditor?.document)?.uri.fsPath, root = (file && projectOf(file)) ?? workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) { void window.showWarningMessage('Open the folder of your game first.'); return false; }
  let out = workspace.getConfiguration('recipe', Uri.file(root)).get<string>('output', '');
  const usual = (): boolean => existsSync(join(root, 'project.godot')) || readdirSync(root).some((f) => f.endsWith('.uproject'));
  if (!out && !usual()) {
    // Not a game project: ask once, and remember it with the project.
    out = (await window.showInputBox({ title: `Build for ${NAMES[target]}`, prompt: 'There is no Godot or Unreal project here. Which folder should the code go to?', value: 'recipe' })) ?? '';
    if (!out) return false;
    await workspace.getConfiguration('recipe', Uri.file(root)).update('output', out);
  }
  const work = (): Promise<{ code: number; text: string }> => recipe(cli, ['build', `--target=${target}`, ...(out ? [`--out=${out}`] : []), '.'], root);
  const r = quiet ? await work() : await window.withProgress({ location: ProgressLocation.Window, title: `Recipe: building for ${NAMES[target]}` }, work);
  output.appendLine(`Build for ${NAMES[target]}\n${r.text}\n`);
  if (r.code === 0) { if (!quiet) void window.showInformationMessage(`Recipe: built for ${NAMES[target]}. ${r.text.split('\n').find((l) => /scripts?, /.test(l)) ?? ''}`); return true; }
  const first = /^(.+?):(\d+):\d+ error \w+: (.+)$/m.exec(r.text);
  const last = first ? `${first[1]}, line ${first[2]}: ${first[3]}` : /warning: was (changed by hand|not made by Recipe)/.test(r.text) ? 'Some files were changed by hand and left alone.' : r.text.split('\n').find((l) => /error|^There is|^No |^Say /.test(l)) ?? 'The build did not work.';
  void window.showErrorMessage(`Recipe: ${last}`, 'Show Details').then((x) => { if (x) output.show(); });
  return false;
}


