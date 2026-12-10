# EVAL OPS · Test cases

How the multiplayer office is tested, case by case. **Status** says exactly what runs; nothing is marked automated unless a test asserts it.

| Suite | Command | Needs |
|---|---|---|
| **unit** · room state machine, protocol, map, movement, NPCs, eval sim | `npm test` (`npm run test:coverage` for the report) | nothing (time is passed in, so timeouts are exact) |
| **property** · random event sequences, invariants after every step | part of `npm test` (`tests/room.property.test.ts`, 3,000 runs) | nothing |
| **integration** · real server over WebSockets (concurrency, stress, security) | `npm run dev:server:test` then `npm run test:int` | `wrangler dev` with `GRACE_MS=8000`, `HEARTBEAT_MS=4000` |
| **browser** · two or more isolated browser contexts | `npx vite build && npm run dev:server:test`, then `npm run test:e2e` | Chromium (Playwright) |

Files: unit `tests/room.test.ts`, `tests/movement.test.ts`, `tests/layout.test.ts`, `tests/npc.test.ts`, `tests/simulate.test.ts` · property `tests/room.property.test.ts` · integration `tests/integration/server.int.ts` · browser `tests/e2e/browser.mjs`, `tests/e2e/owner.mjs`.

**Room size is 5** (`ROOM_CAP` in `shared/protocol.ts`). Grace period **60 s** in production, heartbeat timeout **45 s** (both configurable with `GRACE_MS` / `HEARTBEAT_MS`).

Severity: **S1** breaks the shared state (two owners, lost desk, crash) · **S2** wrong behaviour for one player · **S3** cosmetic.

## Core invariants (checked after every step of every property-test run)
| Invariant | How |
|---|---|
| admitted + away players ≤ 5 | property + `stress 100 joins` (integration) |
| one desk per player, one player per desk | property + FC03 / 20-join / 100-join (integration) |
| one occupant per seat, one seat per player, only connected players occupy seats | property |
| nobody waits in line while a place is free | property |
| NPC desks and unknown resource ids are never claimed | property + D10/D11 |
| a stale connection changes nothing | N09 / S12 (unit + integration) |
| no orphan reservations after everyone leaves | property (final expire) + `stress 100` + `churn` (integration) |

Mutation check: removing the seat release on disconnect makes the property test fail with a 3-step counterexample (`join → claim P1 → drop`).

## 1 · FCFS desk allocation
| ID | Setup / input | Expected | Sev | Status |
|---|---|---|---|---|
| FC01 | first player joins | desk P1 | S1 | ✅ unit |
| FC02 | 5 join one after another | 5 unique desks | S1 | ✅ unit |
| FC03 | 5 join at once | no duplicate desks | S1 | ✅ unit + integration |
| FC04 | 6th player joins | waits in line (position 1) | S1 | ✅ unit + integration |
| FC05 | two want the last desk | earlier server arrival wins, other queued | S1 | ✅ unit |
| FC06 | same timestamp | server arrival order breaks the tie | S1 | ✅ unit |
| FC07 | duplicate hello | one reservation | S1 | ✅ unit + integration |
| FC08 | queued player disconnects | removed from line, positions updated | S2 | ✅ unit + integration |
| FC09 | desk frees up | first in line gets it | S1 | ✅ unit + integration |
| FC10 | two desks free at once | both reassigned, no conflict | S1 | ✅ unit |
| FC11 | slow client / client timestamps | ignored: ordering is server arrival only | S2 | ✅ unit |
| FC12 | answer to hello lost, retry | same desk returned (same session token) | S1 | ✅ unit |

## 2 · Desk ownership and seats
| ID | Setup / input | Expected | Sev | Status |
|---|---|---|---|---|
| D01 | sit at own desk | allowed | S2 | ✅ unit + browser (W01) |
| D02 | sit at another player's desk | refused | S1 | ✅ unit + integration + browser |
| D03 | owner goes to lunch | desk kept | S1 | ✅ unit |
| D04 | owner naps | desk kept | S1 | ✅ unit |
| D05 | another player uses the owner's workstation | refused (desk = desktop + laptop) | S1 | ✅ unit (same rule as D02) |
| D06 | two players claim the same seat at once | exactly one wins | S1 | ✅ unit + integration + browser |
| D07 | desk → laptop bench | desk ownership kept, old chair freed | S2 | ✅ unit |
| D08 | move a chair while seated | chairs are fixed furniture; moving stands you up first (M10) | S3 | ➖ N/A (no movable chairs) |
| D09 | spam E | one claim, no duplicate session | S2 | ✅ unit (server idempotent) · client sends one request at a time |
| D10 | claim an NPC desk | refused | S2 | ✅ unit + integration |
| D11 | forged resource id / release someone else's seat | rejected | S1 | ✅ unit + integration |
| D12 | leave for good (elevator) | desk released exactly once | S1 | ✅ unit + integration (FC09) |
| — | owner desk (AMISHA) | only the verified owner | S1 | ✅ unit + `owner.mjs` |
| — | claim from across the map | refused (`too far`) | S2 | ✅ unit + integration |

