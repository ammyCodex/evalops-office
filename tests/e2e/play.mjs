// Browser end-to-end test: two players in the same room. Usage:
//   node tests/e2e/play.mjs [baseUrl] [outDir]
import { chromium } from 'file:///C:/Users/HP/lemo-opuscar/node_modules/playwright-core/index.mjs';
import { EXE, ARGS } from 'file:///C:/Users/HP/lemo-opuscar/core/render/browser.mjs';
const BASE = process.argv[2] || 'http://127.0.0.1:8787', OUT = process.argv[3] || '.';
const room = 'e2e' + Date.now().toString(36);
const b = await chromium.launch({ executablePath: EXE, args: ARGS });
const errs = [];
async function player(name, char) {
  const p = await b.newPage({ viewport: { width: 1100, height: 800 } });
  p.on('pageerror', e => errs.push(name + ': ' + e));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errs.push(name + ': ' + m.text()); });
  await p.goto(`${BASE}/?room=${room}`);
  await p.waitForSelector('#nm', { timeout: 20000 });
  await p.click(`.cs-tile[data-id="${char}"]`);
  await p.fill('#nm', name); await p.click('#nmgo');
  await p.waitForFunction(() => window.__game?.scene.isActive('office'), null, { timeout: 20000 });
  return p;
}
const scene = p => p.evaluateHandle(() => window.__game.scene.getScene('office'));
const st = (p, f) => p.evaluate(f);
const A = await player('Ammy', 'avatar-03');
const B = await player('Bob', 'sam');
await A.waitForTimeout(2500);
const view = p => st(p, () => { const s = window.__game.scene.getScene('office'); return { net: s.net.status, desk: s.net.desk, remotes: [...s.net.remotes.values()].map(r => [r.name, r.char, r.desk]), me: [Math.round(s.P.x), Math.round(s.P.y), s.P.pose] }; });
console.log('A', JSON.stringify(await view(A)));
console.log('B', JSON.stringify(await view(B)));
await A.screenshot({ path: OUT + '/1-spawn.png' });
// walk: hold left for a bit, check we moved and didn't pass walls
const before = await view(A);
await A.keyboard.down('ArrowUp'); await A.waitForTimeout(500); await A.keyboard.up('ArrowUp');
await A.keyboard.down('ArrowLeft'); await A.waitForTimeout(900); await A.keyboard.up('ArrowLeft');
const after = await view(A);
console.log('moved', JSON.stringify(before.me), '->', JSON.stringify(after.me));
await B.waitForTimeout(600);
console.log('B sees A at', JSON.stringify(await st(B, () => [...window.__game.scene.getScene('office').net.remotes.values()].map(r => [Math.round(r.x), Math.round(r.y), r.pose]))));
await A.screenshot({ path: OUT + '/2-walk.png' });
// teleport A next to its desk and sit (E)
const deskInfo = await st(A, () => { const s = window.__game.scene.getScene('office'); const id = s.myDeskId(); return id; });
console.log('A desk', deskInfo);
await st(A, () => { const s = window.__game.scene.getScene('office'); const d = s.targets(); const seatId = s.myDeskId();
  const seat = window.__layout ? null : null; const sp = s.nearest; void sp; void d; void seat;
  const S = [...document.querySelectorAll('x')]; void S;
  const t = s.targets().find(t => t.label === 'Sit down & log in'); s.P.x = t.x; s.P.y = t.y; });
await A.waitForTimeout(200); await A.keyboard.press('e'); await A.waitForTimeout(900);
console.log('A at desk', await st(A, () => [getComputedStyle(document.getElementById('os')).display, window.__game.scene.getScene('office').P.pose]));
await A.screenshot({ path: OUT + '/3-desk.png' });
await A.click('#stand'); await A.waitForTimeout(700);
// lunch: go to the microwave spot, E, then to a dining seat, E
await st(A, () => { const s = window.__game.scene.getScene('office'); const t = s.targets().find(t => t.label === 'Heat up lunch'); s.P.x = t.x; s.P.y = t.y; });
await A.keyboard.press('e'); await A.waitForTimeout(300);
await st(A, () => { const s = window.__game.scene.getScene('office'); const t = s.targets().find(t => t.label === 'Sit & eat lunch 🍜'); s.P.x = t.x; s.P.y = t.y; });
await A.keyboard.press('e'); await A.waitForTimeout(800);
console.log('A eating', JSON.stringify(await st(A, () => { const s = window.__game.scene.getScene('office'); return [s.P.pose, s.P.food]; })));
await B.waitForTimeout(400);
console.log('B sees A pose', JSON.stringify(await st(B, () => [...window.__game.scene.getScene('office').net.remotes.values()].map(r => [r.pose, r.food]))));
await A.screenshot({ path: OUT + '/4-lunch.png' });
// chat
await B.keyboard.press('Enter'); await B.keyboard.type('hello team'); await B.keyboard.press('Enter'); await A.waitForTimeout(600);
console.log('A chat log', await A.textContent('#chatlog'));
// jump + nap
await st(A, () => { const s = window.__game.scene.getScene('office'); s.standUp(); const t = s.targets().find(t => t.label === 'Power nap 😴'); s.P.x = t.x; s.P.y = t.y; });
await A.keyboard.press('e'); await A.waitForTimeout(900);
console.log('A nap', await st(A, () => window.__game.scene.getScene('office').P.pose));
await A.screenshot({ path: OUT + '/5-nap.png' });
// NPC activities so far
console.log('NPCs', JSON.stringify(await st(A, () => window.__game.scene.getScene('office').constructor && [])));
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
await b.close();
