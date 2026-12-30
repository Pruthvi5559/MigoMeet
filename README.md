# MigoMeet

A browser-based meeting app for video calls, real-time chat, and meeting history.

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white)](https://socket.io/)
[![License](https://img.shields.io/github/license/Pruthvi5559/MigoMeet)](./LICENSE)

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Installation and Setup](#installation-and-setup)
- [Environment Variables](#environment-variables)
- [Usage](#usage)
- [API](#api)
- [Database Design](#database-design)
- [Contributing](#contributing)
- [License](#license)

## Overview

MigoMeet is a web application for creating and joining online meetings. It combines browser-based audio and video with real-time chat and a history of meeting participants and messages.

The project is intended for people who want a straightforward way to start or join a meeting, and for developers exploring an application built with React, Express, WebRTC, and Socket.IO.

## Features

### Meetings

- Create meetings with a generated meeting code.
- Join an active meeting using its code or a same-origin invitation link.
- Check meeting status before entering a room.
- Toggle local audio and video during a meeting.
- End a meeting for all participants from the host interface.

### Communication and history

- Publish camera, microphone and screen tracks through LiveKit.
- Exchange room presence, moderation and chat through Socket.IO.
- Send real-time chat messages; meeting messages are stored in the database.
- Review meeting sessions, participants, and chat history.

### Questions and decisions

- The host can ask one person for an answer, an update or a task. Each request records whether it reached the device, whether it was on screen and how the person replied.
- The reply time starts once the question is on screen and pauses if the connection drops. Both people see the same countdown, and "Need more time" really adds time.
- A missed reply counts only when delivery was confirmed. Anything else is shown as "Delivery uncertain". Listening quietly is never recorded.
- People can type, speak, ask for a repeat, report a tech problem or say they are stepping away. A chat message or speech counts as the answer only after the person confirms it.
- After one missed question a private reminder is shown, then a recap with more time. After three the host may offer an optional passkey check, and is then asked to look at the full history. The host can check in privately, give more time, dismiss the concern or remove someone. Nobody is scored, ranked or removed automatically.
- The host and the person asked see the same record, in the meeting and in Sessions. The person asked can correct it.

### Plan, roles and catch-ups

- The host can keep the current topic, decisions with their history, and tasks. Someone who mentions a replaced decision gets a private note.
- A catch-up is drafted from decisions and tasks. Nobody sees it until the host has checked and shared it.
- A quick check asks everyone one voluntary question. The host sees how many replied, not who.
- The host can give people a role and an area of work. Questions can then be suggested to the host, or sent automatically when the link is on record. This is off by default. Nobody is asked while on a break, presenting, observing or cut off, or more often than the host allows.
- People can show that AI assists them, takes notes for them or represents them. A representative's reply is never counted as the person's own.

### Optional help that needs permission

- **Speech pick-up** runs only while everyone agrees, and picks up only the people who share their microphone for it. Each browser's own speech service makes the text. The server keeps it in memory for up to two minutes and never stores it.
- **Camera check-ins** look for a person in the picture, on that person's own device, with [MediaPipe](https://ai.google.dev/edge/mediapipe). Pictures never leave the device. After about 90 seconds away the person gets a private "still here?". The host is not told and nothing is counted.
- **AI suggestions** use the separate [AI service](ai-service/README.md). It only suggests, and the host confirms. Without it, built-in rules find questions, decisions and tasks.

What it cannot show: that someone heard or understood a question, that they listened throughout, who unlocked a device, or that a reply was written without AI help.

### Accounts and plans

- Sign in and sign up through Clerk.
- Protect application pages and REST meeting endpoints with Clerk authentication.
- View plan information and meeting statistics.
- Enforce plan-based limits on the server: the free plan allows up to 30 meetings per month and 10 participants; the premium plan allows up to 100 participants and has no monthly meeting limit in the implemented checks.

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | React, Vite, Tailwind CSS, React Router |
| Backend | Node.js, Express |
| Real-time communication | Socket.IO |
| Audio/video | LiveKit and WebRTC |
| Database | PostgreSQL through Neon’s serverless driver |
| Authentication | Clerk |
| Optional AI suggestions | Python, FastAPI, Claude API |
| Optional camera check-ins | MediaPipe Tasks, in the browser |
| Development tools | npm, Oxlint, Nodemon |

## Architecture

The React client uses Clerk for sign-in and sends HTTP requests to the Express API. The API initializes the PostgreSQL schema and reads and writes meeting, participant, and message records. Socket.IO relays room events and delivers room-scoped tokens. LiveKit manages WebRTC signaling and media. See [architecture](docs/ARCHITECTURE.md) and [verification](docs/TESTING.md).

```mermaid
flowchart LR
    Browser["Browser: React application"]
    Clerk["Clerk: authentication"]
    API["Express API"]
    Socket["Socket.IO server"]
    DB["Neon PostgreSQL"]
    Peer["LiveKit"]
    STUN["Public STUN servers"]

    Browser <-->|"Sign-in and session"| Clerk
    Browser -->|"HTTP requests"| API
    API <-->|"Meeting, user, participant, and message data"| DB
    API -->|"Clerk middleware and webhook verification"| Clerk
    Browser <-->|"Room events and media tokens"| Socket
    Socket <-->|"Meeting and chat persistence"| DB
    Browser <-->|"WebRTC media"| Peer
    Browser -.->|"ICE discovery"| STUN
```

## Project Structure

```text
MigoMeet/
├── ai-service/                 # Optional AI suggestions (Python)
├── client/
│   ├── public/                 # App icons, logo, and background images
│   ├── src/
│   │   ├── components/         # Shared UI, meeting, and session components
│   │   ├── config/             # API and Socket.IO client configuration
│   │   ├── hooks/              # WebRTC, chat and participation hooks
│   │   ├── workers/            # On-device camera check-in
│   │   ├── pages/              # Landing, dashboard, auth, room, settings, pricing, sessions
│   │   ├── assets/             # UI asset references and sample data
│   │   ├── App.jsx             # Application routes
│   │   ├── index.css           # Global styles
│   │   └── main.jsx            # React and Clerk entry point
│   ├── package.json
│   └── vite.config.js
└── server/
    ├── config/db.js            # Neon connection and schema initialization
    ├── controllers/            # Meeting and Clerk webhook handlers
    ├── middleware/auth.js      # Clerk-backed REST route protection
    ├── routes/                 # Meeting REST routes
    ├── scripts/                # Clerk user synchronization script
    ├── services/               # User synchronization, rooms and participation
    │   ├── evidence/           # What a delivery or a missed reply can show
    │   ├── automation/         # When to ask, remind or ask the host to review
    │   ├── intelligence/       # Questions, decisions and tasks in text
    │   └── privacy/            # Meeting settings, consent and deletion
    ├── server.js               # Express and Socket.IO server setup
    └── socket.js               # Meeting events and media tokens
```

## Installation and Setup

### Prerequisites

- Node.js 26.x and npm. Both packages declare the same Node major version.
- A Clerk application configured for sign-in.
- A Neon PostgreSQL database.
- A Clerk webhook configured to send user events to the backend.

Run `npm ci` separately in `client` and `server` for reproducible installs.

### Clone the repository

```bash
git clone https://github.com/Pruthvi5559/MigoMeet.git
cd MigoMeet
```

### Install dependencies

Install the client and server dependencies separately:

```bash
cd client
npm install
cd ../server
npm install
```

### Configure environment variables

Create `server/.env` and `client/.env` using the variables listed in [Environment Variables](#environment-variables). Keep these files private and do not commit credentials.

For local development, set the client API URL to `http://localhost:3000` and allow the Vite origin, `http://localhost:5173`, in the server’s `ORIGINS` setting.

### Set up the database

Set `DATABASE_URL` to your Neon PostgreSQL connection string. On startup, the application creates the `users`, `meetings`, `meeting_participants`, `meeting_messages`, `meeting_message_reactions`, `meeting_seats`, `meeting_signals`, `meeting_decisions`, `participation_requests`, `participation_events`, `participation_passkeys`, `participation_opportunities`, `meeting_requests`, `meeting_policies`, `meeting_roles`, `meeting_consents`, `meeting_topics`, `meeting_action_items`, `participation_evidence`, `participation_states`, `participation_interventions`, `verification_attempts`, and `meeting_summaries` tables if they do not already exist.

Deploy the client and API together. All API replicas must share the database and LiveKit project. The API requires network access to the LiveKit RoomService endpoint and permissions to administer participants and delete rooms. Route polling requests for each Socket.IO connection to the same replica or use WebSocket transport. See [deployment checks](docs/KNOWN_LIMITATIONS.md).

### Private deployment without AI

Use the same revision of `development` for both services. Keep AI_SERVICE_URL and AI_SERVICE_TOKEN unset and skip the Python service.

1. Confirm the Neon **development** branch in the console before supplying its connection string. Startup applies schema changes and background jobs expire records.
2. On Render use one Node web service rooted at `server`. Build with `npm ci`, start with `npm start`, and let Render set PORT. Set the database, Clerk and LiveKit variables listed below. Use `/healthz` for an unauthenticated HTTP probe. It confirms the process is serving after startup, without checking ongoing database or provider connectivity.
3. On Vercel use the Vite preset rooted at `client`, install with `npm ci`, build with `npm run build` and serve `dist`. Set VITE_BASE_URL to the HTTPS Render origin without a trailing slash or /api. Set VITE_CLERK_PUBLISHABLE_KEY for the same Clerk instance as the server. Rebuild after changing either value.
4. Set ORIGINS on Render to the exact stable HTTPS frontend origin without a trailing slash. Register the backend's `/api/clerk` webhook for user.created, user.updated and user.deleted. Save that endpoint's signing secret on Render and restart the server.
5. Verify login, a direct meeting link after refresh, two-device audio and video, screen sharing, reconnection, host controls and saved history before inviting testers.

### Start the application

In one terminal, start the backend:

```bash
cd server
npm run server
```

In a second terminal, start the frontend:

```bash
cd client
npm run dev
```

Vite prints the client URL when it starts. The backend defaults to `http://localhost:3000`.

## Environment Variables

| Variable | Used by | Required | Description |
|---|---|---:|---|
| `DATABASE_URL` | Server | Yes | Neon/PostgreSQL connection string. |
| `PORT` | Server | No | HTTP server port; defaults to `3000`. |
| `ORIGINS` | Server | Yes for separate client hosting | Comma-separated browser origins permitted by CORS and Socket.IO. |
| `CLERK_PUBLISHABLE_KEY` | Server | Yes for Clerk server integration | Clerk publishable key used by the server-side Clerk SDK. |
| `CLERK_SECRET_KEY` | Server | Yes for Clerk server integration | Clerk server secret key. Keep it private. |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Server | Yes | LiveKit room endpoint and token signing credentials. |
| `CLERK_WEBHOOK_SIGNING_SECRET` | Server | Yes for webhook verification | Secret used to verify Clerk webhook requests. |
| `PARTICIPATION_RETENTION_DAYS` | Server | No | Days before questions and replies are deleted; defaults to `30`. |
| `AI_SERVICE_URL`, `AI_SERVICE_TOKEN` | Server | No | Address and shared secret of the optional AI service. AI suggestions stay off without them. |
| `VITE_PRESENCE_MODEL_URL` | Client | No | Where browsers load the camera check-in model. Defaults to Google's MediaPipe storage. Set it to host the file yourself. |
| `VITE_CLERK_PUBLISHABLE_KEY` | Client | Yes | Clerk publishable key; the client throws an error when it is missing. |
| `VITE_BASE_URL` | Client | Yes | Base URL used by the API and Socket.IO clients. Socket.IO defaults to `http://localhost:3000` if it is omitted. |

`server/.env.example` lists the server settings. Obtain Clerk credentials and webhook signing secrets from your Clerk configuration. Do not place secret keys in client-side `VITE_` variables.

## Usage

1. Open the landing page and sign in, register or enter an invitation. A shared meeting link returns to the meeting after authentication.
2. Choose New meeting to create a room now or copy a link for later. Both choices consume a creation. You can also paste a code or a link on the dashboard.
3. Check your camera and microphone privately. Only Join meeting requests attendance. Use HTTPS or localhost for media and passkeys.
4. Open More for device controls and layouts. On mobile it also contains sharing, hands and reactions. Leaving keeps the room open. Only the host can end it for everyone. On a computer, the control bar slides away while someone shares a screen. Move the mouse to the bottom edge to bring it back, or turn this off under Layout.
5. As the host, open Questions to ask someone, keep the plan, set roles or change settings. Everyone else finds their own record, the plan and their privacy choices there. On mobile it is under More.
6. Use Sessions to filter meetings and review attendance or search chats. Use Settings to change devices, meeting defaults, appearance, notifications and billing.

See [redesign report](docs/UI_UX_REDESIGN_REPORT.md), [design system](docs/DESIGN_SYSTEM.md), [accessibility](docs/ACCESSIBILITY.md) and [isolated verification](docs/TESTING.md).

## API

All `/api/meetings` endpoints below are protected by Clerk authentication and expect a valid Clerk session token in the `Authorization` header. The Clerk webhook endpoint is verified separately.

| Method | Path | Purpose | Request | Authentication |
|---|---|---|---|---|
| `GET` | `/` | Check that the API is running. | None | None |
| `POST` | `/api/meetings` | Create a meeting. Accepts an optional JSON `title`. | `{ "title": "Project sync" }` | Clerk |
| `GET` | `/api/meetings/stats` | Get the current user’s plan and meeting statistics. | None | Clerk |
| `GET` | `/api/meetings/sessions` | List up to 20 session summaries with participant and message counts. Pass the returned nextBefore as the before query for older results. | None | Clerk |
| `GET` | `/api/meetings/sessions/:id` | Get participants and the latest 50 messages. Use before=nextBefore for older messages. `:id` is the meeting code. | None | Clerk |
| `GET` | `/api/meetings/sessions/:id/participation` | Get questions, replies and decisions. The host gets every question; others get their own. | None | Clerk |
| `POST` | `/api/meetings/sessions/:id/participation` | Correct your own entry. | `{ "id": "12", "text": "I answered in chat" }` | Clerk |
| `GET`, `PATCH` | `/api/meetings/:id/policy` | Read the meeting's settings, or change them as the host. | `{ "asking": "suggest", "version": 3 }` | Clerk |
| `POST` | `/api/meetings/:id/consent` | Give or withdraw your permissions. | `{ "listening": true }` | Clerk |
| `GET`, `PUT` | `/api/meetings/:id/roles` | Read roles, or set them as the host. People see only their own. | `{ "roles": [{ "userId": "...", "role": "owner", "responsibility": "Database" }] }` | Clerk |
| `GET` | `/api/meetings/:id/context` | Get topics, decisions and tasks. | None | Clerk |
| `GET`, `POST` | `/api/meetings/:id/summary` | Read catch-ups, or draft and share one as the host. | `{ "draft": true }` | Clerk |
| `GET` | `/api/meetings/:id/insights` | Get each status with its reason, the help offered and the questions behind it. The host gets everyone; others get their own. | None | Clerk |
| `POST` | `/api/meetings/:id/review` | Check in privately, give more time or dismiss a concern. Host only. | `{ "userId": "...", "action": "contact" }` | Clerk |
| `GET` | `/api/meetings/:meetingId` | Look up a meeting by code and check whether it is active. | `:meetingId` is the meeting code. | Clerk |
| `POST` | `/api/clerk` | Receive Clerk user webhooks for `user.created`, `user.updated`, and `user.deleted`. | Clerk webhook JSON payload | Clerk webhook signature |

### Example: create a meeting

```http
POST /api/meetings
Content-Type: application/json
Authorization: Bearer <clerk-session-token>
```

```json
{
  "title": "Project sync"
}
```

The response includes a `meeting` object with its database ID, generated meeting code, title, host, status, and creation time.

### Example: meeting statistics response

```json
{
  "plan": "free",
  "monthlyCount": 4,
  "monthlyLimit": 30,
  "maxParticipants": 10
}
```

The values above are illustrative. Premium users receive `monthlyLimit: null` and `maxParticipants: 100`.

## Database Design

The server connects to PostgreSQL using `@neondatabase/serverless`. It initializes the schema at startup.

```mermaid
erDiagram
    USERS {
        varchar id PK
        varchar name
        varchar email
        varchar image
        varchar plan
        timestamptz created_at
        timestamptz updated_at
    }

    MEETINGS {
        int id PK
        varchar meeting_id UK
        varchar title
        varchar host_id FK
        varchar status
        timestamptz ended_at
        timestamptz created_at
        timestamptz updated_at
    }

    MEETING_PARTICIPANTS {
        int id PK
        int meeting_id FK
        varchar user_id FK
        varchar name
        timestamptz joined_at
        timestamptz left_at
    }

    MEETING_MESSAGES {
        int id PK
        int meeting_id FK
        varchar sender_id FK
        varchar sender_name
        text text
        timestamptz timestamp
    }

    USERS ||--o{ MEETINGS : hosts
    MEETINGS ||--o{ MEETING_PARTICIPANTS : includes
    USERS o|--o{ MEETING_PARTICIPANTS : joins
    MEETINGS ||--o{ MEETING_MESSAGES : stores
    USERS o|--o{ MEETING_MESSAGES : sends
```

## Contributing

Contributions are welcome.

1. Fork the repository.
2. Create a focused branch:

   ```bash
   git switch -c feat/your-change
   ```

3. Make and verify your changes.
4. Commit your changes and push the branch to your fork.
5. Open a pull request describing the change.

## License

This project is licensed under the Apache License 2.0. See the [LICENSE file](https://github.com/Pruthvi5559/MigoMeet/blob/main/LICENSE) for the full text.
