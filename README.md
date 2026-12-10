# EVAL OPS · Office Sim

A multiplayer pixel-art office where you do real LLM evaluation work: clean a golden set, run a baseline, label answers against an LLM judge, tune a RAG pipeline until every release gate is green, and ship or block PRs in CI.

**Stack**
- `client/` — TypeScript + Vite + Phaser 3
- `server/` — Cloudflare Worker + Durable Objects (one per room, WebSocket hibernation). The server enforces the 10-player cap, assigns desks, verifies the owner's signature and rate-limits chat.
- `shared/` — message types and validation used by both sides

**Run locally**
```bash
npm install
npm run dev:server   # Worker + Durable Objects on :8787
npm run dev          # client on :5173 (proxies /ws and /api to :8787)
npm test             # unit tests
node tests/server.e2e.mjs http://127.0.0.1:8787   # multiplayer end-to-end tests
```

**Deploy (Cloudflare, free plan)**
```bash
npx wrangler login
npm run deploy
```

Character art: the 16-character pack in `client/public/chars/` (see its `characters.json`).
