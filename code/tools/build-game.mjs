// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Makes the sample game from samples/game: the scripts go to both engines and are built there, level.txt becomes a Godot scene
// and a C++ header, and the sounds are worked out from nothing. `--check` only says whether everything is up to date.
import { Buffer } from 'node:buffer';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../packages/cli/dist/run.js';

const game = fileURLToPath(new URL('../samples/game', import.meta.url)), check = process.argv.includes('--check');
const files = new Map();
const put = (path, what) => files.set(path, Buffer.isBuffer(what) ? what : Buffer.from(what));

// ---------------------------------------------------------------- the level
const rows = readFileSync(join(game, 'level.txt'), 'utf8').trim().split(/\r?\n/), wide = rows[0].length, deep = rows.length;
/** Every sign in the plan with its cell. Cells start at (1, 1), at the near left corner. */
const cells = rows.flatMap((line, r) => [...line].map((sign, c) => ({ sign, x: c + 1, y: deep - r })));
const at = (s) => cells.filter((c) => c.sign === s);
/** The same "random" number for the same cell, so that building twice gives the same scene. */
const dice = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };

// ---------------------------------------------------------------- Godot
const n = (v) => String(Math.round(v * 1000) / 1000);
const v3 = (x, y, z) => `Vector3(${n(x)}, ${n(y)}, ${n(z)})`;
const place = (x, y, z, [sx, sy, sz] = [1, 1, 1]) => `Transform3D(${n(sx)}, 0, 0, 0, ${n(sy)}, 0, 0, 0, ${n(sz)}, ${n(x)}, ${n(y)}, ${n(z)})`;
/** Turned downwards around the axis to the right. */
const tilted = (degrees, x, y, z) => { const a = degrees * Math.PI / 180, c = n(Math.cos(a)), s = Math.sin(a); return `Transform3D(1, 0, 0, 0, ${c}, ${n(-s)}, 0, ${n(s)}, ${c}, ${n(x)}, ${n(y)}, ${n(z)})`; };
const outside = [], inside = [], nodes = [], links = [];
const need = (type, path) => { const id = basename(path).replace(/\W/g, '_'); if (!outside.some((o) => o.includes(`id="${id}"`))) outside.push(`[ext_resource type="${type}" path="res://${path}" id="${id}"]`); return `ExtResource("${id}")`; };
const make = (type, id, props) => { inside.push(`[sub_resource type="${type}" id="${id}"]\n${Object.entries(props).map(([k, v]) => `${k} = ${v}`).join('\n')}`); return `SubResource("${id}")`; };
const node = (name, type, parent, props = {}, groups = []) => nodes.push(`[node name="${name}" type="${type}"${parent === null ? '' : ` parent="${parent}"`}${groups.length ? ` groups=[${groups.map((g) => `"${g}"`).join(', ')}]` : ''}]${Object.entries(props).map(([k, v]) => `\n${k} = ${v}`).join('')}`);
const script = (parent, name) => node(`${name}Recipe`, 'Node', parent, { script: need('Script', `recipe/${name.toLowerCase()}_recipe.gd`) });
const paint = (id, colour, more = {}) => make('StandardMaterial3D', id, { albedo_color: `Color(${colour}, 1)`, roughness: '0.75', ...more });
const mesh = (parent, name, shape, colour, transform) => node(name, 'MeshInstance3D', parent, { transform, mesh: shape, surface_material_override_0: undefined, material_override: colour });

