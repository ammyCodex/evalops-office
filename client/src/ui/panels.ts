// Character select, owner login, admin panel, chat, room switching.
import { CHARS, CHAR_BY_ID, OUTFITS, frameCell, variantOf } from '../chars';
import { me, saveProfile, ROOM, goToRoom, newRoomName } from '../game/profile';
import { isOwner, ownerLogin } from '../net/owner';
import type { Net } from '../net/client';
import { ROOM_CAP, type RoomSummary } from '../../../shared/protocol';
import { $, beep, esc, modal, toast, ui } from './dom';

let sheet: HTMLCanvasElement | null = null;
export const setSheet = (c: HTMLCanvasElement) => { sheet = c; };
function paint(cv: HTMLCanvasElement, variant: string, dir: 'down' | 'left' | 'right' | 'up', scale: number) {
  const g = cv.getContext('2d')!; g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height);
  if (!sheet) return;
  const c = frameCell(variant, dir, 0); g.drawImage(sheet, c.x, c.y, 64, 64, 0, 0, 64 * scale, 64 * scale);
}

/** pick a character + name. first = the welcome screen before the shift starts */
export function charSelect(first: boolean, onDone: () => void) {
  let pick = me.char === 'amisha' && !isOwner() ? 'avatar-01' : me.char, outfit = me.outfit, spin = 0;
  const { el, close } = modal('namebox', `<h2>${first ? 'WELCOME TO THE AI TEAM' : 'CHANGE CHARACTER'}</h2>
    <div class="cs-wrap"><div class="cs-grid" id="csgrid"></div>
      <div class="cs-side"><canvas id="csbig" width="128" height="128"></canvas><div id="csinfo"></div><div id="csout"></div>
        <input id="nm" maxlength="14" autocomplete="off" placeholder="your name">
        <button class="btn ok" id="nmgo">${first ? 'Start shift ▶' : 'Save ✓'}</button>
        <small>Saved on this device. Other players see your character and name.</small></div></div>`, () => clearInterval(timer));
  el.querySelector('.card')!.classList.add('charsel');
  const grid = el.querySelector<HTMLElement>('#csgrid')!;
  for (const c of CHARS) {
    const b = document.createElement('button'); b.className = 'cs-tile'; b.dataset.id = c.id; b.title = `${c.name} · ${c.hair} · ${c.outfit}`;
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; paint(cv, c.id, 'down', 1);
    b.append(cv, Object.assign(document.createElement('span'), { textContent: c.name }));
    if (c.id === 'amisha' && !isOwner()) { b.disabled = true; b.classList.add('locked'); b.title = 'Reserved for the game owner'; b.querySelector('span')!.textContent = '🔒 Amisha'; }
    b.onclick = () => { pick = c.id; refresh(); beep(760, .04); };
    grid.appendChild(b);
  }
  const big = el.querySelector<HTMLCanvasElement>('#csbig')!;
  function refresh() {
    grid.querySelectorAll<HTMLElement>('.cs-tile').forEach(t => t.classList.toggle('on', t.dataset.id === pick));
    const c = CHAR_BY_ID[pick];
    el.querySelector('#csinfo')!.innerHTML = `<b>${c.name}</b><br><small>${c.role}<br>${c.hair}<br>${pick === 'amisha' ? OUTFITS[outfit].label : c.outfit}</small>`;
    const out = el.querySelector<HTMLElement>('#csout')!;
    out.innerHTML = pick === 'amisha' && isOwner() ? Object.entries(OUTFITS).map(([k, o]) => `<button class="btn ${k === outfit ? 'ok' : ''}" data-out="${k}" style="font-size:10px;padding:5px 7px;margin:2px">${o.label}</button>`).join('') : '';
    out.querySelectorAll<HTMLElement>('[data-out]').forEach(x => { x.onclick = () => { outfit = x.dataset.out!; refresh(); paintBig(); }; });
  }
  const paintBig = () => paint(big, variantOf(pick, outfit), (['down', 'left', 'up', 'right'] as const)[spin++ % 4], 2);
  refresh(); paintBig(); const timer = setInterval(paintBig, 650);
  const input = el.querySelector<HTMLInputElement>('#nm')!; input.value = me.name; setTimeout(() => input.focus(), 50);
  const go = () => {
    saveProfile(input.value.trim().slice(0, 14) || me.name || 'Engineer', pick, outfit);
    close(); onDone();
    if (!first) toast('🧍 You are now ' + CHAR_BY_ID[pick].name);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  el.querySelector<HTMLButtonElement>('#nmgo')!.onclick = go;
}

/** paste the owner key once; this device then proves ownership on every connection */
export function ownerBox(net: Net, openAdmin: () => void) {
  const { el, close } = modal('ownerbox', `<h2>OWNER LOGIN</h2>${isOwner() ? 'This device is verified as the owner. 👑' : 'Paste your owner key (line 2 of EVALOPS_OWNER_KEY.txt). It stays on this device.'}<br><br>
    ${isOwner() ? '' : '<input id="ownkey" type="password" autocomplete="off" class="field">'}
    <p><button class="btn ok" id="ownok">${isOwner() ? 'Open admin panel' : 'Verify'}</button> <button class="btn" id="ownx">Close</button> <span id="ownmsg"></span></p>`);
  el.querySelector<HTMLButtonElement>('#ownx')!.onclick = close;
  const inp = el.querySelector<HTMLInputElement>('#ownkey'); inp?.focus();
  el.querySelector<HTMLButtonElement>('#ownok')!.onclick = async () => {
    if (isOwner()) { close(); openAdmin(); return; }
    try { await ownerLogin(inp!.value); close(); await net.reconnectAsOwner(); toast('👑 Owner verified. Press C for Amisha, O for outfits, P for the admin panel.', 4000); }
    catch (e) { el.querySelector('#ownmsg')!.innerHTML = '<span class="fail">✗ ' + esc((e as Error).message) + '</span>'; }
  };
}

/** owner only: everyone in every room, chat log, jump to a room. The server refuses this for anyone else. */
export function adminPanel(net: Net, myWhere: () => string) {
  if (!isOwner()) return;
  let rooms: RoomSummary[] = [];
  const { el, close } = modal('adminbox', '', () => { clearInterval(tmr); net.onAdmin = () => {}; });
  el.querySelector('.card')!.setAttribute('style', 'max-width:900px;width:100%');
  net.onAdmin = r => { rooms = r; render(); };
  const render = () => {
    if (document.activeElement?.id === 'adroom') return;
    const now = performance.now(), here = [...net.remotes.values()];
    el.querySelector('.card')!.innerHTML = `<h2>ADMIN · ROOM ${esc(ROOM.toUpperCase())} · ${here.length + 1}/${ROOM_CAP} · ${esc(net.status)}</h2>
      <table class="t"><tr><th>player</th><th>character</th><th>desk</th><th>doing</th><th>seen</th></tr>
      <tr><td>${esc(me.name)} 👑 (you)</td><td>${esc(CHAR_BY_ID[me.char]?.name)}</td><td>${net.desk === -2 ? 'AMISHA' : net.desk >= 0 ? 'P' + (net.desk + 1) : '—'}</td><td>${esc(myWhere())}</td><td>now</td></tr>
      ${here.map(p => `<tr><td>${esc(p.name)}${p.owner ? ' 👑' : ''}</td><td>${esc(CHAR_BY_ID[p.char]?.name ?? '?')}</td><td>${p.desk >= 0 ? 'P' + (p.desk + 1) : p.desk === -2 ? 'AMISHA' : '—'}</td><td>${esc(p.pose)}${p.mug ? ' ☕' : ''}${p.food ? ' 🍜' : ''}</td><td>${Math.round((now - p.seen) / 1000)}s</td></tr>`).join('')}</table>
      <b>All rooms</b> <small style="color:var(--muted)">(from the server)</small>
      <table class="t"><tr><th>room</th><th>players</th><th>who</th></tr>${rooms.map(r => `<tr><td><a href="?room=${encodeURIComponent(r.room)}">${esc(r.room)}</a></td><td>${r.count}/${ROOM_CAP}</td><td>${r.players.map(p => esc(p.name) + (p.owner ? ' 👑' : '') + ' <small>(' + esc(p.pose) + ')</small>').join(', ')}</td></tr>`).join('') || '<tr><td colspan="3">loading…</td></tr>'}</table>
      <b>Chat log</b><div class="term" style="height:110px">${net.chatLog.map(l => esc(l.name + ': ' + l.text)).join('\n') || 'no messages yet'}</div>
      <p>Go to room: <input id="adroom" maxlength="24" class="field" style="width:180px" placeholder="room name"> <button class="btn" id="adgo">Go</button> <button class="btn" id="adx">Close (Esc)</button></p>`;
    el.querySelector<HTMLButtonElement>('#adx')!.onclick = close;
    const r = el.querySelector<HTMLInputElement>('#adroom')!;
    r.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') goToRoom(r.value); });
    el.querySelector<HTMLButtonElement>('#adgo')!.onclick = () => goToRoom(r.value);
  };
  render(); net.requestAdmin();
  const tmr = setInterval(() => { render(); net.requestAdmin(); }, 2000);
}

/** Enter opens a one-line chat box */
export function openChat(net: Net, sayLocal: (text: string) => void) {
  if (document.getElementById('chatin')) return;
  ui.typing = true;
  const inp = document.createElement('input'); inp.id = 'chatin'; inp.maxLength = 80; inp.autocomplete = 'off';
  inp.placeholder = net.status === 'online' ? 'Say something to the room… (Enter to send, Esc to cancel)' : 'Offline: only you will see this';
  $('screen').appendChild(inp); inp.focus();
  let closed = false;
  const done = () => { if (closed) return; closed = true; inp.remove(); setTimeout(() => { ui.typing = false; }, 0); };   // Enter removes it, then blur fires too
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') done();
    if (e.key === 'Enter') { const t = inp.value.trim(); if (t) { net.sendChat(t); sayLocal(t); } done(); }
  });
  inp.addEventListener('blur', done);
}
export function renderChatLog(net: Net) {
  const el = $('chatlog'); if (!el) return;
  el.innerHTML = net.chatLog.slice(-5).map(l => `<div><b>${esc(l.name)}:</b> ${esc(l.text)}</div>`).join('');
}

