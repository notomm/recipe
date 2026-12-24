// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The node view in a real browser, used with mouse and keyboard. Needs Playwright with Chromium: set PLAYWRIGHT to its folder.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), at = process.env['PLAYWRIGHT'], skip = at ? false : 'needs Playwright: set PLAYWRIGHT to its folder';
interface Page { goto(u: string): Promise<unknown>; evaluate<T>(f: string): Promise<T>; mouse: { move(x: number, y: number, o?: object): Promise<void>; down(o?: object): Promise<void>; up(o?: object): Promise<void>; click(x: number, y: number, o?: object): Promise<void> }; keyboard: { press(k: string): Promise<void>; type(t: string): Promise<void> }; waitForTimeout(ms: number): Promise<void>; screenshot(o: object): Promise<unknown>; on(e: string, f: (x: Error) => void): void }
let page: Page, stop = (): void => {};
const broken: string[] = [];
const START = 'script Guard\n\nprop speed = 3.0\nvar foe = none\n\non start\n    foe = find("player")\n\non tick(dt)\n    if speed > 1\n        print("fast")\n    else\n\n    look_at(self.pos)\n';
const HTML = '<!DOCTYPE html><html><body style="margin:0;height:100vh"><recipe-node-view id="v"></recipe-node-view><script type="module" src="/view.js"></script></body></html>';

before(async () => {
  if (!at) return;
  const server = createServer((q, r) => { const js = q.url === '/view.js'; r.setHeader('content-type', js ? 'text/javascript' : 'text/html'); r.end(js ? readFileSync(join(root, 'packages/node-view/dist/recipe-node-view.js')) : HTML); });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  const { chromium } = (await import(pathToFileURL(join(at, 'index.mjs')).href)) as { chromium: { launch(o: object): Promise<{ newPage(o: object): Promise<Page>; close(): Promise<void> }> } };
  const browser = await chromium.launch(process.env['CHROMIUM'] ? { executablePath: process.env['CHROMIUM'] } : {});
  page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  page.on('pageerror', (e) => broken.push(e.message));
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
  stop = (): void => { void browser.close(); server.close(); };
});
after(() => stop());
beforeEach(async () => { if (at) await open(START); });

const open = (text: string): Promise<unknown> => page.evaluate(`(() => { const v = document.getElementById('v'); v.open(${JSON.stringify(text)}); v.shadowRoot.getElementById('view').focus(); })()`);
const text = (): Promise<string> => page.evaluate(`document.getElementById('v').value`);
const $ = (what: string): string => `document.getElementById('v').shadowRoot.${what}`;
const count = (css: string): Promise<number> => page.evaluate($(`querySelectorAll('${css}').length`));
const titles = (): Promise<string[]> => page.evaluate(`[...${$("querySelectorAll('#menu [data-i] b')")}].map((e) => e.textContent)`);
const said = (css: string): Promise<string> => page.evaluate($(`querySelector('${css}')?.textContent ?? ''`));
/** The middle of something: css, or a function body that gives an element, with `r` for the shadow root. */
const middle = (find: string): Promise<{ x: number; y: number; l: number; r: number; t: number; b: number }> => page.evaluate(`(() => { const r = ${$('getRootNode()')}, e = ${find}, q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2, l: q.left, r: q.right, t: q.top, b: q.bottom }; })()`);
const node = (title: string): string => `[...r.querySelectorAll('.n')].find((e) => e.querySelector('.h span').textContent.includes(${JSON.stringify(title)}))`;
const drag = async (a: { x: number; y: number }, b: { x: number; y: number }): Promise<void> => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(30); };
const elsePin = `[...${node('if')}.querySelectorAll('.r')].find((e) => e.textContent.includes('else')).querySelector('[data-out]')`;
const it = (name: string, f: () => Promise<void>): void => { test(`node view: ${name}`, { skip, timeout: 60_000 }, async () => { await f(); assert.deepEqual(broken.splice(0), []); }); };

