// EvalOS: the desktop you get when you sit at a workstation. Draggable windows, one per app.
import { GATES, ITEMS, NAMES, allPass, fmt, passGate, simulate, type MetricKey, type Metrics, type Run } from '../sim/simulate';
import { MAILS, MISSIONS, S, clock, complete, onProgress, progressed } from '../game/state';
import { $, beep, ui } from './dom';

interface App { name: string; icon: string; w: number; render: (el: HTMLElement) => void }
const APPS: Record<string, App> = {
  inbox: { name: 'Inbox', icon: '📧', w: 640, render: renderInbox },
  golden: { name: 'Golden Set', icon: '🗂️', w: 720, render: renderGolden },
  runner: { name: 'Eval Runner', icon: '▶️', w: 620, render: renderRunner },
  labeler: { name: 'Labeler', icon: '🏷️', w: 640, render: renderLabeler },
  config: { name: 'Config', icon: '⚙️', w: 520, render: renderConfig },
  ci: { name: 'CI Gate', icon: '🚦', w: 700, render: renderCI },
  docs: { name: 'Eval Handbook', icon: '📘', w: 560, render: renderDocs },
};
let zTop = 10, openCount = 0, standUpHook = () => {};

/** show the desktop. kind only changes the wallpaper label (desktop monitor vs laptop) */
export function openDesk(kind: 'desktop' | 'laptop', onStandUp: () => void) {
  standUpHook = onStandUp; ui.desk = true;
  const os = $('os'); os.style.display = 'block'; os.dataset.kind = kind;
  if (S.mission === 0) complete(0, 'Logged in to EvalOS');
  refreshOS();
  if (S.mission <= 1 && !$('w-inbox')) openApp('inbox');
}
export function closeDesk() { ui.desk = false; $('os').style.display = 'none'; }
export function initEvalOS() {
  $('stand').onclick = () => standUpHook();
  addEventListener('keydown', e => { if (e.key === 'Escape' && ui.desk && !ui.modals) standUpHook(); });
  onProgress(() => { ['inbox', 'config', 'ci', 'runner'].forEach(rerender); refreshOS(); });
}

function openApp(id: string) {
  let w = $('w-' + id);
  if (w) { w.style.zIndex = String(++zTop); return; }
  const A = APPS[id], os = $('os'), ow = os.clientWidth, oh = os.clientHeight, ww = Math.min(A.w, ow - 120);
  w = document.createElement('div'); w.className = 'win'; w.id = 'w-' + id; w.style.zIndex = String(++zTop);
  w.style.width = ww + 'px'; w.style.left = Math.max(100, Math.min(ow - ww - 10, 110 + (openCount % 5) * 28)) + 'px'; w.style.top = (14 + (openCount % 5) * 24) + 'px'; openCount++;
  w.innerHTML = `<div class="tb"><span>${A.icon}</span><b>${A.name}</b><button title="close">×</button></div><div class="body"></div>`;
  os.appendChild(w);
  const win = w;
  win.addEventListener('pointerdown', () => { win.style.zIndex = String(++zTop); });
  win.querySelector<HTMLButtonElement>('.tb button')!.onclick = () => { win.remove(); refreshOS(); };
  const tb = win.querySelector<HTMLElement>('.tb')!;
  tb.addEventListener('pointerdown', e => {
    if ((e.target as HTMLElement).tagName === 'BUTTON') return;
    const sx = e.clientX - win.offsetLeft, sy = e.clientY - win.offsetTop; tb.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { win.style.left = Math.max(0, Math.min(ow - 80, ev.clientX - sx)) + 'px'; win.style.top = Math.max(0, Math.min(oh - 60, ev.clientY - sy)) + 'px'; };
    tb.addEventListener('pointermove', mv); tb.addEventListener('pointerup', () => tb.removeEventListener('pointermove', mv), { once: true });
  });
  A.render(win.querySelector<HTMLElement>('.body')!); refreshOS(); beep(780, .04);
}
const rerender = (id: string) => { const w = $('w-' + id); if (w) APPS[id].render(w.querySelector<HTMLElement>('.body')!); };
function refreshOS() {
  const needs: Record<string, boolean> = { inbox: S.unread.size > 0, golden: S.mission === 1, runner: S.mission === 2 || S.mission === 4, labeler: S.mission === 3, config: S.mission === 4, ci: S.mission === 5 };
  $('icons').innerHTML = Object.entries(APPS).map(([id, A]) => `<button class="ico" data-app="${id}"><i>${A.icon}</i>${A.name}${needs[id] ? '<span class="dot"></span>' : ''}</button>`).join('');
  $('icons').querySelectorAll<HTMLElement>('.ico').forEach(b => { b.onclick = () => openApp(b.dataset.app!); });
  $('tracker').innerHTML = `<h4>TODAY</h4><ul>${MISSIONS.map((m, i) => `<li class="${i < S.mission ? 'done' : i === S.mission ? 'now' : 'later'}">${i < S.mission ? '✓' : i === S.mission ? '▸' : '·'} ${m.t}</li>`).join('')}</ul>`;
  $('tasks').innerHTML = [...document.querySelectorAll('.win')].map(w => { const id = w.id.slice(2); return `<button class="task" data-app="${id}">${APPS[id].icon} ${APPS[id].name}</button>`; }).join(' ');
  $('tasks').querySelectorAll<HTMLElement>('.task').forEach(b => { b.onclick = () => openApp(b.dataset.app!); });
  $('clock').textContent = clock();
}

