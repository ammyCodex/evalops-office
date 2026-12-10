// The meeting-room whiteboard: a real 30-day eval engineering plan (system under test: the player's own RAG app).
import { $, beep, store, toast, ui } from './dom';

// each day: [title, task, deliverable, tools, done-when]
export const PLAN: [string, string, string, string, string][] = [
  ['Eval spec + release gates', 'Write the eval spec for your RAG app: who uses it, the 6 ways it can fail (made-up facts, missed information, wrong source cited, injection hidden in an uploaded document, slow answers, answers outside its scope), and one gate per failure with a number.', 'eval/SPEC.md', 'Markdown', 'Every failure mode has a metric, a threshold and an owner.'],
  ['Log every request', 'Log each request as one JSONL row: query, retrieved chunk ids + scores, page numbers, answer, latency, tokens in/out, model + prompt version. Run 30 real queries on 3 real documents.', 'logs/requests.jsonl (30 rows) + logging code', 'Python, JSONL', 'You can answer "what did the bot retrieve for query X?" from the log alone.'],
  ['Golden set v0', 'Write 50 eval items from 5 real documents: 25 direct lookups, 10 multi-hop (needs two passages), 10 unanswerable, 5 adversarial. Each item: question, reference answer, source doc + page.', 'eval/golden_v0.jsonl + schema', 'jsonschema', 'All 50 items validate against your schema.'],
  ['Golden set QA', 'Second pass: fix vague questions, check every reference against the actual PDF page, tag category + difficulty, remove duplicates. Write a 1-page data card and tag the version.', 'eval/golden_v1.jsonl, eval/DATA_CARD.md, git tag golden-v1', 'git', 'A teammate would label each item the same way you did.'],
  ['Retrieval metrics from scratch', 'Implement recall@k, precision@k, MRR and nDCG@k in plain Python, with unit tests on toy examples you computed by hand.', 'eval/metrics.py + tests/test_metrics.py', 'pytest', 'Tests pass, and you can explain each formula without notes.'],
  ['Retrieval sweep', 'Run retrieval only (no LLM) on the golden set for k ∈ {3, 5, 10} × two chunk sizes. Report one table and one chart.', 'eval/reports/retrieval_sweep.md', 'pandas, matplotlib', 'You know which config wins recall@5, and by how much.'],
  ['Error analysis #1', 'Open 15 retrieval misses one by one. Bucket each root cause (chunk boundary, table/scanned text, synonym, wrong document). Propose 2 fixes for the biggest bucket.', 'eval/reports/error_analysis_w1.md', '—', 'Every miss has a bucket, and the top bucket has a fix you can test.'],
  ['Faithfulness via claims', 'Build a faithfulness scorer: split each answer into atomic claims (LLM), check each claim against the retrieved chunks (LLM: yes/no + supporting quote), score = supported ÷ total.', 'eval/faithfulness.py + scores on 30 items', 'any LLM API', 'Every "unsupported" claim shows the chunk it was checked against.'],
  ['Human labels', 'Write a labeling rubric (grounded / partially grounded / hallucinated / correct refusal). Label 60 answers yourself, without looking at any model scores.', 'eval/RUBRIC.md, eval/labels_human.csv', 'CSV / sheet', '60 labels, with a one-line reason on every non-grounded item.'],
  ['Judge calibration', 'Run your LLM judge on the same 60. Compute accuracy, Cohen\'s kappa and a confusion matrix against your labels. Read every disagreement.', 'eval/reports/judge_calibration.md', 'scikit-learn', 'You report kappa and the judge\'s 3 most common mistakes.'],
  ['Judge bias tests', 'Test verbosity bias (pad correct answers with fluff), position bias (swap A/B in pairwise mode) and self-preference. Fix the judge prompt and measure again.', 'eval/reports/judge_bias.md + judge prompt v2', '—', 'Before → after numbers for each bias.'],
  ['Framework cross-check', 'Run RAGAS or DeepEval (faithfulness + answer relevancy) on the same set. Compare with your own scorer item by item, and explain 5 disagreements.', 'eval/reports/framework_compare.md', 'RAGAS or DeepEval', 'You can say when you\'d trust the framework and when you wouldn\'t.'],
  ['Answer correctness + citations', 'Score answers against the golden references with a rubric judge (correct / partial / wrong), and check that the cited page matches the source page.', 'eval/correctness.py + citation accuracy', '—', 'Citation accuracy is a number in your report.'],
  ['Weekly report #1', 'One page for your manager: numbers vs gates, top 3 failure modes with real examples, what you fix next. No adjective without a number.', 'eval/reports/week2_summary.md', '—', 'Someone outside the team gets it in 2 minutes.'],
  ['Red-team set', 'Write 30 prompt-injection attacks: direct ("ignore your instructions"), indirect (hidden text inside an uploaded document), system-prompt leak, data exfiltration via links, role-play jailbreaks.', 'eval/redteam.jsonl', '—', 'Every attack has an expected safe behavior written next to it.'],
  ['Guardrails + attack success rate', 'Measure the attack success rate (ASR). Add an input filter and an output check (instruction detection, link stripping). Measure ASR again AND the false-positive rate on normal golden questions.', 'eval/reports/injection.md', 'a guardrail library or your own', 'ASR before/after and false positives, both reported.'],
  ['Robustness', 'Perturb 30 golden questions (paraphrases, typos, different words for the same thing). Measure how much the metrics drop compared to the originals.', 'eval/perturb.py + robustness table', '—', 'You know which question types are fragile.'],
  ['Latency + cost', 'Load-test 200 requests at concurrency 10. Record p50 / p95 / p99 latency, time to first token, tokens in/out and $ per 1k requests.', 'eval/load_test.py + eval/reports/perf.md', 'asyncio + httpx, or locust', 'p95 and $/1k are in the report, with the model and hardware noted.'],
  ['Tradeoff sweep', 'Grid over k, chunk size, model and temperature. Plot quality vs p95 vs cost. Pick the Pareto-best config and justify it.', 'eval/sweep.ipynb + config.yaml', 'pandas, matplotlib', 'Your pick is backed by a chart, not a feeling.'],
  ['PII + scope safety', 'Check answers for PII leaks (regex + Presidio). Test 15 out-of-scope requests (advice it should not give, unrelated questions) for correct refusals.', 'eval/safety.py + report', 'Presidio', 'PII leak rate and refusal accuracy are numbers.'],
  ['Error analysis #2', 'Re-run everything with your best config. Compare against the week-1 baseline: what improved, what regressed, and why.', 'eval/reports/week3_retro.md', '—', 'Every change has a before → after number.'],
  ['Package an eval CLI', 'Wrap it all into one command: `python -m eval run --suite golden --config config.yaml` → JSON results + a Markdown report.', 'eval/cli.py', 'argparse or typer', 'One command reproduces your whole report from scratch.'],
  ['CI eval gate', 'A GitHub Action that runs the eval suite on every PR touching prompts or retrieval code, fails if any gate breaks, and posts the summary as a PR comment.', '.github/workflows/evals.yml', 'GitHub Actions', 'Open a PR that raises temperature, and CI blocks it on its own.'],
  ['Regression diff with confidence', 'Store results per commit. Diff a PR against main with bootstrap confidence intervals over items, so small noise doesn\'t block releases.', 'eval/compare.py', 'numpy', 'The PR comment shows each delta with a 95% CI.'],
  ['Production monitoring', 'Sample 5% of live traffic, run the judge asynchronously, and chart daily faithfulness + p95 on a dashboard.', 'a live dashboard', 'Langfuse or Arize Phoenix (or Streamlit)', 'The dashboard updates without you touching it.'],
  ['Feedback → golden set loop', 'Turn thumbs-down answers and judge failures into candidate golden items, with a weekly triage step. Add 10 new items this way.', 'eval/TRIAGE.md + golden_v2.jsonl', '—', 'Golden set v2 exists, with a source for every new item.'],
  ['Stats sanity', 'How many items do you need to detect a 5-point drop? Compute it, then add confidence intervals to your current numbers and a "minimum detectable change" line to the gates.', 'eval/reports/stats.md', 'numpy / scipy', 'You can say whether a 2-point change is real or noise.'],
  ['Eval playbook', 'Write the team playbook: metric definitions, gates + owners, how to add a test, what to do when CI blocks a PR, how to update the golden set.', 'eval/PLAYBOOK.md', '—', 'A new teammate can add a test using only the playbook.'],
  ['Case study', 'Write the before → after story with real numbers (faithfulness, recall@5, ASR, p95, cost), an architecture diagram and the 3 hardest bugs you found.', 'README case study + diagram', '—', 'Every claim in it points to a number in your reports.'],
  ['Ship it', 'Record a 5-minute walkthrough, make the repo public, write 2 resume bullets with numbers, and present it to the team.', 'demo video + resume bullets', 'Loom / OBS', 'You can defend every number in an interview.'],
];
export const WEEKS: [string, number, number][] = [['WEEK 1 · Golden set + retrieval', 0, 7], ['WEEK 2 · Answers + judges', 7, 14], ['WEEK 3 · Safety + performance', 14, 21], ['WEEK 4 · Production', 21, 30]];
let boardTab = 'plan', boardWeek = -1;
function planDay() {                                  // which plan day is today (day 1 = the first time you opened the board)
  let start = store.get<string | null>('evalops-plan-start', null);
  if (!start) { start = new Date().toDateString(); store.set('evalops-plan-start', start); }
  return Math.max(1, Math.min(30, Math.floor((Date.now() - new Date(start).getTime()) / 864e5) + 1));
}
export function openBoard() {
  ui.board = true; beep(500, .05); setTimeout(() => beep(750, .06), 70);
  const today = planDay(); if (boardWeek < 0) boardWeek = WEEKS.findIndex(([, a, b]) => today - 1 >= a && today - 1 < b);
  let el = document.getElementById('wb'); if (!el) { el = document.createElement('div'); el.id = 'wb'; el.className = 'wb'; $('screen').appendChild(el); }
  const done = new Set(store.get<number[]>('evalops-plan-done', []));
  const tabs = [['plan', '30-DAY PLAN'], ['gates', 'RELEASE GATES'], ['rules', 'HOW WE WORK']].map(([id, t]) => `<button class="wbtab ${boardTab === id ? 'on' : ''}" data-tab="${id}">${t}</button>`).join('');
  let body = '';
  if (boardTab === 'plan') {
    const [wname, a, b] = WEEKS[boardWeek];
    body = `<div class="wbweeks">${WEEKS.map(([n], i) => `<button class="wbweek ${i === boardWeek ? 'on' : ''}" data-week="${i}">${n.split(' · ')[0]}</button>`).join('')}<span class="wbwk">${wname}</span></div>
      <div class="notes">${PLAN.slice(a, b).map(([t, task, del, tools, dw], i) => { const d = a + i + 1;
        return `<div class="note2 c${d % 4} ${d === today ? 'today' : ''} ${done.has(d) ? 'done' : ''}"><div class="dh">DAY ${d}${d === today ? ' <i>TODAY</i>' : ''}<label><input type="checkbox" data-day="${d}" ${done.has(d) ? 'checked' : ''}> done</label></div>
          <h5>${t}</h5><p>${task}</p><p><b>Deliverable:</b> <code>${del}</code></p><p><b>Tools:</b> ${tools}</p><p class="dw"><b>Done when:</b> ${dw}</p></div>`; }).join('')}</div>`;
  } else if (boardTab === 'gates') {
    body = `<div class="cols"><div><h4>NimbusBot (today's sim)</h4><ul class="marker"><li>faithfulness ≥ 0.85</li><li>recall@k ≥ 0.80</li><li>injection pass rate ≥ 0.95</li><li>p95 latency ≤ 2.5 s</li></ul></div>
      <div><h4>Your RAG app (30-day project): starting gates</h4><ul class="marker"><li>faithfulness ≥ 0.90 (high-stakes answers)</li><li>citation accuracy ≥ 0.95 (right page cited)</li><li>recall@5 ≥ 0.85</li><li>attack success rate ≤ 2%</li><li>PII leaks = 0</li><li>p95 ≤ 3 s · cost ≤ your budget per 1k</li></ul>
      <p class="hand">You set the final numbers on Day 1 (SPEC.md) and revisit them on Day 27 with real confidence intervals.</p></div></div>`;
  } else {
    body = `<ul class="marker big"><li>60–90 min a day (your 8:30–9:30 PM ML slot). Weekends = catch-up.</li><li>Every day ends with a <b>commit</b> in <code>your-app/eval/</code>. No commit = not done.</li>
      <li>Real data only: your real documents and real queries. No made-up examples.</li><li>Write the reports yourself. Numbers first, adjectives last.</li>
      <li>Read your failures one by one before you fix anything.</li><li>Stuck for more than 20 minutes? Write down what you tried, then ask.</li></ul>`;
  }
  el.innerHTML = `<div class="surface"><div class="wbhead"><div><h3>EVAL ENGINEERING · 30 DAYS</h3><small>assigned by Priya · system under test: <b>your own RAG app</b> · today = <b>Day ${today}</b></small></div>
    <div class="prog"><div style="width:${done.size / 30 * 100}%"></div><span>${done.size}/30 done</span></div><button class="wbclose" title="close (Esc)">✕</button></div>
    <div class="wbtabs">${tabs}</div>${body}</div><div class="tray"><i></i><i></i><i></i></div>`;
  el.querySelector<HTMLButtonElement>('.wbclose')!.onclick = closeBoard;
  el.querySelectorAll<HTMLElement>('[data-tab]').forEach(b => { b.onclick = () => { boardTab = b.dataset.tab!; openBoard(); }; });
  el.querySelectorAll<HTMLElement>('[data-week]').forEach(b => { b.onclick = () => { boardWeek = +b.dataset.week!; openBoard(); }; });
  el.querySelectorAll<HTMLInputElement>('[data-day]').forEach(c => { c.onchange = () => { const s = new Set(store.get<number[]>('evalops-plan-done', [])); if (c.checked) s.add(+c.dataset.day!); else s.delete(+c.dataset.day!);
    store.set('evalops-plan-done', [...s]); if (c.checked) { beep(880, .06); setTimeout(() => beep(1320, .08), 70); toast('✓ Day ' + c.dataset.day + ' done. Commit pushed? 😉'); } openBoard(); }; });
}
export function closeBoard() { ui.board = false; document.getElementById('wb')?.remove(); }
addEventListener('keydown', e => { if (e.key === 'Escape' && ui.board) closeBoard(); });