it('a click on empty space opens the menu, and Enter adds the first node', async () => {
  const look = await middle(node('look_at'));
  await page.mouse.click(look.l + 60, look.b + 90); await page.waitForTimeout(30);
  assert.equal(await count('#menu'), 1); assert.match(await said('#menu .to'), /Goes after look_at/); assert.ok((await titles()).length > 20);
  await page.keyboard.type('prin'); assert.equal((await titles())[0], 'print');
  await page.keyboard.press('Enter');
  assert.match(await text(), /look_at\(self\.pos\)\n {4}print\("Hello"\)\n$/);
  // The value is ready for typing.
  await page.keyboard.type('"hi"'); await page.keyboard.press('Enter'); assert.match(await text(), /print\("hi"\)\n$/);
  // Enter goes on with the next node; Escape closes the menu.
  await page.keyboard.press('Enter'); assert.match(await said('#menu .to'), /Goes after print/); await page.keyboard.press('Escape'); assert.equal(await count('#menu'), 0);
});
it('a click beside the open menu only closes it, and so does a click beside an open field', async () => {
  const look = await middle(node('look_at')), empty = { x: look.l + 60, y: look.b + 200 };
  await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(30); assert.equal(await count('#menu'), 1);
  await page.mouse.click(look.l - 60, look.b + 60); await page.waitForTimeout(30); assert.equal(await count('#menu'), 0);
  const field = await middle(`${node('look_at')}.querySelector('.v')`);
  await page.mouse.click(field.x, field.y); await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(200); assert.equal(await count('#menu'), 0); assert.equal(await text(), START);
});
it('a wire pulled out of else makes a node there', async () => {
  const pin = await middle(elsePin);
  await drag(pin, { x: pin.x + 260, y: pin.y + 60 });
  assert.equal(await count('#menu'), 1); assert.match(await said('#menu .to'), /inside else of if/);
  await page.keyboard.type('print'); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
  assert.match(await text(), / {4}else\n {8}print\("Hello"\)\n/);
});
it('a wire onto a node moves that node there', async () => {
  await drag(await middle(elsePin), await middle(`${node('look_at')}.querySelector('.h')`));
  assert.match(await text(), / {4}else\n {8}look_at\(self\.pos\)\n/); assert.equal(await count('#menu'), 0);
});
it('a value goes into a field, or into a new node that can use it', async () => {
  const value = `[...${node('Guard')}.querySelectorAll('.r')].find((e) => e.textContent.includes('foe')).querySelector('b')`;
  await drag(await middle(value), await middle(`${node('look_at')}.querySelector('.v')`));
  assert.match(await text(), /look_at\(foe\)/);
  await open(START);
  const look = await middle(node('look_at'));
  await drag(await middle(value), { x: look.l + 80, y: look.b + 100 });
  assert.equal((await titles())[0], 'if not none'); await page.keyboard.press('Enter');
  assert.match(await text(), /look_at\(self\.pos\)\n {4}if foe != none\n$/);
  // Inside, it is known to be there.
  await page.keyboard.press('Enter'); assert.match(await said('#menu .to'), /inside if/); await page.keyboard.type('go_to'); await page.keyboard.press('Enter');
  assert.match(await text(), /if foe != none\n {8}go_to\(foe at speed 4\)\n$/);
});
it('names are asked for, else goes on inside, and whole lines work', async () => {
  await page.keyboard.press('Escape'); await page.evaluate($("querySelector('[data-top]').scrollIntoView()"));
  const plus = await middle("r.querySelector('[data-top]')"); await page.mouse.click(plus.x, plus.y);
  await page.keyboard.type('setting'); await page.keyboard.press('Enter'); await page.keyboard.type('size'); await page.keyboard.press('Enter');
  assert.match(await text(), /var foe = none\nprop size = 1\.0\n/);
  await open('script A\n\non start\n    if true\n        log(1)\n');
  const branch = await middle(`${node('if')}.querySelector('.h')`); await page.mouse.click(branch.x, branch.y); await page.keyboard.press('Enter');
  assert.equal((await titles())[0], 'else'); await page.keyboard.press('Enter'); assert.match(await said('#menu .to'), /inside else/);
  await page.keyboard.type('x = 5'); await page.keyboard.press('Enter');
  assert.equal(await text(), 'script A\n\non start\n    if true\n        log(1)\n    else\n        x = 5\n');
});
it('copy, paste, duplicate, delete, undo', async () => {
  const look = await middle(`${node('look_at')}.querySelector('.h')`); await page.mouse.click(look.x, look.y);
  await page.keyboard.press('Control+d'); assert.equal((await text()).match(/look_at/g)?.length, 2);
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v'); assert.equal((await text()).match(/look_at/g)?.length, 3);
  await page.keyboard.press('Delete'); await page.keyboard.press('Delete'); assert.equal((await text()).match(/look_at/g)?.length, 1);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z'); assert.equal(await text(), START);
});
it('suggestions in the text stay out of the way', async () => {
  const write = async (t: string): Promise<void> => { await page.evaluate($("getElementById('src').focus()")); await page.keyboard.press('Control+End'); await page.keyboard.type(t); await page.waitForTimeout(20); }, open_ = (): Promise<boolean> => page.evaluate(`!!${$("getElementById('sug')")} && !${$("getElementById('sug')")}.hidden`);
  await write('    l'); assert.equal(await open_(), false, 'one letter');
  await page.keyboard.type('oo'); assert.equal(await open_(), true); assert.equal(await count('#sug .on'), 0, 'nothing is picked yet');
  await page.keyboard.press('Enter'); assert.match(await text() + (await page.evaluate($("getElementById('src').value"))), /\n {4}loo\n {4}$/, 'Enter is a new line');
  await page.keyboard.type('loo'); await page.keyboard.press('Tab'); assert.match(await page.evaluate($("getElementById('src').value")), /look_at\(\)$/);
  await open('script A\n\nvar pos = 1\nvar position = 2\n\non start\n'); await write('    pos'); assert.equal(await open_(), false, 'the word is whole');
});