function godotScene() {
  const wood = ['0.42, 0.25, 0.15', '0.5, 0.31, 0.19', '0.27, 0.33, 0.4', '0.45, 0.2, 0.19'].map((c, i) => paint(`Wood${i}`, c));
  const edge = paint('Edge', '0.16, 0.17, 0.24'), top = paint('Top', '0.4, 0.37, 0.33', { roughness: '0.35' });
  const fur = paint('MouseFur', '0.72, 0.72, 0.78'), pink = paint('Pink', '0.95, 0.6, 0.62'), dark = paint('Dark', '0.05, 0.05, 0.07', { roughness: '0.2' });
  const cat = paint('CatFur', '0.85, 0.45, 0.16'), eye = paint('CatEye', '0.6, 1, 0.3', { emission_enabled: 'true', emission: 'Color(0.6, 1, 0.3, 1)', emission_energy_multiplier: '2.5' });
  const cheese = paint('Cheese', '1, 0.78, 0.2', { emission_enabled: 'true', emission: 'Color(1, 0.6, 0.1, 1)', emission_energy_multiplier: '0.45' });
  const gold = paint('Gold', '1, 0.86, 0.35', { metallic: '0.9', roughness: '0.2', emission_enabled: 'true', emission: 'Color(1, 0.65, 0.1, 1)', emission_energy_multiplier: '1.1' });
  const box = make('BoxMesh', 'Box', { size: v3(1, 1, 1) }), ball = make('SphereMesh', 'Ball', { radius: '0.5', height: '1.0', radial_segments: '24', rings: '12' });
  const cone = make('CylinderMesh', 'Cone', { top_radius: '0.0', bottom_radius: '0.5', height: '1.0', radial_segments: '16' }), wedge = make('PrismMesh', 'Wedge', { size: v3(0.5, 0.42, 0.3) });
  const solid = make('BoxShape3D', 'Solid', { size: v3(1, 1.4, 1) }), round = make('SphereShape3D', 'Round', { radius: '0.3' }), touch = make('SphereShape3D', 'Touch', { radius: '0.35' });
  make('Shader', 'Tiles', { code: `"shader_type spatial;
varying vec3 place;
void vertex() { place = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }
void fragment() {
	vec2 cell = floor(place.xz + 0.5);
	vec2 rim = abs(fract(place.xz + 0.5) - 0.5);
	float odd = mod(cell.x + cell.y, 2.0);
	ALBEDO = mix(vec3(0.17, 0.19, 0.25), vec3(0.36, 0.37, 0.4), odd) * (max(rim.x, rim.y) > 0.485 ? 0.55 : 1.0);
	ROUGHNESS = 0.45;
}
"` });
  const tiles = make('ShaderMaterial', 'Floor', { shader: 'SubResource("Tiles")' });
  const air = make('Environment', 'Night', {
    background_mode: '1', background_color: 'Color(0.02, 0.025, 0.05, 1)', ambient_light_source: '2', ambient_light_color: 'Color(0.45, 0.52, 0.8, 1)', ambient_light_energy: '0.55',
    tonemap_mode: '2', glow_enabled: 'true', glow_intensity: '0.5', glow_bloom: '0.05',
  });
  const cx = (wide + 1) / 2, cz = -(deep + 1) / 2;
  node('Kitchen', 'Node3D', null);
  node('Air', 'WorldEnvironment', '.', { environment: air });
  node('Moon', 'DirectionalLight3D', '.', { transform: 'Transform3D(0.8, 0.35, -0.49, 0, 0.81, 0.58, 0.6, -0.47, 0.65, 0, 12, 0)', light_color: 'Color(0.66, 0.76, 1, 1)', light_energy: '0.9', shadow_enabled: 'true' });
  for (const [i, x] of [cx - 5, cx, cx + 5].entries()) node(`Lamp${i + 1}`, 'OmniLight3D', '.', { transform: place(x, 4.2, cz + (i === 1 ? 2 : -1.5)), light_color: 'Color(1, 0.72, 0.42, 1)', light_energy: '1.5', omni_range: '7.0' });
  node('Tiles', 'MeshInstance3D', '.', { transform: place(cx, -0.5, cz, [wide, 1, deep]), mesh: box, material_override: tiles });

  node('Furniture', 'Node3D', '.');
  for (const [i, c] of at('#').entries()) {
    const rim = c.x === 1 || c.y === 1 || c.x === wide || c.y === deep, high = rim ? (c.y === 1 ? 0.3 : 1.1) : 0.7 + Math.round(dice(c.x, c.y) * 3) * 0.12, name = `Block${i + 1}`;
    node(name, 'StaticBody3D', 'Furniture', { transform: place(c.x, 0, -c.y) }, ['wall']);
    node('Shape', 'CollisionShape3D', `Furniture/${name}`, { transform: place(0, 0.7, 0), shape: solid });
    mesh(`Furniture/${name}`, 'Body', box, rim ? edge : wood[Math.floor(dice(c.y, c.x) * 4)], place(0, high / 2, 0, [rim ? 1 : 0.94, high, rim ? 1 : 0.94]));
    if (!rim) mesh(`Furniture/${name}`, 'Top', box, top, place(0, high + 0.025, 0, [1, 0.05, 1]));
  }

  const [m] = at('M');
  node('Mouse', 'CharacterBody3D', '.', { transform: place(m.x, 0, -m.y), motion_mode: '1' }, ['player']);
  node('Shape', 'CollisionShape3D', 'Mouse', { transform: place(0, 0.3, 0), shape: round });
  mesh('Mouse', 'Body', ball, fur, place(0, 0.22, 0.06, [0.36, 0.34, 0.56]));
  mesh('Mouse', 'Head', ball, fur, place(0, 0.28, -0.24, [0.27, 0.26, 0.32]));
  mesh('Mouse', 'Nose', ball, pink, place(0, 0.27, -0.41, [0.07, 0.07, 0.07]));
  for (const [side, x] of [['Left', -0.12], ['Right', 0.12]]) {
    mesh('Mouse', `${side}Ear`, ball, pink, place(x * 1.15, 0.45, -0.18, [0.2, 0.2, 0.06]));
    mesh('Mouse', `${side}Eye`, ball, dark, place(x * 0.75, 0.33, -0.36, [0.06, 0.06, 0.06]));
  }
  mesh('Mouse', 'Tail', box, pink, place(0, 0.14, 0.5, [0.04, 0.04, 0.42]));
  script('Mouse', 'Mouse');

  for (const [i, c] of at('C').entries()) {
    const name = `Cat${i + 1}`;
    node(name, 'Node3D', '.', { transform: place(c.x, 0, -c.y) });
    mesh(name, 'Body', ball, cat, place(0, 0.34, 0.1, [0.5, 0.52, 0.86]));
    mesh(name, 'Head', ball, cat, place(0, 0.58, -0.32, [0.48, 0.44, 0.44]));
    for (const [side, x] of [['Left', -1], ['Right', 1]]) {
      mesh(name, `${side}Ear`, cone, cat, place(x * 0.15, 0.83, -0.3, [0.17, 0.24, 0.12]));
      mesh(name, `${side}Eye`, ball, eye, place(x * 0.1, 0.63, -0.51, [0.09, 0.1, 0.06]));
    }
    mesh(name, 'Tail', box, cat, place(0, 0.62, 0.56, [0.09, 0.62, 0.09]));
    node('Sign', 'Label3D', name, { transform: place(0, 1.45, 0), billboard: '1', no_depth_test: 'true', modulate: 'Color(1, 0.35, 0.25, 1)', text: '""', font_size: '160', outline_size: '36' });
    script(name, 'Cat');
    links.push(['noticed', `${name}/CatRecipe`, 'Alarm', 0], ['caught', `${name}/CatRecipe`, 'Caught', 0]);
  }

  for (const [i, c] of [...at('c'), ...at('g')].entries()) {
    const name = `Cheese${i + 1}`, golden = c.sign === 'g';
    node(name, 'Area3D', '.', { transform: place(c.x, 0.4, -c.y) }, ['cheese']);
    node('Shape', 'CollisionShape3D', name, { shape: touch });
    mesh(name, 'Wedge', wedge, golden ? gold : cheese, place(0, 0, 0, golden ? [1.25, 1.25, 1.25] : [1, 1, 1]));
    node('CheeseRecipe', 'Node', name, { script: need('Script', 'recipe/cheese_recipe.gd'), ...(golden ? { points: '5', turn_speed: '200.0' } : {}) });
    links.push(['eaten', `${name}/CheeseRecipe`, 'Eat', 1]);
  }

  const [h] = at('H');
  node('Hole', 'Area3D', '.', { transform: place(h.x, 0, -h.y) });
  node('Shape', 'CollisionShape3D', 'Hole', { transform: place(0, 0.3, 0.1), shape: touch });
  mesh('Hole', 'Dark', ball, dark, place(0, 0, 0, [0.95, 0.08, 0.95]));
  node('Sign', 'Label3D', 'Hole', { transform: place(0, 1.1, 0), billboard: '1', no_depth_test: 'true', modulate: 'Color(0.55, 1, 0.6, 1)', text: '""', font_size: '96', outline_size: '24' });
  script('Hole', 'Hole');
  links.push(['opened', 'Hole/HoleRecipe', 'Open', 0], ['reached', 'Hole/HoleRecipe', 'Win', 0]);
  node('Door', 'StaticBody3D', '.', { transform: place(h.x, 0, -h.y) }, ['door', 'wall']);
  node('Shape', 'CollisionShape3D', 'Door', { transform: place(0, 0.7, 0), shape: solid });
  mesh('Door', 'Body', box, wood[3], place(0, 0.3, 0, [1, 0.6, 0.4]));

  // The texts hang in front of the camera, so they are always in the same place on the screen.
  node('Camera', 'Camera3D', '.', { transform: tilted(-57, cx, 12.6, cz + 8.1), fov: '46.0' });
  const label = (name, tag, y, size, colour, more = []) => node(name, 'Label3D', 'Camera', { transform: place(0, y, -5), no_depth_test: 'true', render_priority: '20', outline_render_priority: '19', modulate: `Color(${colour})`, text: '""', font_size: String(size), outline_size: String(Math.round(size / 4)), line_spacing: '6.0' }, [tag, ...more]);
  label('Status', 'status', 1.86, 40, '1, 0.95, 0.82, 1');
  make('StandardMaterial3D', 'Glass', { transparency: '1', shading_mode: '0', no_depth_test: 'true', render_priority: '10', albedo_color: 'Color(0.03, 0.035, 0.07, 0.86)' });
  make('QuadMesh', 'Sheet', { size: 'Vector2(5.4, 2.3)' });
  node('Panel', 'MeshInstance3D', 'Camera', { transform: place(0, 0.18, -5), mesh: 'SubResource("Sheet")', material_override: 'SubResource("Glass")', cast_shadow: '0' }, ['message']);
  label('Title', 'title', 0.85, 104, '1, 0.8, 0.3, 1', ['message']);
  label('Words', 'words', -0.12, 40, '1, 1, 1, 1', ['message']);

  node('Rules', 'Node3D', '.');
  script('Rules', 'Game');
  links.push(['started', 'Rules/GameRecipe', 'Start', 0], ['dashed', 'Mouse/MouseRecipe', 'Dash', 0]);
  node('Sounds', 'Node', '.');
  for (const name of Object.keys(SOUNDS)) node(name, 'AudioStreamPlayer', 'Sounds', { stream: need('AudioStream', `sounds/${name.toLowerCase()}.wav`), volume_db: '-8.0' });
  const joined = links.map(([signal, from, sound, args]) => `[connection signal="${signal}" from="${from}" to="Sounds/${sound}" method="play"${args ? ` unbinds=${args}` : ''}]`);
  return `[gd_scene format=3]\n\n${outside.join('\n')}\n\n${inside.join('\n\n')}\n\n${nodes.map((x) => x.replace(/\n\w+ = undefined/g, '')).join('\n\n')}\n\n${joined.join('\n')}\n`;
}

