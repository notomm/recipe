// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

import { writeFileSync } from 'node:fs';
import { irSchema } from './ir-schema.mjs';

writeFileSync(new URL('../../schema/recipe-ir.v1.schema.json', import.meta.url), JSON.stringify(irSchema(), null, 2) + '\n');
console.log('schema/recipe-ir.v1.schema.json written');
