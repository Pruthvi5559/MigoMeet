# MigoMeet engineering audit

## Assessment

Baseline development d90319f was clean and matched the local origin/development reference. Work is local on fix/codebase-stability. No AGENTS.md was found. Review covered the tracked React, JavaScript, CSS, HTML, dependency manifests, lockfile dependency changes, Vite and lint configuration, schema, server, sync script and repository documentation. Generated dependencies, build output, binary assets and private environment values were excluded from the source inventory. No production rows were read or changed.

The main risks were lifecycle consistency and history loss. The original database could cascade a Clerk account deletion through all hosted transcripts. Independent asynchronous room handlers could overwrite rosters or exceed capacity. Media and presence used different identity keys. The application already has functional HTTP, meeting, collaboration and history paths, so incremental corrections fit better than a rewrite.

| Priority | Confirmed groups | Corrected | Partial | Open |
|---|---:|---:|---:|---:|
| P0 data loss | 1 | 1 | 0 | 0 |
| P1 major | 10 | 10 | 0 | 0 |
| P2 moderate | 9 | 9 | 0 | 0 |
| P3 minor | 2 | 2 | 0 | 0 |
| Total | 22 | 22 | 0 | 0 |

Counts group symptoms sharing a correction. A code correction can have limited verification. The [issue register](BUG_FIX_REPORT.md) separates implementation status from evidence.

## Follow-up before redesign

The follow-up addresses M10, M14, M17 and M19. LiveKit authorization now requires a server-approved active seat. Account locks survive reconnects. Session lists and transcripts use bounded cursor pages. The roster and media adapter have separate modules, with media and emoji code deferred. PostgreSQL coordinates admission, attendance, lease expiry and event delivery across replicas. Local test coverage includes two concurrent Socket.IO servers. Live provider and multi-connection Neon checks remain release gates.

## Coverage and implementation order

1. Follow the React entry, Clerk provider, login/register, protected layout, navbar, dashboard, pricing and session routes into Axios and Express. Verify profile fallback, webhook raw body, plan limits, foreign keys, access checks and history shape. Address deletion, quota and history first.
2. Trace the full Socket.IO lifecycle through admission, participant state, chat, moderation and disconnect. Serialize room mutations, preserve durable records and test with concurrent clients.
3. Follow useWebRTC, useChat, MeetingRoom, ControlBar, VideoGrid, VideoTile, ParticipantList and ChatPanel. Correct room identity, track disposal, permission fallback, shared URLs, mobile reachability and chat retries while keeping the current design.
4. Check Sessions, EmptySessions, SessionCard, SessionDetailModal, SessionsChatTab and SessionParticipantsTab against persisted data. Exercise isolated PostgreSQL, API, sockets and the browser. Record unresolved service and hardware risks.

## Findings by subsystem

- React 19 and Vite 8 use JavaScript and Tailwind 4. Routes, effects, refs and component state handle application state. Clerk supplies account UI and pricing. Loader, Footer and EmptySessions are presentational. The unused ClerkWithRouter and assets/asset.js fixtures are outside the runtime import graph. The client README remains template material.
- Node and Express 5 use Clerk, Neon PostgreSQL, Socket.IO 4 and the LiveKit server SDK. LiveKit client manages WebRTC. No custom peer signaling exists. The previous README and dashboard contradicted that architecture. The obsolete server npm dependency pulled an additional server framework into the lockfile.
- Registration, billing, login, logout and restoration depend on Clerk. Profile sync exists in three paths, including an optional bulk script. Webhooks preserve plan on update. HTTP refreshes plan from session claims. Live account flows require staging.
- Sessions provide full chat and participant history. Leave times and duration were previously absent in practice. Room reactions and hand raises are transient. Message reactions persist in the meeting, but session detail omits them. Device selection, quality indicators and automatic meeting expiry remain outside these corrections.
- initDB remains the migration entry point. Existing duplicate participation, stale timestamps and user data were not inspected or repaired. See [architecture](ARCHITECTURE.md), [event contracts](SOCKET_EVENTS.md), [tests](TESTING.md) and [limitations](KNOWN_LIMITATIONS.md).

## Recommendation

Start UI design and low-risk implementation against the tested contracts. Gate a production rollout on live two-browser calls, real Clerk lifecycle validation, database concurrency checks and a retention decision. Keep the regression suite running through redesign.
