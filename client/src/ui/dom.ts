// Small DOM helpers shared by every UI module.
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (t: unknown) => String(t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) as T; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: settings just don't persist */ } },
};

let actx: AudioContext | null = null;
export function beep(f: number, d = .07, type: OscillatorType = 'square', vol = .035) {
  try {
    actx ??= new AudioContext();
    const o = actx.createOscillator(), v = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.value = f; v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(v).connect(actx.destination); o.start(t); o.stop(t + d + .02);
  } catch { /* no audio */ }
}
export function toast(html: string, ms = 2600) {
  const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = html; $('screen').appendChild(d); setTimeout(() => d.remove(), ms);
}
/** a centred card over the game; returns the card element and a close function */
export function modal(id: string, html: string, onClose?: () => void): { el: HTMLElement; close: () => void } {
  document.getElementById(id)?.remove();
  const d = document.createElement('div'); d.className = 'review'; d.id = id; d.innerHTML = `<div class="card">${html}</div>`;
  $('screen').appendChild(d); ui.modals++;
  let open = true;
  const close = () => { if (!open) return; open = false; d.remove(); ui.modals--; removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', esc);
  d.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => e.stopPropagation()));
  return { el: d, close };
}
/** what is covering the office: while any of these are on, the character doesn't move */
export const ui = { modals: 0, desk: false, typing: false, board: false };
export const uiBusy = () => ui.modals > 0 || ui.desk || ui.typing || ui.board;
