// Screenshot of the whole floor plan + what the NPCs are doing. Usage: node tests/e2e/overview.mjs [baseUrl] [out.png] [seconds]
import { chromium } from 'file:///C:/Users/HP/lemo-opuscar/node_modules/playwright-core/index.mjs';
import { EXE, ARGS } from 'file:///C:/Users/HP/lemo-opuscar/core/render/browser.mjs';
const [BASE = 'http://127.0.0.1:8787', OUT = 'overview.png', SECS = '20'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: EXE, args: ARGS });
const p = await b.newPage({ viewport: { width: 1100, height: 800 } });
const errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto(`${BASE}/?room=overview${Date.now().toString(36)}`);
await p.waitForSelector('#nm'); await p.fill('#nm', 'Viewer'); await p.click('#nmgo');
await p.waitForFunction(() => window.__game?.scene.isActive('office'));
await p.waitForTimeout(+SECS * 1000);
await p.evaluate(() => { const s = window.__game.scene.getScene('office'), c = s.cameras.main; c.stopFollow(); c.setZoom(960 / 3008); c.centerOn(1504, 720); s.mini.setVisible(false);
  document.getElementById('hud').style.display = 'none'; });
await p.waitForTimeout(300);
const el = await p.$('#stage canvas'); await el.screenshot({ path: OUT });
console.log(JSON.stringify(await p.evaluate(() => window.__game.scene.getScene('office').constructor.name)));
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
await b.close();
