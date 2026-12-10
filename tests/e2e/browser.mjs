// Multiplayer browser tests with isolated browser contexts (one per player).
//   node tests/e2e/browser.mjs [baseUrl] [screenshotDir]
import { chromium } from 'playwright-core';
const EXE = process.env.PLAYWRIGHT_CHROME || undefined, ARGS = [];
const BASE = process.argv[2] || 'http://127.0.0.1:8787', OUT = process.argv[3] || '.';
const room = 'br' + Date.now().toString(36);
const b = await chromium.launch({ executablePath: EXE, args: ARGS });
const errs = []; let fails = 0;
const check = (ok, id, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${what}`); if (!ok) fails++; };
const scene = 'window.__game.scene.getScene("office")';

async function open(ctx, name, char, { blockArt = false, roomName = room } = {}) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(name + ': ' + e));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|Failed to load resource/.test(m.text())) errs.push(name + ': ' + m.text()); });
  if (blockArt) await p.route('**/office-characters.png', r => r.abort());
  await p.goto(`${BASE}/?room=${roomName}`);
  if (await p.waitForSelector('#nm', { timeout: 15000 }).catch(() => null)) {
    await p.click(`.cs-tile[data-id="${char}"]`); await p.fill('#nm', name); await p.click('#nmgo');
  }
  await p.waitForFunction(s => { const o = eval(s); return o && o.net && o.net.status === 'online'; }, scene, { timeout: 20000, polling: 100 });
  return p;
}
const st = (p, f, arg) => p.evaluate(f, arg);
/** walk to an interaction target (by id, or by label) using the game's own click-to-walk path */
async function walk(p, key) {
  await p.bringToFront();                                                     // background tabs get throttled frames (and walk slowly by design)
  const t = await st(p, k => { const s = window.__game.scene.getScene('office'); const t = s.targets().find(t => t.id === k || t.label === k); if (t) s.walkTo(t.x, t.y); return t && { x: t.x, y: t.y }; }, key);
  if (!t) throw new Error('no target ' + key);
  const ok = await p.waitForFunction(t => { const s = window.__game.scene.getScene('office'); return Math.hypot(s.P.x - t.x, s.P.y - t.y) < 8; }, t, { timeout: 30000, polling: 100 }).then(() => true, () => false);
  if (!ok) throw new Error(`walk to ${key} got stuck at ${JSON.stringify(await me(p))}, target ${JSON.stringify(t)}, fps ${await st(p, () => Math.round(window.__game.loop.actualFps))}, route ${await st(p, () => window.__game.scene.getScene('office').route.length)}`);
  await p.waitForTimeout(250);
}
const me = p => st(p, () => { const s = window.__game.scene.getScene('office'); return { x: Math.round(s.P.x), y: Math.round(s.P.y), pose: s.P.pose, seat: s.P.seat?.id ?? null, desk: s.net.desk, id: s.net.id, status: s.net.status }; });
const remotes = p => st(p, () => [...window.__game.scene.getScene('office').net.remotes.values()].map(r => ({ name: r.name, char: r.char, x: Math.round(r.x), pose: r.pose, desk: r.desk, food: r.food, away: r.away })));

const ctxA = await b.newContext({ viewport: { width: 1100, height: 800 } }), ctxB = await b.newContext({ viewport: { width: 1100, height: 800 } });
// A01: all 16 avatars render in the picker
{
  const p = await ctxA.newPage(); await p.goto(`${BASE}/?room=${room}`); await p.waitForSelector('#nm');
  const painted = await p.$$eval('.cs-tile canvas', cs => cs.map(c => { const d = c.getContext('2d').getImageData(0, 0, 64, 64).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; }));
  check(painted.length === 16 && painted.every(n => n > 200), 'A01', `16 avatars drawn (${painted.length})`);
  check(await p.$eval('.cs-tile[data-id="amisha"]', e => e.disabled), 'A01', 'owner avatar locked for others');
  await p.close();
}
const XSS = '<img src=x onerror=window.__xss=1>';
const A = await open(ctxA, XSS, 'sam'), B = await open(ctxB, 'Bob', 'sam');
await A.waitForTimeout(800);
// A02 + A10
const seenByB = await remotes(B);
check(seenByB.length === 1 && seenByB[0].char === 'sam', 'A02', 'two players may pick the same avatar');
check(seenByB[0]?.name === XSS.slice(0, 14), 'A10', 'HTML name arrives as plain text');
check(await st(B, () => window.__xss === undefined && !document.querySelector('img[src="x"]')), 'A10', 'no script ran from the name');
await A.keyboard.press('Enter'); await A.keyboard.type('<b onmouseover=alert(1)>hi</b>'); await A.keyboard.press('Enter');
await B.waitForFunction(() => document.getElementById('chatlog').textContent.includes('<b onmouseover'), null, { timeout: 5000 }).catch(() => {});
check(await st(B, () => !document.querySelector('#chatlog b[onmouseover]') && document.getElementById('chatlog').textContent.includes('<b onmouseover')), 'A10', 'chat HTML shown as text');
// S01 movement sync
const a0 = await me(A); await A.keyboard.down('ArrowLeft'); await A.waitForTimeout(600); await A.keyboard.up('ArrowLeft'); await B.waitForTimeout(500);
const a1 = await me(A), bSeesA = (await remotes(B))[0];
check(a1.x < a0.x - 40 && Math.abs(bSeesA.x - a1.x) < 6, 'S01', `B sees A move (${a0.x}→${a1.x}, B sees ${bSeesA.x})`);
// M06 losing focus stops the character
await A.keyboard.down('ArrowLeft'); await A.waitForTimeout(150); await st(A, () => dispatchEvent(new Event('blur'))); const f1 = await me(A); await A.waitForTimeout(300); const f2 = await me(A); await A.keyboard.up('ArrowLeft');
check(f1.x === f2.x, 'M06', 'window blur stops movement');
// W01/D01 own desk; D02 someone else's desk
await walk(A, 'Sit down & log in'); await A.keyboard.press('e'); await A.waitForTimeout(900);
check(await st(A, () => getComputedStyle(document.getElementById('os')).display === 'block'), 'W01', 'own desk opens EvalOS');
await A.screenshot({ path: OUT + '/b-desk.png' });
const aDesk = (await me(A)).desk;
await st(B, d => { const s = window.__game.scene.getScene('office'); const t = s.targets().find(t => t.label.startsWith('Desk P' + (d + 1))); s.walkTo(t.x, t.y); }, aDesk);
await B.bringToFront(); await B.waitForFunction(() => window.__game.scene.getScene('office').route.length === 0, null, { timeout: 30000 }); await B.keyboard.press('e'); await B.waitForTimeout(700);
check(await st(B, () => getComputedStyle(document.getElementById('os')).display !== 'block' && !window.__game.scene.getScene('office').P.seat), 'D02', 'cannot sit at another player\'s desk');
await A.click('#stand'); await A.waitForTimeout(600);
// D06 both go for the same sofa seat
await walk(A, 'sofa-1'); await walk(B, 'sofa-1');
const [sa, sb] = [await me(A), await me(B)];
check(Math.hypot(sa.x - sb.x, sa.y - sb.y) < 10, 'D06', 'both players reached the same seat');
await Promise.all([A.keyboard.press('e'), B.keyboard.press('e')]); await A.waitForTimeout(1000);
const seated = [(await me(A)).seat, (await me(B)).seat].filter(Boolean);
check(seated.length === 1, 'D06', `pressing E together: exactly one player got the seat (${seated.join(',')})`);
for (const p of [A, B]) { if ((await me(p)).seat) await p.keyboard.press('e'); }
await A.waitForTimeout(400);
// lunch: heat, sit, eat; B sees it
await walk(A, 'lunch'); await A.keyboard.press('e'); await A.waitForTimeout(300);
await walk(A, 'Sit & eat lunch 🍜'); await A.keyboard.press('e');
await B.waitForFunction(() => [...window.__game.scene.getScene('office').net.remotes.values()].some(r => r.pose === 'eat'), null, { timeout: 5000 }).catch(() => {});
check((await me(A)).pose === 'eat' && (await remotes(B))[0].pose === 'eat', 'S01', 'eating is synced to the other player');
await A.screenshot({ path: OUT + '/b-lunch.png' });
// N02 refresh: same desk, spot kept
const beforeRefresh = await me(A);
await A.reload(); await A.waitForFunction(s => { const o = eval(s); return o && o.net && o.net.status === 'online'; }, scene, { timeout: 20000, polling: 100 });
const afterRefresh = await me(A);
check(afterRefresh.desk === beforeRefresh.desk && afterRefresh.id === beforeRefresh.id, 'N02', `refresh keeps the same player and desk ${JSON.stringify(beforeRefresh)} → ${JSON.stringify(afterRefresh)}`);
check(Math.hypot(afterRefresh.x - beforeRefresh.x, afterRefresh.y - beforeRefresh.y) < 120, 'N02', 'refresh restores the position');
check((await remotes(B)).length === 1, 'N11', 'no duplicate avatar after refresh');
check((await remotes(B))[0]?.char === 'sam', 'A04', 'after a refresh the chosen avatar is restored and synced');
// N07 second tab
const A2 = await ctxA.newPage(); A2.on('pageerror', e => errs.push('A2: ' + e)); await A2.goto(`${BASE}/?room=${room}`);
await A2.waitForFunction(s => { const o = eval(s); return o && o.net && o.net.status === 'online'; }, scene, { timeout: 20000, polling: 100 });
await A.waitForSelector('#replacedbox', { timeout: 5000 }).catch(() => {});
check(!!(await A.$('#replacedbox')) && (await me(A2)).desk === afterRefresh.desk, 'N07', 'second tab takes over; first tab pauses; no extra desk');
check((await remotes(B)).length === 1, 'N07', 'other players still see one avatar');
await A.click('#usehere'); await A.waitForFunction(s => eval(s).net.status === 'online', scene, { timeout: 10000 });
await A2.waitForSelector('#replacedbox', { timeout: 5000 }).catch(() => {});
check(!!(await A2.$('#replacedbox')), 'N07', '"use it here" moves the session back');
await A2.close();
// A06 character art fails to load: fallback figures, game still works
const ctxC = await b.newContext(); const C = await open(ctxC, 'Cara', 'avatar-02', { blockArt: true, roomName: room + 'x' });
check((await me(C)).status === 'online', 'A06', 'game runs with placeholder art when the sprite sheet fails');
console.log(errs.length ? 'PAGE ERRORS:\n' + errs.join('\n') : 'no page errors');
await b.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails || errs.length ? 1 : 0);
