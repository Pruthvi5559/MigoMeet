# MigoMeet architecture

## Client

React 19, Vite 8, Tailwind 4 and React Router 7 run in the browser. main.jsx mounts ClerkProvider and BrowserRouter. ProtectedRoute waits for Clerk, carries the requested path through login, and remounts route state on user or path changes. Login permits meeting codes, settings, pricing and sessions as local returns. ProtectedLayout provides navigation for Dashboard, Sessions and Clerk PricingTable. App splits pages by route. The public landing page lives at / and protected settings at /settings. Nested Clerk routes remain under /login/* and /register/*. The landing page photo is an illustrative asset. Product views use authenticated data. roomRoster.js owns subscriptions for peer membership and state. meetingMedia.js loads LiveKit core with its video extension and WebRTC adapter after admission. ChatPanel loads the emoji picker when opened.

Dashboard loads stats and the four most recent authorized summaries. Join normalizes a code or extracts a code from a same-origin invitation and builds a local route. MeetingRoom validates metadata, capacity and prior removal before mounting Devices. A preview is local only. On Join, Devices stops capture and Call mounts the existing socket and chat hooks. Saved input selections are applied through LiveKit switchActiveDevice after media-ready and before enabling allowed sources. Failed input selection leaves that source disabled. Settings mounts only the requested capture kind. Local storage holds theme, motion and user-scoped device IDs and preferences. useChat owns the transcript, drafts live in ChatPanel, and useWebRTC coordinates the socket roster with LiveKit. Socket IDs distinguish simultaneous tabs. LiveKit identities combine Clerk user ID, a colon, and socket ID. VideoGrid creates separate camera and screen tiles. VideoTile attaches and detaches SDK tracks. Socket transport loss releases media before the next authenticated connection obtains a different identity. LiveKit can reconnect within the same socket lifetime. A terminal event unmounts Call and shows the result on the meeting route. A rejoin attempt returns through validation. The video grid renders bounded pages and keeps audio elements keyed by socket outside the visible tiles. Pinning takes priority over automatic presentation focus.

## HTTP and identity

Express 5 shares an HTTP server with Socket.IO 4. CORS uses ORIGINS. The raw POST /api/clerk route runs verifyWebhook before JSON middleware. Other routes use clerkMiddleware. GET / reports liveness. Protected routes use getAuth and synchronize the premium claim. Missing local profiles are fetched on first use. The optional scripts/syncClerkUsers.js imports Clerk users in pages and writes to the configured database. It is not part of tests.

| Under /api/meetings | Result |
|---|---|
| POST / | 201 with meeting after per-host row lock and monthly count check. Free allows 30 per database calendar month. Premium has no monthly cap. |
| GET /stats | Plan, monthlyCount, monthlyLimit, maxParticipants |
| GET /sessions | 20 summary rows with participantCount and messageCount. Use before=nextBefore to request older rows |
| GET /sessions/:id | One authorized meeting or 404. Participants and 50 messages, oldest first within the page. Use before=nextBefore for older messages |
| GET /:meetingId | Active meeting metadata, 400 for malformed or ended, 404 for unknown |

REST uses Axios with explicit Clerk tokens. Socket handshake and renewal use verifyToken. The server signs two-minute LiveKit join grants with publish and subscribe disabled. After connecting, media-ready requests RoomService permissions for the current seat. The client waits for the permission update before capture. Host locks apply across the account's tabs and persist on participation rows. RoomService restricts source types and mutes newly forbidden tracks. Removal requests identity eviction with a revocation timestamp. Host end requests room deletion. See [LiveKit participant management](https://docs.livekit.io/home/server/managing-participants/). LiveKit handles WebRTC transport and signaling. Socket.IO handles application events, detailed in [the event inventory](SOCKET_EVENTS.md).

### Read API extensions

- GET /api/meetings/:meetingId adds blocked, a nullable user-facing reason for a full room or prior removal. This check reserves no seat. Socket admission remains authoritative.
- GET /api/meetings/sessions accepts q (title, public code or host), role (hosted or attended as a non-host), status (active or ended), sort (newest or oldest), and ISO timestamps from inclusive and to exclusive. The client converts local calendar days to instants. Match and authorization precede cursor boundaries. The response adds total and canRejoin on summaries. The optional recent=1 dashboard request returns four summaries without total or a next page. The normal list uses 20. Preserve filters when advancing before.
- GET /api/meetings/sessions/:id accepts q for transcript text or sender before the 50-message limit. messageCount remains the whole meeting count. Live chat cursors retain their existing behavior.
- Search text is bounded to 255 characters. Values are SQL parameters. No schema, socket protocol, billing policy or permission changes.

## Storage and lifecycle

Neon's HTTP query client runs PostgreSQL statements. initDB in server/config/db.js creates missing objects before listen. It adds nullable deleted_at, removed_at and client_id to existing tables and adds audio_locked and video_locked defaults, seat and signal tables, and indexes. Review index build time and lock impact on a staging copy before rollout. Email was already made nullable by the baseline initializer.

| Table | Identity and relationships |
|---|---|
| users | Clerk ID primary key, nullable unique email, name, image, plan and deletion marker |
| meetings | Serial ID, unique public code, required host FK to users, status, creation and end |
| meeting_participants | Serial ID, meeting FK, nullable user FK, name snapshot, first admission, last leave and removal marker |
| meeting_messages | Serial ID, meeting FK, nullable sender FK, sender snapshot, text and timestamp. Unique meeting/sender/client ID for retried drafts |
| meeting_message_reactions | Serial ID, required message and user FKs, unique message/user/emoji |
| meeting_seats | Socket ID primary key, server owner, meeting code and user FKs, peer snapshot and lease deadline |
| meeting_signals | Server inbox with serial ID, owner, meeting code, event, payload and creation time |

Physical host deletion still cascades through meetings, participants, messages and reactions. Clerk deletion therefore clears profile fields, marks the row deleted, ends hosted rooms and retains historical snapshots. A late upsert cannot reopen a deleted profile. This is a retention choice requiring product review.

## Coordination across servers

roomPresence.js takes the meeting row lock in a Neon transaction before checking capacity, reserving a seat and recording attendance. The next statement uses a fresh READ COMMITTED snapshot. Departure and moderation use the same lock. No uniqueness migration is imposed on legacy attendance rows. Each process orders local asynchronous mutations by meeting code.

roomCluster.js renews seats every 15 seconds with 45-second leases. Expired seats stop consuming capacity and the sweeper reclaims up to 200 per pass. It updates left_at only when no live tab remains, notifies remaining participants and requests media eviction. The server sends room events locally and queues a short-lived copy per remote owner. Active servers poll every 300 ms, claiming up to 500 signals in ID order. Two-minute retention bounds abandoned inboxes. Polling transports still need load-balancer affinity.

Both summary and message cursors use row IDs to retrieve the original timestamps inside PostgreSQL. This avoids precision loss. Session summaries sort by creation and ID descending. Transcript pages use timestamp and ID in reverse order for retrieval and are returned chronologically. Null nextBefore ends pagination.

Each connected socket consumes one seat including hosts. One participant row represents an account across tabs and rejoins. The final tab leaving records left_at. Rejoining clears it and preserves joined_at. Ending closes outstanding attendance in the same SQL statement. Duration is creation to end in whole seconds. Active duration is null. Host departure alone leaves the meeting open. SIGINT/SIGTERM closes connections and drains pending work. No automatic empty-room expiry is configured.
