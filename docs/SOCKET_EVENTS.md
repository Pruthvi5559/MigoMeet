# Socket.IO event inventory

C denotes the client, S the server, R all joined sockets including the sender, P the other joined sockets, T a target. The handshake supplies a Clerk token. A peer contains socketId, userId, userName, image, hostId, isHost, audioEnabled, videoEnabled, audioLocked, videoLocked and optional raisedHand. Message records contain id, text, senderId, senderName, timestamp, optional time, reactions and optional senderSocketId. A reaction group contains emoji, count and userIds.

Current clients use acknowledgements for refresh-session, media-ready, load-older and send-message. All other rows use the listed event or state change as confirmation. Invalid or throttled transient actions may be ignored. Moderation accepts an optional boolean acknowledgement indicating whether provider operations succeeded.

| Event | Direction | Payload | Outcome and cleanup |
|---|---|---|---|
| connect | transport → C | none | Authenticate and request admission on every connection |
| connect_error | transport → C | Error | Show failure, return on terminal rejection |
| refresh-session | S → C | acknowledgement function | Return a fresh token or null. Verify same account and later expiry. Cancel timers on disconnect |
| join-room | C → S | roomId, audioEnabled, videoEnabled | Order admission, ignore repeat, check code, status, removal and seats. Failure emits meeting-ended |
| all-users | S → C | peer array | Replace previous roster and raised hands |
| user-joined | S → P | peer | Add by socketId, notify |
| chat-history | S → C | message array, nextBefore | Merge latest 50 by persistent ID. Null cursor ends history |
| load-older | C → S | roomId, before | Active seat required. Ack success or failure within client timeout of 15 seconds |
| older-messages | S → C | message array, nextBefore | Merge earlier page with reactions, retaining newer messages |
| media-ready | C → S | roomId | After LiveKit connects, check active seat and apply RoomService permissions. Client waits 15 seconds for true and stops on failure |
| livekit-token | S → C | url, token | Connect one LiveKit room, discard credentials on teardown |
| toggle-audio | C → S | roomId, audioEnabled | Update allowed mic state or reapply lock |
| toggle-video | C → S | roomId, videoEnabled | Update allowed camera state or reapply lock |
| user-toggled-audio | S → P or R | socketId, audioEnabled, audioLocked | Patch roster until changed or peer leaves |
| user-toggled-video | S → P or R | socketId, videoEnabled, videoLocked | Patch roster until changed or peer leaves |
| raise-hand | C → S | roomId, raised | Ignore unchanged state |
| hand-raised | S → R | socketId, userId, userName, raised | Add or clear by socket, clear on departure |
| send-reaction | C → S | roomId, emoji | Five allowed emoji, 750 ms throttle |
| meeting-reaction | S → R | socketId, userName, emoji, createdAt | Remove after four seconds or unmount |
| send-message | C → S | roomId, message containing text and optional id | Trim 1–4000 characters. Ack true after save or identical retry, false on rejection. Client waits 15 seconds and retains unconfirmed draft |
| receive-message | S → R | message | Append once, count unseen remote messages only |
| toggle-message-reaction | C → S | roomId, messageId, emoji | Toggle stored group membership in active room, 200 ms throttle |
| message-reactions-updated | S → R | messageId, reactions | Replace groups for message |
| moderate-participant | host → S | roomId, targetSocketId, action | mute-audio, disable-video, allow-audio, allow-video or remove-participant. Require room membership |
| moderation-applied | S → T | action | Apply device lock or unlock. Unlock leaves device off. Locks persist per meeting and account, including new tabs |
| participant-removed | S → T | message | Persist removal, disconnect account tabs and return to dashboard |
| end-meeting | host → S | roomId | Update active hosted meeting and open attendance. Wait for meeting-ended |
| meeting-ended | S → R or C | message | Terminal room or admission result, release media and navigate away |
| meeting-action-error | S → C | message | Show transient failure |
| disconnect | transport → S and C | reason | Queue departure, release local tracks, drop roster and expiry timers. Transport recovery authenticates again |
| user-left | S → P | socketId, user | Remove peer and raised hand |

Client hooks unregister their own named callbacks. The room hook also clears reaction timers, disconnects the socket and resets its auth callback. The server disposes empty maps and completed queues. The PostgreSQL relay carries events between server owners. Internal moderation and account-deleted instructions route to affected sockets. Lease expiry triggers user-left and media eviction. Pending writes and durable chat outlive individual sockets. No application leave event or WebRTC offer/answer exchange is used.
