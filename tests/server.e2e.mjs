// End-to-end test of the room server against `wrangler dev` (or a deployed URL):
//   node tests/server.e2e.mjs [http://127.0.0.1:8787] [path/to/EVALOPS_OWNER_KEY.txt]
import fs from 'node:fs';
const BASE = (process.argv[2] || 'http://127.0.0.1:8787').replace(/^http/, 'ws');
const KEYFILE = process.argv[3];
const room = 'e2e-' + Date.now().toString(36);
let failures = 0;
const check = (ok, what) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const motion = { x: 900, y: 1200, dir: 'down', pose: 'stand', mug: false, food: false };

function connect(name, char) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE}/ws/${room}`), inbox = [];
    const c = { ws, inbox, name, welcome: null, me: null, full: false };
    ws.onmessage = e => { const m = JSON.parse(e.data); inbox.push(m);
      if (m.t === 'welcome') { c.welcome = m; ws.send(JSON.stringify({ t: 'hello', profile: { name, char, outfit: 'hoodie' }, motion })); }
      if (m.t === 'profile' && c.welcome && m.id === c.welcome.id) c.me = m;
      if (m.t === 'full') { c.full = true; resolve(c); } };
    ws.onclose = () => { if (!c.welcome) resolve(c); };
    ws.onerror = reject;
    const wait = setInterval(() => { if (c.me) { clearInterval(wait); resolve(c); } }, 20);
  });
}

const players = [];
for (let i = 0; i < 10; i++) players.push(await connect('P' + i, i === 0 ? 'amisha' : 'avatar-0' + ((i % 9) + 1)));
check(players.every(p => p.me), '10 players joined');
const desks = players.map(p => p.me.desk);
check(new Set(desks).size === 10 && desks.every(d => d >= 0 && d < 10), 'each got a different desk: ' + desks.join(','));
check(players[0].me.profile.char === 'avatar-01', 'non-owner asking for amisha was given avatar-01');
const eleventh = await connect('P10', 'sam');
check(eleventh.full, '11th player got "room full"');

// chat + rate limit
players[1].ws.send(JSON.stringify({ t: 'chat', text: 'hello <b>team</b>' }));
players[1].ws.send(JSON.stringify({ t: 'chat', text: 'spam' }));
await sleep(400);
const chats = players[2].inbox.filter(m => m.t === 'chat');
check(chats.length === 1 && chats[0].text === 'hello <b>team</b>', 'chat delivered once, second message rate-limited');

// bad motion is ignored
players[3].ws.send(JSON.stringify({ t: 'move', motion: { x: -5, y: 1e9, dir: 'nope', pose: 'fly' } }));
players[3].ws.send(JSON.stringify({ t: 'move', motion: { ...motion, x: 1000, pose: 'walk' } }));
await sleep(300);
const moves = players[4].inbox.filter(m => m.t === 'move');
check(moves.length === 1 && moves[0].motion.x === 1000, 'invalid move dropped, valid move relayed');

// admin is refused for non-owners
players[5].ws.send(JSON.stringify({ t: 'admin' })); await sleep(300);
check(players[5].inbox.some(m => m.t === 'error'), 'admin refused for a non-owner');

// owner: sign the server nonce with the private key
if (KEYFILE) {
  players.at(-1).ws.close(); await sleep(300);
  const owner = await connect('Ammy', 'amisha');
  const jwk = JSON.parse(Buffer.from(fs.readFileSync(KEYFILE, 'utf8').split('\n')[1].trim(), 'base64').toString());
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode('evalops-owner|' + owner.welcome.nonce))).toString('base64');
  owner.ws.send(JSON.stringify({ t: 'owner', sig })); await sleep(300);
  check(owner.inbox.some(m => m.t === 'owner' && m.ok), 'owner signature verified by the server');
  owner.ws.send(JSON.stringify({ t: 'profile', profile: { name: 'Ammy', char: 'amisha', outfit: 'suit' } })); await sleep(300);
  const seen = players[1].inbox.filter(m => m.t === 'profile' && m.id === owner.welcome.id).at(-1);
  check(seen && seen.profile.char === 'amisha' && seen.owner && seen.desk === -2, 'others see the owner as Amisha at the AMISHA desk');
  owner.ws.send(JSON.stringify({ t: 'admin' })); await sleep(400);
  const adm = owner.inbox.find(m => m.t === 'admin');
  check(adm && adm.rooms.some(r => r.room === room && r.count === 10), 'admin lists this room with 10 players');
  // replaying the owner's signature from another socket must fail (different nonce)
  const thief = players[2]; thief.ws.send(JSON.stringify({ t: 'owner', sig })); await sleep(300);
  check(thief.inbox.some(m => m.t === 'owner' && !m.ok), 'replayed owner signature rejected');
  owner.ws.close();
}
for (const p of players) try { p.ws.close(); } catch {}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
