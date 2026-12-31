// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The node view next to the text. The text document is the only copy: the panel shows it, and sends its edits back to it.
import { randomBytes } from 'node:crypto';
import { TextEditorRevealType, Uri, ViewColumn, window, workspace, WorkspaceEdit, Range, Selection, type Disposable, type ExtensionContext, type TextDocument, type TextEditor, type WebviewPanel } from 'vscode';

type FromPage = { do: 'ready' } | { do: 'change'; text: string } | { do: 'cursor'; line: number } | { do: 'save' } | { do: 'setting'; look: string; names: string };

export class NodePanel {
  private static readonly open = new Map<string, NodePanel>();
  private readonly context: ExtensionContext;
  private readonly document: TextDocument;
  private readonly panel: WebviewPanel;
  private readonly outlines: () => Promise<unknown>;
  private readonly rest: Disposable[] = [];
  /** The text the page has now, so nothing is sent back that came from there. */
  private there = '';
  private queue: Promise<unknown> = Promise.resolve();

  static show(context: ExtensionContext, document: TextDocument, outlines: () => Promise<unknown>): void {
    const old = NodePanel.open.get(document.uri.toString());
    if (old) old.panel.reveal(undefined, true); else NodePanel.open.set(document.uri.toString(), new NodePanel(context, document, outlines));
  }

  private constructor(context: ExtensionContext, document: TextDocument, outlines: () => Promise<unknown>) {
    this.context = context; this.document = document; this.outlines = outlines;
    const name = document.uri.path.split('/').at(-1)!, dist = Uri.joinPath(context.extensionUri, 'dist');
    this.panel = window.createWebviewPanel('recipe.nodes', `${name} (nodes)`, { viewColumn: ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [dist] });
    this.panel.iconPath = Uri.joinPath(context.extensionUri, 'media', 'file.svg');
    const web = this.panel.webview, nonce = randomBytes(16).toString('base64'), set = context.globalState.get('recipe.setting', { look: 'kitchen', names: 'recipe' });
    web.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${web.cspSource}"><title>Recipe nodes</title><style>html,body{margin:0;padding:0;height:100%;overflow:hidden}</style></head><body><recipe-node-view id="view" panels="nodes" look="${set.look === 'unreal' ? 'unreal' : 'kitchen'}" names="${set.names === 'blueprint' ? 'blueprint' : 'recipe'}"></recipe-node-view><script nonce="${nonce}" src="${web.asWebviewUri(Uri.joinPath(dist, 'webview.js')).toString()}"></script></body></html>`;
    this.rest.push(
      web.onDidReceiveMessage((m: FromPage) => { void this.hear(m); }),
      workspace.onDidChangeTextDocument((e) => { if (e.document === document && e.contentChanges.length) void this.send(false); }),
      window.onDidChangeTextEditorSelection((e) => { if (e.textEditor.document === document && e.kind !== undefined) void web.postMessage({ do: 'reveal', line: e.selections[0]!.active.line }); }),
      workspace.onDidCloseTextDocument((d) => { if (d === document) this.panel.dispose(); }),
    );
    this.panel.onDidDispose(() => { NodePanel.open.delete(document.uri.toString()); for (const d of this.rest) d.dispose(); });
  }

  private text(): string { return this.document.getText().replaceAll('\r\n', '\n'); }
  private async send(fresh: boolean): Promise<void> {
    const text = this.text(); if (!fresh && text === this.there) return;
    this.there = text;
    await this.panel.webview.postMessage({ do: 'show', text, fresh, scripts: await this.outlines() });
  }
  private editor(): TextEditor | undefined { return window.visibleTextEditors.find((e) => e.document === this.document); }
  private async hear(m: FromPage): Promise<void> {
    switch (m.do) {
      case 'ready': return this.send(true);
      case 'change': this.there = m.text; this.queue = this.queue.then(() => this.write(m.text)); await this.queue; return;
      case 'save': await this.queue; await this.document.save(); return;
      case 'setting': return this.context.globalState.update('recipe.setting', { look: m.look, names: m.names });
      case 'cursor': { const e = this.editor(); if (!e || e.selection.active.line === m.line) return; const p = this.document.lineAt(m.line).range.start; e.selection = new Selection(p, p); e.revealRange(new Range(p, p), TextEditorRevealType.InCenterIfOutsideViewport); }
    }
  }
  /** Only the part that changed, so the cursor and the folds in the text stay where they are. */
  private async write(text: string): Promise<void> {
    const old = this.text(); if (old === text) return;
    let a = 0; while (a < old.length && a < text.length && old[a] === text[a]) a++;
    let b = 0; while (b < old.length - a && b < text.length - a && old.at(-1 - b) === text.at(-1 - b)) b++;
    const before = old.slice(0, a).split('\n'), until = old.slice(0, old.length - b).split('\n'), edit = new WorkspaceEdit();
    edit.replace(this.document.uri, new Range(before.length - 1, before.at(-1)!.length, until.length - 1, until.at(-1)!.length), text.slice(a, text.length - b));
    await workspace.applyEdit(edit);
  }
}