## 3 · Disconnect and reconnect
| ID | Setup / input | Expected | Sev | Status |
|---|---|---|---|---|
| N01 | 5 s disconnect | same desk + position | S1 | ✅ unit + integration |
| N02 | refresh | same player, desk, position | S1 | ✅ unit + browser |
| N03 | laptop sleeps (socket stays open, silent) | heartbeat timeout → away → grace period | S1 | ✅ integration (silent client closed with 4003) |
| N04 | browser crash | desk released after grace | S1 | ✅ unit + integration |
| N05 | reconnect after grace | fresh admission (queued if full) | S1 | ✅ unit + integration |
| N06 | reconnect exactly at expiry | deterministic: `now ≥ deadline` = expired | S2 | ✅ unit |
| N07 | second tab | takes over; first tab pauses; no extra desk | S1 | ✅ unit + integration + browser |
| N08 | same account on mobile | no accounts: identity is a per-browser token, so a phone is a new player | — | ➖ N/A · same browser covered by N07 |
| N09 | late disconnect from old socket | new session untouched | S1 | ✅ unit + integration |
| N10 | disconnect during admission | no orphan (normal grace expiry) | S1 | ✅ unit |
| N11 | flapping network | never duplicate avatars | S1 | ✅ unit + integration + browser |
| N12 | disconnect while seated | seat freed, desk kept | S1 | ✅ unit + integration |

## 4 · Movement and collision
| ID | Setup / input | Expected | Sev | Status |
|---|---|---|---|---|
| M01 | walk into a wall | blocked | S2 | ✅ unit (client) + unit (server rejects) |
| M02 | walk into a desk | blocked | S2 | ✅ unit (client + server) |
| M03 | two players in one doorway | players don't collide, nobody stuck | S3 | ✅ unit |
| M04 | diagonal | same speed | S3 | ✅ unit |
| M05 | opposite keys | cancel out | S3 | ✅ unit |
| M06 | window loses focus | character stops | S2 | ✅ browser |
| M07 | lag | server reconciles (correction message) | S2 | ✅ unit + integration (M08 path) |
| M08 | teleport via dev tools | rejected + corrected, not relayed | S1 | ✅ unit + integration |
| M09 | outside the map | clamped / rejected | S2 | ✅ unit (client + server) |
| M10 | move while sitting | stands up first | S3 | 🟡 code path only (`OfficeScene.update`), not asserted |
| M11 | spawn inside furniture | nearest free floor | S2 | ✅ unit |
| M12 | low FPS / suspended tab | full speed in sub-steps, no wall clipping; frozen tab capped at 0.25 s | S2 | ✅ unit |

## 5 · Rooms
| Room | Case | Status |
|---|---|---|
| Meeting | one player per chair | ✅ (all seats use the same exclusive claim: unit D06 + property) |
| Meeting | meeting ends when host leaves | ➖ N/A: meetings have no host or session |
| Priya / Maya | players can't use NPC workstations | ✅ D10 |
| Priya / Maya | NPC dialogue is private | ✅ by design: talking to an NPC never goes over the network |
| Kitchen | coffee can't be spammed | 🟡 client cooldown (4 s), not asserted |
| Kitchen | chairs exclusive; leaving frees the chair | ✅ unit (claims) + browser (stand up) |
| Game room | two players, one arcade | ✅ arcade/foosball are exclusive resources (unit + property) |
| Game room | disconnect mid-game frees the machine | ✅ N12 |
| Game room | results submitted twice | ➖ N/A: scores are never sent to the server |
| Server room | unauthorized actions / real infrastructure | ➖ N/A: decorative; the eval pipeline is a local simulation |
| Nap room | one player per bed; disconnect frees it | ✅ property (pods) + N12 |
| Nap room | rewards not duplicated | 🟡 one reward per nap (client), not asserted; rewards are local only |
| Lobby | 5 simultaneous spawns | ✅ FC03 (server picks the spawn) |
| Lobby | elevator spam / leaving frees the desk | ✅ D12 (idempotent leave) + FC09 |

