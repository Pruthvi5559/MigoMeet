# Verification guide

## Reproduce

Use Node 26.13.1 as tested, npm, and installed Microsoft Edge. The suite uses experimental node:test module mocking and playwright-core. To select an installed Chrome channel set TEST_BROWSER to chrome. Run from the repository root after installing both locked dependency sets.

```powershell
npm --prefix client ci
npm --prefix server ci
npm --prefix server test
npm --prefix client run lint
client/node_modules/.bin/oxlint server --ignore-pattern '**/node_modules/**'
npm --prefix client run build
git diff --check
```

The integration suite requires loopback networking and headless browser execution. It injects synthetic configuration and replaces the Neon driver before loading application modules. Its lazy SQL adapter executes the application's schema and statements against disposable PGlite, including two schema initialization passes. The server uses a real ephemeral HTTP listener, Socket.IO and local LiveKit token signing. Clerk verification, webhook decoding, user lookup and LiveKit RoomService methods are fixtures. The browser starts Vite with fixture aliases, proxies API and Socket.IO to that listener, and uses mock media publications. No configured Neon project, Clerk tenant or LiveKit service is required for tests. Do not use npm start or sync-users as a substitute for the isolated suite.

## Actual run

- 14 passed, 0 failed, 0 skipped in 27.94 seconds. Node emitted its experimental module mocking warning.
- server/test/policy.test.js ran two unit cases for limits, code shape and duration boundaries, plus an offline smoke test creating and closing a real LiveKit core room with the video extension.
- server/test/api.test.js ran ten HTTP, SQL and real socket cases plus the browser case in server/test/browser.js. The browser also exercised React components directly through rendered controls and DOM assertions at 390 × 844. Test doubles are in clerk.js and media.js.
- Both Oxlint invocations returned 0. Client production build passed without a chunk warning. Largest JS asset was 486.86 kB. Server npm ci dry run and git diff --check returned 0. Real SDK module import succeeded with a dummy database address and no listener. The normal environment-backed startup path was not run.
- The initial sandbox denied localhost. With loopback access the first API cases passed. An intermediate socket run caught malformed reaction SQL and a late subscription in the test. Both were corrected. The follow-up browser run caught a missing roster unsubscribe and an End button timing issue. Both were fixed. Vite logged WebSocket resets during browser navigation in the passing run. The page error assertion passed.

## Follow-up regression coverage

- Two Socket.IO servers and separate HTTP listeners share the same isolated database. Tests cover remote join notifications, chat delivery, mic and camera source restrictions across tabs, mute calls, account removal with revocation timestamps, a shared 10-seat limit and host end. The room administration RPCs are observed through SDK method mocks.
- Expired fixtures represent a dead owner. The recovery test removes two stale seats, leaves a live tab untouched and closes attendance for the orphaned account.
- A 30-session fixture checks the summary cursor. A 105-message fixture checks tied timestamp boundaries in the API and live chat. Edge loads a second session page and a previously hidden message through the transcript control.

## Meeting lifecycle matrix

Pass refers to the isolated setup above. Partial denotes the closest simulation and identifies what remains.

| # | Scenario | Expected | Observed |
|---|---|---|---|
| 1 | Create | Return unique code and navigate to room | Pass. HTTP and Edge created rooms |
| 2 | Join by code | Resolve the active code and connect | Pass. Edge left then joined using the generated code |
| 3 | Shared URL | Return to requested meeting after sign-in | Pass with Clerk fixture. Signed-out URL preserved and restored |
| 4 | Invalid meeting | Reject unknown code before media | Pass. HTTP 404, format unit test |
| 5 | Ended meeting | Reject API and socket join | Pass. HTTP 400 and terminal event |
| 6 | Leave | Release camera, microphone and screen | Pass. Edge observed three mock track stops |
| 7 | Rejoin | Reopen existing attendance | Pass. One user record after reconnect |
| 8 | Refresh | Restore meeting and chat | Pass. Edge reload recovered persisted emoji text |
| 9 | Unexpected tab close | Free seat and record final departure | Partial. Transport closure and reload exercised disconnect. No browser process kill |
| 10 | Host leaves | Keep other participants connected and room active | Pass. Peer saw departure and host rejoined |
| 11 | Host ends | Close active attendance and reject later joins | Pass. Guest end denied, host end persisted, later join refused |
| 12 | Simultaneous joins | Preserve every socket | Pass. Concurrent clients filled the room across two servers |
| 13 | Capacity | Free accepts ten including host, premium accepts 100 | Free pass, 11th refused. Premium policy unit tested only |
| 14 | Monthly limit | Accept only the 30th free creation | Pass. Concurrent calls returned 201 and 403 at 29. No independent Neon connections tested |
| 15 | Duplicate joins | No second seat or attendance for same socket | Pass. Helper emitted join twice per connection |
| 16 | Same account tabs | Separate seats, one attendance until last exit | Pass. Closing one tab left the record open |
| 17 | Internet interruption | Recover with new socket and same history | Partial. Forced Engine.IO closure reconnected. Real network and media recovery pending |
| 18 | Server restart | Rebuild roster and retain persistent state | Partial. New Socket.IO instance using same PostgreSQL state recovered chat and refused removed account. Orphan leases were simulated separately. No OS crash |
| 19 | Duration | Whole seconds from creation to end, null while active | Pass. Unit edge cases and ended record |
| 20 | History | Return only authorized meetings with ordered transcript and attendance | Pass. Unauthorized detail denied, list and detail fields checked |

## Staging follow-up

Use disposable accounts, a dedicated Neon branch and a separate LiveKit project. Validate email and social registration, multi-factor redirects, logout across tabs, webhook signatures, profile changes, renewal and paid claims. Run two browsers with real devices and confirm remote speech and video, independent permission denial, unplugging hardware, browser Stop Sharing, host controls and device indicators after leaving. Repeat during packet loss and a server restart. Race creation from independent database connections. Check premium capacity and long histories before load-sensitive releases.