/** the room is full: wait in line (first come, first served) or take the elevator to a new floor */
export function queuedBox(position: number) {
  const old = document.getElementById('queuebox');
  if (old) { old.querySelector('#qpos')!.textContent = String(position); return; }
  modal('queuebox', `<h2>ROOM FULL · WAITING IN LINE</h2>Floor <b>${esc(ROOM)}</b> has ${ROOM_CAP} engineers (the limit). You are <b>#<span id="qpos">${position}</span></b> in line;
    you'll get the next free desk automatically.<br><br><button class="btn ok" id="fullnew">Take the elevator to a new floor ▶</button>`)
    .el.querySelector<HTMLButtonElement>('#fullnew')!.onclick = () => goToRoom(newRoomName());
}
/** the same player opened the office in another tab or device */
export function replacedBox(reclaim: () => void) {
  const { el, close } = modal('replacedbox', `<h2>OPEN IN ANOTHER TAB</h2>You opened this office somewhere else, so this tab is paused (one avatar per player).<br><br>
    <button class="btn ok" id="usehere">Use it here instead</button>`);
  el.querySelector<HTMLButtonElement>('#usehere')!.onclick = () => { close(); reclaim(); };
}
/** the elevator: new private room, or join one by name */
export function elevator() {
  const { el, close } = modal('elevbox', `<h2>🛗 ELEVATOR</h2>You are in room <b>${esc(ROOM)}</b>. Each room is its own office floor (max ${ROOM_CAP} people).<br><br>
    <button class="btn ok" id="elnew">New private floor</button> &nbsp; or go to floor: <input id="elroom" maxlength="24" class="field" style="width:150px" placeholder="room name"> <button class="btn" id="elgo">Go</button>
    <p><button class="btn" id="elx">Stay here</button></p>`);
  el.querySelector<HTMLButtonElement>('#elnew')!.onclick = () => goToRoom(newRoomName());
  const r = el.querySelector<HTMLInputElement>('#elroom')!;
  r.addEventListener('keydown', e => { if (e.key === 'Enter') goToRoom(r.value); });
  el.querySelector<HTMLButtonElement>('#elgo')!.onclick = () => goToRoom(r.value);
  el.querySelector<HTMLButtonElement>('#elx')!.onclick = close;
}