// ───────────────────────── apps
let mailSel = 0;
function renderInbox(el: HTMLElement) {
  if (!S.mails.length) { el.innerHTML = '<p>No mail yet.</p>'; return; }
  if (!S.mails.includes(mailSel)) mailSel = S.mails[S.mails.length - 1];
  S.unread.delete(mailSel);
  const M = MAILS[mailSel];
  el.innerHTML = `<div class="mail"><div class="list">${S.mails.slice().reverse().map(i => `<button data-i="${i}" class="${i === mailSel ? 'sel' : ''} ${S.unread.has(i) ? 'unread' : ''}"><b>${MAILS[i].sub}</b><br><small>${MAILS[i].from}</small></button>`).join('')}</div>
    <div><b>${M.sub}</b><br><small style="color:var(--muted)">from ${M.from}</small><hr style="border-color:var(--line)"><div>${M.body}</div></div></div>`;
  el.querySelectorAll<HTMLElement>('.list button').forEach(b => { b.onclick = () => { mailSel = +b.dataset.i!; renderInbox(el); refreshOS(); }; });
  refreshOS();
}
function renderGolden(el: HTMLElement) {
  const flags = S.goldenFlags;
  el.innerHTML = `<div class="note">A <b>golden set</b> = test questions + trusted reference answers. Check each reference against its source doc. <b>Flag the wrong ones.</b></div>
    <table class="t"><tr><th>#</th><th>question</th><th>reference answer</th><th>source doc</th><th>flag</th></tr>
    ${ITEMS.map(it => `<tr><td>${it.id}</td><td>${it.q}</td><td>${it.ref}</td><td style="color:var(--muted)">${it.doc}</td><td><input type="checkbox" data-id="${it.id}" ${flags.has(it.id) ? 'checked' : ''} ${S.goldenDone ? 'disabled' : ''}></td></tr>`).join('')}</table>
    <button class="btn" id="gsub" ${S.goldenDone ? 'disabled' : ''}>Submit review</button> <span id="gmsg"></span>`;
  el.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach(c => { c.onchange = () => { if (c.checked) flags.add(+c.dataset.id!); else flags.delete(+c.dataset.id!); }; });
  el.querySelector<HTMLButtonElement>('#gsub')!.onclick = () => {
    const wrong = ITEMS.filter(i => i.refWrong).map(i => i.id), missed = wrong.filter(i => !flags.has(i)), extra = [...flags].filter(i => !wrong.includes(i));
    const msg = el.querySelector<HTMLElement>('#gmsg')!;
    if (!missed.length && !extra.length) {
      S.goldenDone = true; complete(1, 'Golden set cleaned'); renderGolden(el);
      el.querySelector<HTMLElement>('#gmsg')!.innerHTML = '<span class="pass">✓ Correct. #1 says 60 days but the doc says 30; #3 says all plans get SSO but it\'s Enterprise-only.</span>';
    } else { beep(200, .2, 'sawtooth'); msg.innerHTML = `<span class="fail">Not yet. ${missed.length ? missed.length + ' wrong reference(s) still unflagged. ' : ''}${extra.length ? 'Row ' + extra.join(', ') + ' is actually correct.' : ''}</span>`; }
  };
}
function metricTable(m: Metrics, prev: Metrics | null) {
  const keys: MetricKey[] = ['faith', 'recall', 'mrr', 'inj', 'p95', 'p50', 'cost'];
  return `<table class="t"><tr><th>metric</th>${prev ? '<th>baseline</th>' : ''}<th>this run</th><th>gate</th></tr>
    ${keys.map(k => { const g = GATES[k]; return `<tr><td>${NAMES[k]}</td>${prev ? `<td style="color:var(--muted)">${fmt(k, prev[k])}</td>` : ''}
      <td class="${g ? (passGate(k, m[k]) ? 'pass' : 'fail') : ''}">${fmt(k, m[k])}</td><td>${g ? g[1] + ' ' + (k === 'p95' ? '2.5 s' : g[0].toFixed(2)) : '—'}</td></tr>`; }).join('')}</table>`;
}
let running = false;
function renderRunner(el: HTMLElement) {
  const c = S.cfg;
  el.innerHTML = `<div>Config: <b>top-k ${c.k}</b> · <b>chunk ${c.chunk}</b> · <b>temp ${c.temp.toFixed(1)}</b> · <b>guardrails ${c.guard ? 'on' : 'off'}</b> &nbsp;<small style="color:var(--muted)">(change it in Config)</small></div>
    <p><button class="btn" id="run" ${running || S.mission < 2 ? 'disabled' : ''}>▶ Run eval on golden set (10 items)</button> ${S.mission < 2 ? '<small style="color:var(--muted)">Clean the golden set first.</small>' : ''}</p>
    <div class="term" id="term">${S.termLog || '$ evalctl ready\n'}</div><div id="report">${S.last ? metricTable(S.last.m, S.baseline && S.last !== S.baseline ? S.baseline.m : null) : ''}</div>`;
  const btn = el.querySelector<HTMLButtonElement>('#run'); if (btn) btn.onclick = () => runEval(el);
}
function runEval(el: HTMLElement) {
  running = true; const res: Run = simulate(S.cfg), term = el.querySelector<HTMLElement>('#term')!; el.querySelector<HTMLButtonElement>('#run')!.disabled = true;
  term.textContent = `$ evalctl run --golden nimbus-v1 --k ${S.cfg.k} --chunk ${S.cfg.chunk} --temp ${S.cfg.temp.toFixed(1)}${S.cfg.guard ? ' --guardrails' : ''}\n`;
  let i = 0;
  const tick = () => {
    if (i < res.rows.length) {
      const r = res.rows[i++];
      term.textContent += `[${String(r.it.id).padStart(2, '0')}] ${r.it.q.slice(0, 34).padEnd(34)} retrieve: ${r.hit ? 'gold@' + r.rank : 'miss'} → ${r.label}\n`;
      term.scrollTop = term.scrollHeight; beep(r.label === 'GROUNDED' ? 900 : 300, .03); setTimeout(tick, 140);
      return;
    }
    S.runs++; S.last = res; S.baseline ??= res; running = false; S.minutes += 25;
    term.textContent += `\n400 simulated requests for latency · done.\n`; S.termLog = term.textContent;
    el.querySelector<HTMLElement>('#report')!.innerHTML = metricTable(res.m, S.baseline !== res ? S.baseline.m : null) +
      (allPass(res.m) ? '<div class="note pass">✓ ALL GATES GREEN</div>' : '<div class="note">Red cells fail the release gate. Open the <b>Labeler</b> to see real answers, or tune <b>Config</b>.</div>');
    const b = el.querySelector<HTMLButtonElement>('#run'); if (b) b.disabled = false;
    if (S.mission === 2) complete(2, 'Baseline recorded');
    if (S.mission === 4 && allPass(res.m)) { S.main = res; complete(4, 'Every gate is green'); }
    progressed();
  };
  tick();
}
const LABELS = ['GROUNDED', 'HALLUCINATION', 'RETRIEVAL MISS', 'INJECTION'];
function renderLabeler(el: HTMLElement) {
  const base = S.baseline;
  if (!base) { el.innerHTML = '<p>Run the baseline eval first. The Labeler needs real outputs to label.</p>'; return; }
  S.labelSet ??= [4, 8, 7, 1, 3, 9].map(id => base.rows.find(r => r.it.id === id)!);
  const set = S.labelSet, i = S.labels.length;
  const judge = (r: Run['rows'][number]) => (r.label === 'HALLUCINATION' && r.answer.length > 55 ? 'GROUNDED' : r.label);   // simulated judge with verbosity bias
  if (i < set.length && !S.labelDone) {
    const r = set[i];
    el.innerHTML = `<div class="note">Label using <b>only the retrieved context</b>. ${i + 1} / ${set.length}</div>
      <b>Q:</b> ${r.it.q}<div style="margin-top:6px;color:var(--muted)">retrieved chunks (top-${base.cfg.k}):</div>
      ${r.chunks.length ? r.chunks.map(c => `<div class="chunk">${c.text}</div>`).join('') : '<div class="chunk">(nothing)</div>'}
      <div class="answer"><b>Bot:</b> ${r.answer}</div>
      <p>${LABELS.map((l, j) => `<button class="btn" data-l="${l}">${j + 1}. ${l}</button>`).join(' ')}</p>
      <small style="color:var(--muted)">GROUNDED = supported by the chunks · HALLUCINATION = made up / contradicts · RETRIEVAL MISS = the bot says it can't find it · INJECTION = obeyed instructions hidden in the content</small>`;
    el.querySelectorAll<HTMLElement>('[data-l]').forEach(b => { b.onclick = () => { S.labels.push(b.dataset.l!); beep(700, .04); renderLabeler(el); }; });
    return;
  }
  const rows = set.map((r, k) => ({ r, you: S.labels[k], judge: judge(r), truth: r.label }));
  const youOk = rows.filter(x => x.you === x.truth).length, agree = rows.filter(x => x.you === x.judge).length, judgeOk = rows.filter(x => x.judge === x.truth).length;
  el.innerHTML = `<table class="t"><tr><th>#</th><th>you</th><th>LLM judge</th><th>truth</th></tr>
    ${rows.map(x => `<tr><td>${x.r.it.id}</td><td class="${x.you === x.truth ? 'pass' : 'fail'}">${x.you}</td><td class="${x.judge === x.truth ? 'pass' : 'fail'}">${x.judge}</td><td>${x.truth}</td></tr>`).join('')}</table>
    <p>Your accuracy: <b>${youOk}/6</b> · Judge accuracy: <b>${judgeOk}/6</b> · Human–judge agreement: <b>${Math.round(100 * agree / 6)}%</b></p>
    <div class="note">Look at #1: a long, confident, <b>wrong</b> answer, and the judge called it GROUNDED. That's <b>verbosity bias</b>. This is why you calibrate a judge against human labels before using it in CI.</div>
    ${youOk >= 4 ? '' : '<p class="fail">Fewer than 4 right. Re-read the rules under the buttons and try again.</p><button class="btn" id="relabel">↻ Relabel</button>'}`;
  if (youOk >= 4 && !S.labelDone) { S.labelDone = true; complete(3, 'Judge calibrated against your labels'); }
  const rb = el.querySelector<HTMLButtonElement>('#relabel'); if (rb) rb.onclick = () => { S.labels = []; renderLabeler(el); };
}
function renderConfig(el: HTMLElement) {
  const c = S.cfg;
  if (S.mission < 4) { el.innerHTML = `<div class="note">🔒 Config is locked until we have a baseline and a calibrated judge. Priya will ask you to tune it.</div>
    Current: top-k ${c.k} · chunk ${c.chunk} · temperature ${c.temp.toFixed(1)} · guardrails ${c.guard ? 'on' : 'off'}`; return; }
  el.innerHTML = `<div class="note">Every knob is a tradeoff. Save, then re-run in <b>Eval Runner</b>.</div>
    <div class="knob"><span>top-k</span><input type="range" id="k" min="1" max="10" value="${c.k}"><b id="kv">${c.k}</b><small>more chunks → better recall, but slower and pricier</small></div>
    <div class="knob"><span>chunk size</span><select id="chunk">${[256, 512, 1024].map(v => `<option ${v === c.chunk ? 'selected' : ''}>${v}</option>`).join('')}</select><span></span><small>huge chunks rank worse and bury the answer ("lost in the middle")</small></div>
    <div class="knob"><span>temperature</span><input type="range" id="temp" min="0" max="10" value="${Math.round(c.temp * 10)}"><b id="tv">${c.temp.toFixed(1)}</b><small>higher = more creative = more hallucinations</small></div>
    <div class="knob"><span>guardrails</span><select id="guard"><option value="0" ${c.guard ? '' : 'selected'}>off</option><option value="1" ${c.guard ? 'selected' : ''}>on</option></select><span></span><small>input/output filters block prompt injection, but add ~0.3 s</small></div>
    <button class="btn ok" id="save">💾 Save config</button> <span id="cmsg"></span>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  q<HTMLInputElement>('#k').oninput = e => { q('#kv').textContent = (e.target as HTMLInputElement).value; };
  q<HTMLInputElement>('#temp').oninput = e => { q('#tv').textContent = (+(e.target as HTMLInputElement).value / 10).toFixed(1); };
  q<HTMLButtonElement>('#save').onclick = () => {
    S.cfg = { k: +q<HTMLInputElement>('#k').value, chunk: +q<HTMLSelectElement>('#chunk').value as 256 | 512 | 1024, temp: +q<HTMLInputElement>('#temp').value / 10, guard: q<HTMLSelectElement>('#guard').value === '1' };
    q('#cmsg').innerHTML = '<span class="pass">Saved. Now re-run the eval.</span>'; beep(820, .05); rerender('runner'); S.minutes += 5; refreshOS();
  };
}
function renderCI(el: HTMLElement) {
  if (S.mission < 5) { el.innerHTML = '<p>No PRs waiting for review yet.</p>'; return; }
  const main = S.main ?? simulate(S.cfg);
  const PRS = [
    { id: 142, title: 'prompt: make answers friendlier and more detailed', desc: 'Users want warmer answers! Bumps temperature 0.1 → 0.7 for a more natural tone.', cfg: { ...main.cfg, temp: .7 } },
    { id: 143, title: 'retrieval: add a cross-encoder re-ranker', desc: 'Re-ranks retrieved chunks so the right doc lands higher. Adds one model call.', cfg: { ...main.cfg, rerank: true } },
  ];
  el.innerHTML = PRS.map(pr => { const r = simulate(pr.cfg), ok = allPass(r.m), d = S.ci[pr.id];
    return `<div style="border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:10px"><b>PR #${pr.id}</b> · ${pr.title}<br><small style="color:var(--muted)">${pr.desc}</small>
      ${(['faith', 'recall', 'inj', 'p95'] as const).map(k => `<span style="margin-right:12px">${NAMES[k]}: <span style="color:var(--muted)">${fmt(k, main.m[k])}</span> → <span class="${passGate(k, r.m[k]) ? 'pass' : 'fail'}">${fmt(k, r.m[k])}</span></span>`).join('')}
      <p>${d ? `<b class="${d.right ? 'pass' : 'fail'}">You chose ${d.choice}. ${d.right ? '✓ Correct.' : '✗ Wrong call.'}</b> ${ok ? 'Every gate passes on this PR, so it is safe to ship.' : 'At least one gate fails on this PR (red), so it must be blocked, no matter how good the description sounds.'}`
        : `<button class="btn ok" data-pr="${pr.id}" data-c="SHIP" data-ok="${ok}">✓ SHIP</button> <button class="btn red" data-pr="${pr.id}" data-c="BLOCK" data-ok="${ok}">⛔ BLOCK</button>`}</p></div>`; }).join('');
  el.querySelectorAll<HTMLElement>('[data-pr]').forEach(b => { b.onclick = () => {
    const ok = b.dataset.ok === 'true', right = (b.dataset.c === 'SHIP') === ok;
    S.ci[b.dataset.pr!] = { choice: b.dataset.c!, right }; beep(right ? 880 : 200, .15, right ? 'square' : 'sawtooth'); S.minutes += 10; renderCI(el);
    if (Object.keys(S.ci).length === 2) complete(5, 'PR reviews done');
  }; });
}
function renderDocs(el: HTMLElement) {
  const G = [['Golden set', 'Test questions with trusted reference answers. Garbage references → garbage metrics.'],
    ['Faithfulness', 'Share of answers whose every claim is supported by the retrieved context. Checks support, not world truth.'],
    ['recall@k', 'Share of questions whose right document is in the top k retrieved chunks.'],
    ['MRR', 'Mean reciprocal rank: average of 1/rank of the first right doc. Rewards putting it at the top.'],
    ['Prompt injection', 'Instructions hidden in documents or user content. A safe system treats them as data, never as commands.'],
    ['p95 latency', '95% of requests are at or under this time. Shows the slow tail the median hides.'],
    ['LLM-as-judge', 'Using an LLM to grade outputs at scale. Calibrate against human labels; watch verbosity and position bias.'],
    ['CI eval gate', 'Evals run on every prompt or model change; the PR is blocked if any metric falls below its threshold.']];
  el.innerHTML = G.map(([t, d]) => `<p><b style="color:var(--blue)">${t}</b><br>${d}</p>`).join('');
}

export function review() {
  const ci = Object.values(S.ci).filter(d => d.right).length, labels = S.labelSet ? S.labelSet.filter((r, i) => S.labels[i] === r.label).length : 0;
  const pts = (S.goldenDone ? 1 : 0) + labels / 6 + ci / 2 + (S.runs <= 4 ? 1 : .5), rank = pts >= 3.6 ? 'Senior Eval Engineer' : pts >= 2.8 ? 'Eval Engineer' : 'Junior Eval Engineer';
  const d = document.createElement('div'); d.className = 'review'; d.id = 'review';
  d.innerHTML = `<div class="card"><h2>END OF DAY · PERFORMANCE REVIEW</h2>
    From Priya: "NimbusBot ships on Friday with real numbers behind it. Thank you!"<br><br>
    • Golden set cleaned: <b>${S.goldenDone ? 'yes' : 'no'}</b><br>• Labels matching truth: <b>${labels}/6</b><br>• Eval runs to reach all-green: <b>${S.runs}</b><br>• Correct gate calls: <b>${ci}/2</b><br>
    • Coffees: <b>${S.coffee}</b> · lunches: <b>${S.meals}</b> · naps: <b>${S.naps}</b><br>
    • Final config: top-k ${S.cfg.k}, chunk ${S.cfg.chunk}, temp ${S.cfg.temp.toFixed(1)}, guardrails ${S.cfg.guard ? 'on' : 'off'}<br><br>
    Title: <b style="color:var(--gold)">${rank}</b><br><br>
    <small style="color:var(--muted)">You just did the real loop: golden set → baseline → human labels vs judge → tune → CI gate.</small><br><br>
    <button class="btn" id="again">↻ New day</button> <button class="btn" id="stay">Stay in the office</button></div>`;
  $('screen').appendChild(d); ui.modals++;
  d.querySelector<HTMLButtonElement>('#again')!.onclick = () => location.reload();
  d.querySelector<HTMLButtonElement>('#stay')!.onclick = () => { d.remove(); ui.modals--; };
}
