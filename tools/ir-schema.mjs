// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Makes the JSON Schema of the sidecar from the node table in packages/core, so the two cannot drift apart.
import { ASSIGN_OPS, BINARY_OPS, HABIT_WORDS, KEYWORDS, ALSO_TYPES, ALSO_WORDS, SCHEMA_URL, SIMPLE_TYPES, SPEC, UNARY_OPS } from '../packages/core/dist/index.js';

const anchored = (re) => `^(?:${re})$`;
const reserved = [...KEYWORDS, ...Object.keys(HABIT_WORDS), ...Object.keys(ALSO_WORDS)].sort();
const ref = (name) => ({ $ref: `#/$defs/${name}` });
const scalars = {
  name: ref('name'), names: { type: 'array', items: ref('name') }, names1: { type: 'array', items: ref('name'), minItems: 1 },
  string: { type: 'string' }, bool: { type: 'boolean' }, 'int-text': { type: 'string', pattern: anchored('[0-9](_?[0-9])*') },
  'float-text': { type: 'string', pattern: anchored('[0-9](_?[0-9])*(\\.[0-9](_?[0-9])*%?|%)') }, type: ref('type'),
  'assign-op': { enum: [...ASSIGN_OPS] }, 'binary-op': { enum: [...BINARY_OPS] }, 'unary-op': { enum: [...UNARY_OPS] },
};

export function irSchema() {
  const $defs = {
    id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$', description: 'Random, and kept for as long as the node exists.' },
    name: { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]*$', not: { enum: reserved } },
    comment: { type: 'string', pattern: '^#[^\\n\\r]*$' },
    lines: { type: 'array', items: { anyOf: [{ const: '' }, ref('comment')] }, description: 'Comments and blank lines ("").' },
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    type: {
      anyOf: [
        { type: 'object', required: ['t'], additionalProperties: false, properties: { t: { enum: [...SIMPLE_TYPES] }, word: { enum: Object.keys(ALSO_TYPES), description: 'Another accepted spelling.' } } },
        { type: 'object', required: ['t', 'item'], additionalProperties: false, properties: { t: { enum: ['list', 'array'] }, item: ref('type'), brackets: { const: true } } },
        { type: 'object', required: ['t', 'key', 'value'], additionalProperties: false, properties: { t: { const: 'dictionary' }, key: ref('type'), value: ref('type'), word: { const: 'table' }, brackets: { const: true } } },
        { type: 'object', required: ['t', 'of'], additionalProperties: false, properties: { t: { const: 'optional' }, of: ref('type') } },
        { type: 'object', required: ['t', 'name'], additionalProperties: false, properties: { t: { const: 'enum' }, name: ref('name') } },
      ],
    },
  };
  const categories = {};
  for (const [kind, spec] of Object.entries(SPEC)) {
    const properties = { id: ref('id'), kind: { const: kind } }, required = ['id', 'kind'];
    if (spec.trivia) { properties.lead = ref('lines'); properties.trail = ref('comment'); }
    if (spec.is.includes('expr')) properties.paren = { const: true, description: 'Brackets the author wrote although the grouping does not need them.' };
    if (spec.items) properties.multiline = { const: true, description: 'One item per line.' };
    for (const f of spec.fields) {
      properties[f.name] = f.scalar === 'flag' ? { const: true } : f.scalar === 'choice' ? { enum: [...f.choices] } : f.scalar ? scalars[f.scalar] : f.many ? { type: 'array', items: ref(`any-${f.child}`), ...(f.min ? { minItems: f.min } : {}) } : ref(`any-${f.child}`);
      if (!f.optional) required.push(f.name);
    }
    if (spec.tail) properties.tail = ref('lines');
    $defs[kind] = { title: spec.title, type: 'object', required, additionalProperties: false, properties };
    for (const c of spec.is) (categories[c] ??= []).push(ref(kind));
  }
  for (const [c, anyOf] of Object.entries(categories)) $defs[`any-${c}`] = anyOf.length > 1 ? { anyOf } : anyOf[0];
  const at = { x: { type: 'number' }, y: { type: 'number' } };
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: SCHEMA_URL,
    title: 'Recipe sidecar (*.recp.ir.json), version 1',
    description: 'The canonical form of a Recipe script: its tree with stable node IDs, and where the nodes sit in the visual view. Made by tools/write-schema.mjs; do not edit.',
    type: 'object',
    required: ['format', 'version', 'script'],
    properties: {
      $schema: { type: 'string' },
      format: { const: 'recipe-ir' },
      version: { const: 1 },
      script: ref('script'),
      layout: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nodes: { type: 'object', propertyNames: ref('id'), additionalProperties: { type: 'object', required: ['x', 'y'], additionalProperties: false, properties: { ...at, color: ref('color'), collapsed: { const: true }, note: { type: 'string' } } } },
          frames: { type: 'array', items: { type: 'object', required: ['id', 'x', 'y', 'w', 'h', 'text'], additionalProperties: false, properties: { id: ref('id'), ...at, w: { type: 'number' }, h: { type: 'number' }, text: { type: 'string' }, color: ref('color') } } },
          view: { type: 'object', required: ['x', 'y', 'zoom'], additionalProperties: false, properties: { ...at, zoom: { type: 'number' } } },
        },
      },
    },
    additionalProperties: false,
    $defs,
  };
}
