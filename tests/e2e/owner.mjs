// Owner flow in the browser: node tests/e2e/owner.mjs <baseUrl> <path/to/EVALOPS_OWNER_KEY.txt>
import fs from 'node:fs';
import { chromium } from 'file:///C:/Users/HP/lemo-opuscar/node_modules/playwright-core/index.mjs';
import { EXE, ARGS } from 'file:///C:/Users/HP/lemo-opuscar/core/render/browser.mjs';
const [BASE, KEYFILE] = process.argv.slice(2), secret = fs.readFileSync(KEYFILE, 'utf8').split('\n')[1].trim(), room = 'own' + Date.now().toString(36);
const b = await chromium.launch({ executablePath: EXE, args: ARGS }), errs = [];
async function join(name, char) {
  const p = await b.newPage({ viewport: { width: 1100, height: 800 } }); p.on('pageerror', e => errs.push(name + ': ' + e));
  await p.goto(`${BASE}/?room=${room}`); await p.waitForSelector('#nm');
  const locked = await p.$eval('.cs-tile[data-id="amisha"]', e => e.disabled);
  await p.click(`.cs-tile[data-id="${char}"]`); await p.fill('#nm', name); await p.click('#nmgo');
  await p.waitForFunction(() => window.__game?.scene.isActive('office')); return [p, locked];
}
const [A, lockedA] = await join('Ammy', 'avatar-02');
const [B] = await join('Bob', 'sam');
console.log('amisha locked before login:', lockedA);
await A.click('#ownlink'); await A.fill('#ownkey', 'bm90IGEga2V5'); await A.click('#ownok'); await A.waitForTimeout(400);
console.log('fake key message:', await A.textContent('#ownmsg'));
await A.fill('#ownkey', secret); await A.click('#ownok'); await A.waitForTimeout(3000);
console.log('A owner/desk:', JSON.stringify(await A.evaluate(() => { const s = window.__game.scene.getScene('office'); return [s.net.owner, s.net.desk, s.myDeskId()]; })));
await A.keyboard.press('c'); await A.waitForSelector('#nm');
console.log('amisha locked after login:', await A.$eval('.cs-tile[data-id="amisha"]', e => e.disabled));
await A.click('.cs-tile[data-id="amisha"]'); await A.click('[data-out="suit"]'); await A.click('#nmgo'); await A.waitForTimeout(1200);
console.log('B sees A as:', JSON.stringify(await B.evaluate(() => [...window.__game.scene.getScene('office').net.remotes.values()].map(r => [r.name, r.char, r.outfit, r.owner, r.desk]))));
await A.keyboard.press('p'); await A.waitForTimeout(2500);
console.log('admin rows:', await A.$$eval('#adminbox table.t tr', r => r.length));
await A.screenshot({ path: process.env.OUT || 'owner.png' });
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
await b.close();
