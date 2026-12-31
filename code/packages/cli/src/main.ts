#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { run } from './run.ts';
import { serveCommand } from './serve.ts';

const io = { out: (s: string) => console.log(s), err: (s: string) => console.error(s) }, argv = process.argv.slice(2);
if (argv[0] === 'serve') { const code = await serveCommand(argv.slice(1), io); if (code !== null) process.exitCode = code; } else process.exitCode = run(argv, io);
