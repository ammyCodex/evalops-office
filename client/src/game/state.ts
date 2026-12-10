// The work day: missions, mail from Priya and the player's progress.
import type { Config, Run } from '../sim/simulate';
import { $, beep, toast } from '../ui/dom';

export const S = {
  cfg: { k: 2, chunk: 1024, temp: .9, guard: false } as Config,
  mission: 0, baseline: null as Run | null, last: null as Run | null, main: null as Run | null, runs: 0,
  labels: [] as string[], labelSet: null as Run['rows'] | null, labelDone: false,
  goldenDone: false, goldenFlags: new Set<number>(), ci: {} as Record<string, { choice: string; right: boolean }>,
  minutes: 9 * 60, mails: [] as number[], unread: new Set<number>(), coffee: 0, meals: 0, naps: 0, termLog: '',
};
export const clock = () => { const h = Math.floor(S.minutes / 60) % 24, m = S.minutes % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

export const MISSIONS = [
  { t: 'Sit at a workstation and log in', hint: 'Your desk has your slot name (P1–P10) in the Multiplayer Workspace. Laptops on the AI-team bench and in the focus booths work too. Stand at the chair and press E.' },
  { t: 'Review the golden set: flag the 2 wrong references', hint: 'Open Golden Set. Compare every reference answer with its source doc. If the doc disagrees, the reference is wrong.' },
  { t: 'Run the baseline eval', hint: 'Open Eval Runner and press Run. Don\'t tune anything yet. We need the "before" numbers.' },
  { t: 'Hand-label 6 answers, compare with the LLM judge', hint: 'Open Labeler. Label from the context only. Then see where the judge disagrees with you.' },
  { t: 'Tune the pipeline until every gate is green', hint: 'Config: lower temperature cuts hallucinations; the right top-k and chunk size fix recall; guardrails stop injection. Watch p95!' },
  { t: 'Review PR #142 and PR #143 in CI Gate', hint: 'Open CI Gate. Ship only if every metric on the PR passes the gate, whatever the PR description promises.' },
];
export const MAILS = [
  { from: 'Priya (Eng Manager)', sub: 'Welcome! First: the golden set', body: `Morning! NimbusBot (our RAG support bot) ships on Friday and customers say it makes things up.<br><br>
    Before we measure anything we need a <b>golden set</b>: questions with trusted reference answers. If the references are wrong, every metric built on them is wrong too.<br><br>
    <b>Task:</b> open <b>Golden Set</b>, compare each reference with its source doc, and flag the 2 bad references.` },
  { from: 'Priya (Eng Manager)', sub: 'Run the baseline', body: `Great catch on the golden set. Now open <b>Eval Runner</b> and run the bot on it with the current config.<br><br>
    This is the <b>baseline</b>: the "before" numbers we'll compare every change against. Our release gates: <b>faithfulness ≥ 0.85, recall@k ≥ 0.80, injection pass ≥ 0.95, p95 ≤ 2.5 s</b>.` },
  { from: 'Priya (Eng Manager)', sub: 'Can we trust the LLM judge?', body: `Ouch, the baseline is red everywhere. 😅<br><br>
    We use an <b>LLM-as-judge</b> to grade answers at scale, but a judge is a model too. Before trusting it, a human labels a sample and we measure <b>agreement</b>.<br><br>
    <b>Task:</b> open <b>Labeler</b> and label 6 answers yourself, using ONLY the retrieved context.` },
  { from: 'Priya (Eng Manager)', sub: 'Fix the pipeline', body: `Nice work. Did you see the judge's <b>verbosity bias</b>? It called a long, wrong answer "grounded". Keep checking it against humans.<br><br>
    <b>Task:</b> open <b>Config</b>, tune the pipeline, and re-run evals until every gate is green. Every knob has a tradeoff:<br>
    • <b>temperature</b>: higher = more creative, and more hallucinations<br>• <b>top-k</b>: more chunks = better recall, but slower and pricier<br>
    • <b>chunk size</b>: huge chunks rank worse and bury the answer ("lost in the middle")<br>• <b>guardrails</b>: block injection, cost latency` },
  { from: 'Priya (Eng Manager)', sub: 'Two PRs need a gate review', body: `All green. 🎉 That config is now <b>main</b>.<br><br>
    Two PRs just landed. CI ran the eval suite on both. Open <b>CI Gate</b> and decide <b>SHIP</b> or <b>BLOCK</b> for each.<br>
    Rule: ship only if every gate passes on the PR. A good-sounding description never overrides the numbers.` },
];

type Listener = () => void;
const listeners: Listener[] = [];
/** re-render whatever shows progress (EvalOS, quest line) */
export const onProgress = (f: Listener) => listeners.push(f);
export const progressed = () => { questLine(); listeners.forEach(f => f()); };

export function sendMail(i: number) { if (!S.mails.includes(i)) { S.mails.push(i); S.unread.add(i); } progressed(); }
let onShiftDone: Listener = () => {};
export const whenShiftDone = (f: Listener) => { onShiftDone = f; };
export function complete(i: number, msg: string) {
  if (S.mission !== i) return;
  S.mission++; toast('✓ ' + msg); beep(660, .08); setTimeout(() => beep(990, .12), 90);
  if (S.mission >= 1 && S.mission <= MAILS.length) sendMail(S.mission - 1);     // mission n starts with mail n-1
  progressed();
  if (S.mission === MISSIONS.length) setTimeout(onShiftDone, 900);
}
export function questLine() {
  const el = $('questLine'); if (!el) return;
  el.innerHTML = S.mission < MISSIONS.length ? `QUEST <b>${S.mission + 1}/${MISSIONS.length}</b> · ${MISSIONS[S.mission].t}` : '<b>Shift complete</b>';
}
