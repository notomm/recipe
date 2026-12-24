// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import type { Diagnostic, Outline } from '@kitchen-suite/recipe-core';

export { check, outline } from '@kitchen-suite/recipe-core';

/** `<recipe-node-view>`. Attributes: panels="nodes", bare, look="unreal|kitchen", names="recipe|blueprint". Events: change, setting, cursor, save. */
export class RecipeNodeView extends HTMLElement {
  /** The text of the script. Setting it is an edit that can be undone. */
  value: string;
  /** Shows another script, with nothing to undo. */
  open(text: string): void;
  set scripts(map: ReadonlyMap<string, Outline>);
  readonly diagnostics: Diagnostic[];
  /** Chooses the node of a line, counted from 0. */
  reveal(line: number): void;
  fit(): void;
  undo(): void;
  redo(): void;
}