// ---------------------------------------------------------------- sounds: [from Hz, to Hz, seconds, starts at], one after the other or together
const SOUNDS = {
  Start: [[392, 392, 0.1, 0], [523, 523, 0.1, 0.1], [784, 784, 0.22, 0.2]], Eat: [[660, 990, 0.07, 0], [990, 1320, 0.09, 0.07]], Dash: [[260, 720, 0.13, 0]],
  Alarm: [[880, 880, 0.07, 0], [880, 880, 0.1, 0.11]], Caught: [[420, 90, 0.45, 0]], Open: [[330, 330, 0.12, 0], [440, 440, 0.12, 0.12], [660, 660, 0.3, 0.24]],
  Win: [[523, 523, 0.13, 0], [659, 659, 0.13, 0.13], [784, 784, 0.13, 0.26], [1047, 1047, 0.5, 0.39]],
};
function wav(tones) {
  const rate = 22050, length = Math.ceil(Math.max(...tones.map((t) => t[2] + t[3])) * rate), out = Buffer.alloc(44 + length * 2), sum = new Float64Array(length);
  for (const [a, b, long, from] of tones) {
    let turn = 0;
    for (let i = 0; i < long * rate; i++) {
      const t = i / (long * rate), k = Math.floor(from * rate) + i;
      turn += (a + (b - a) * t) / rate;
      // A soft triangle that fades in and out, so nothing clicks.
      if (k < length) sum[k] += (Math.abs((turn % 1) * 4 - 2) - 1) * Math.min(1, t * 20) * (1 - t) ** 1.5 * 0.6;
    }
  }
  out.write('RIFF', 0); out.writeUInt32LE(36 + length * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(length * 2, 40);
  sum.forEach((v, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2));
  return out;
}

put('godot/kitchen.tscn', godotScene());
for (const [name, tones] of Object.entries(SOUNDS)) put(`godot/sounds/${name.toLowerCase()}.wav`, wav(tones));
put('unreal/Source/MidnightSnack/Level.h', `// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Made from samples/game/level.txt by tools/build-game.mjs. The far side of the kitchen comes first.
#pragma once

#include "CoreMinimal.h"

inline const TCHAR* const GKitchen[] = {
${rows.map((r) => `	TEXT("${r}"),`).join('\n')}
};
`);

// ---------------------------------------------------------------- the scripts, and what Recipe makes of them
const temp = mkdtempSync(join(tmpdir(), 'recipe-game-'));
try {
  for (const [engine, target, folder, out] of [['godot', 'godot', 'scripts', 'recipe'], ['unreal', 'unreal', 'Scripts', 'Source/MidnightSnack/Recipe']]) {
    const here = join(temp, engine); mkdirSync(join(here, folder), { recursive: true });
    for (const f of readdirSync(join(game, 'scripts'))) { copyFileSync(join(game, 'scripts', f), join(here, folder, f)); put(`${engine}/${folder}/${f}`, readFileSync(join(game, 'scripts', f))); }
    const said = [], code = run(['build', `--target=${target}`, `--out=${join(here, out)}`, ...(engine === 'unreal' ? ['--module=MidnightSnack'] : []), join(here, folder)], { out: (t) => said.push(t), err: (t) => said.push(t) });
    if (code) throw new Error(said.join('\n'));
    for (const f of readdirSync(join(here, out))) put(`${engine}/${out}/${f}`, readFileSync(join(here, out, f)));
  }
} finally { rmSync(temp, { recursive: true, force: true }); }

/** Only the sound of a sound file. Programs may add other parts, such as a note about where it comes from. */
const heard = (b) => { for (let i = 12; i + 8 <= b.length; i += 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) % 2)) if (b.toString('latin1', i, i + 4) === 'data') return b.toString('base64', i + 8, i + 8 + b.readUInt32LE(i + 4)); return ''; };
const plain = (b, path) => (/\.wav$/.test(path) ? heard(b) : b.toString('utf8').replaceAll('\r\n', '\n'));
const old = [...files].filter(([path, b]) => !existsSync(join(game, path)) || plain(readFileSync(join(game, path)), path) !== plain(b, path));
if (check) {
  if (old.length) { console.error(`The sample game is out of date: ${old.map(([p]) => p).join(', ')}. Run: npm run game`); process.exitCode = 1; }
} else {
  for (const [path, b] of old) { mkdirSync(dirname(join(game, path)), { recursive: true }); writeFileSync(join(game, path), b); }
  console.log(`${relative(process.cwd(), game)}: ${old.length} of ${files.size} files written`);
}
