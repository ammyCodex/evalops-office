# EVAL OPS · Office Sim

**▶ Play: https://evalops-office.evalops-office.workers.dev** (share `?room=yourname` with friends, max 10 per room)

A multiplayer pixel-art office where you do real LLM evaluation work: clean a golden set, run a baseline, label answers against an LLM judge, tune a RAG pipeline until every release gate is green, and ship or block PRs in CI.

**The office**: Manager office, glass meeting room (whiteboard with a real 30-day eval plan, live dashboard TV), server room, AI team (named desks + shared laptop bench), HR, focus booths, multiplayer workspace (desks P1–P10), game room (arcade, console, foosball), lounge, kitchen + cafe, nap room, restroom, and the elevator lobby where everyone spawns. Camera follows you; minimap top-right.

**You can**: walk (WASD), sit anywhere (E), work at a desktop or laptop workstation (EvalOS), make coffee and carry the mug, heat lunch and eat it at the cafe tables, nap in a pod, play arcade/foosball/console, jump (Space), chat (Enter), switch floors in the elevator.
**NPCs** (Priya, Maya, Shah, Deepseek, Sam) live their own day: they work, take coffee runs, eat lunch, nap, play, sit in meetings, chat with each other and celebrate.

## Stack
| part | tech |
|---|---|
| `client/` | TypeScript + Vite + Phaser 3 (camera, minimap, depth-sorted sprites), DOM UI for EvalOS |
| `client/src/map/layout.ts` | floor plan as data: rooms, walls, doorways, furniture, seats, A* navigation |
| `server/` | Cloudflare Worker + Durable Objects: one object per room (WebSocket hibernation), a registry for the admin view |
| `shared/` | message types + validation used by both sides |

The server is the authority: it enforces the 10-player cap, assigns desks, validates every message, rate-limits chat, and verifies the owner with an ECDSA P-256 signature over a per-connection nonce (the private key never leaves the owner's device).

## Run locally
```bash
npm install
npx vite build && npm run dev:server   # game + multiplayer on http://127.0.0.1:8787
npm run dev                            # or: hot-reload client on :5173 (proxies /ws to :8787)
npm test                               # unit tests: simulation, protocol, floor plan, NPC life
node tests/server.e2e.mjs http://127.0.0.1:8787   # multiplayer end-to-end
```

## Deploy (Cloudflare free plan)
```bash
npx wrangler login
npm run deploy      # → https://evalops-office.<your-subdomain>.workers.dev
```
Pushes to `main` deploy automatically once the repo has `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets.

Character art: the 16-character pack in `client/public/chars/` (`characters.json`).