## 6 · Characters
| ID | Case | Expected | Status |
|---|---|---|---|
| A01 | all 16 avatars | drawn in the picker; owner avatar locked | ✅ browser |
| A02 | two players, same avatar | allowed | ✅ browser |
| A03 | change avatar | everyone gets the update | ✅ unit |
| A04 | refresh | avatar restored and synced | ✅ browser |
| A05 | invalid avatar id | safe default; `amisha` reserved | ✅ unit |
| A06 | sprite sheet fails to load | placeholder figures, game runs | ✅ browser |
| A07 | outfit change | all clients | ✅ unit + `owner.mjs` (other player sees the suit) |
| A08 | 4 directions | directional frames | 🟡 visual check only (screenshots) |
| A09 | identical names | unique server ids | ✅ unit |
| A10 | HTML / script in name or chat | shown as text, nothing runs | ✅ unit + browser |

## 7 · Synchronization
| ID | Case | Status |
|---|---|---|
| S01 | movement + poses (eating) reach others | ✅ unit + integration + browser |
| S02 | joiner gets a full snapshot | ✅ unit |
| S03 | duplicate event applied once | ✅ unit + integration (sequence numbers) |
| S04 | out-of-order updates ignored | ✅ unit (server) · client drops older `seq` too |
| S05 | missed update recovered | ✅ every (re)admission sends a full snapshot incl. seats (unit S02/N01) |
| S06 | leaving player's avatar removed | 🟡 code path (`syncRemotes`), not asserted |
| S07 | join during a departure | ✅ property tests (arbitrary interleavings) |
| S08 | rooms isolated | ✅ integration (+ several busy rooms at once) |
| S09 | reconnect restores state | ✅ N01/N02 |
| S10 | server restart | ✅ unit (`fromJSON`: dead sockets get a grace period) · not run against a real restart |
| S11 | several server instances | ➖ N/A: one Durable Object per room processes messages one at a time, so allocation is atomic by design |
| S12 | old session releases a reassigned seat | ✅ unit + integration |

## 8 · Workstations
| ID | Case | Status |
|---|---|---|
| W01 | open own desktop | ✅ browser |
| W02 | switch to laptop | ✅ D07 (ownership) · EvalOS progress lives in the player's browser, so it carries over |
| W10 | several workstations at once | ✅ one seat per player (D07, property) |
| W03–W07, W09 | AI task failures, timeouts, rate limits, late responses | ➖ N/A: the game calls no AI API; NimbusBot is a deterministic local simulation (`client/src/sim/simulate.ts`, unit tested) |
| W08 | another player's private task | ➖ N/A: work state never leaves the player's browser |

## 9 · Security
| Case | Status |
|---|---|
| unauthorized connections | open by design (public game); every message is validated; hello needs a valid session token |
| fake player ids | ✅ ids are assigned by the server; clients never send ids (A09, D11) |
| fake desk ownership | ✅ D02, D11 |
| modified coordinates | ✅ M08 |
| cross-room access | ✅ S08 |
| XSS in names / chat | ✅ A10 |
| expired sessions | ✅ N05 |
| replayed requests | ✅ sequence numbers (S03); owner proof is signed per-connection nonce (forged signature: integration) |
| rate limits | ✅ chat flood (integration), move flood (unit), claims (6/s) |
| malformed / oversized / binary payloads | ✅ integration |
| AI keys in the frontend | ➖ N/A: there are none |
| private evaluations / prompt injection / score manipulation | ➖ N/A: no LLM calls; scores and eval work are local single-player state |
| owner key | private key never in the repo; server verifies an ECDSA signature over its own nonce |

## 10 · Load
| Test | Result | Status |
|---|---|---|
| 20 simultaneous joins | exactly 5 admitted, 15 in line, unique desks | ✅ integration |
| 100 concurrent joins | 5 admitted, 95 in line; after all leave: 0 sockets, 0 sessions, 0 claims | ✅ integration |
| join/leave churn | 300 cycles (set `CHURN=1000` for the full run): empty room afterwards | ✅ integration |
| several busy rooms | each 5 admitted + 2 queued, independent | ✅ integration |
| 100 rapid interactions | rate limited | ✅ integration (chat) + unit (moves) |
| 30 min of NPC life | everyone keeps moving, never through walls | ✅ unit (simulated time) |
| memory growth, 500 ms latency, 10 % packet loss, 30 min real play | not measured: `wrangler dev` has no network shaping and Durable Object memory isn't observable from tests. Recovery logic for these is covered by S03/S04/N01 | ⬜ not automated |

These are test workloads on a local `wrangler dev`, not production performance numbers.
