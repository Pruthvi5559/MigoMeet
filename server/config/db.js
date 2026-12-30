import { neon } from '@neondatabase/serverless';

if(!process.env.DATABASE_URL){
    throw new Error("DATABASE_URL is not defined in environment variables")
}

export const sql = neon(process.env.DATABASE_URL);

export async function initDB(){
    await sql`
        CREATE TABLE IF NOT EXISTS users (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            email VARCHAR(255) UNIQUE,
            image VARCHAR(500),
            plan VARCHAR(20) DEFAULT 'free',
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );
    `;

    await sql`ALTER TABLE users ALTER COLUMN email DROP NOT NULL`;

    await sql`
        CREATE TABLE IF NOT EXISTS meetings (
            id SERIAL PRIMARY KEY,
            meeting_id VARCHAR(50) NOT NULL UNIQUE,
            title VARCHAR(255) DEFAULT 'Instant Meeting',
            host_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
            status VARCHAR(20) DEFAULT 'active',
            ended_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );
    `;

    await sql`
        CREATE TABLE IF NOT EXISTS meeting_participants (
            id SERIAL PRIMARY KEY,
            meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE ON UPDATE CASCADE,
            user_id VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
            name VARCHAR(255) NOT NULL,
            joined_at TIMESTAMPTZ DEFAULT NOW(),
            left_at TIMESTAMPTZ
        );
    `;

    await sql`
        CREATE TABLE IF NOT EXISTS meeting_messages (
            id SERIAL PRIMARY KEY,
            meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE ON UPDATE CASCADE,
            sender_id VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
            sender_name VARCHAR(255) NOT NULL,
            text TEXT NOT NULL,
            timestamp TIMESTAMPTZ DEFAULT NOW()
        );
    `;

    await sql`
        CREATE TABLE IF NOT EXISTS meeting_message_reactions (
            id SERIAL PRIMARY KEY,
            message_id INT NOT NULL REFERENCES meeting_messages(id) ON DELETE CASCADE,
            user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
            emoji VARCHAR(16) NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE (message_id, user_id, emoji)
        );
    `;

    await sql`ALTER TABLE meeting_messages ADD COLUMN IF NOT EXISTS client_id VARCHAR(64)`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS messages_client_id ON meeting_messages(meeting_id, sender_id, client_id)`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`;
    await sql`ALTER TABLE meeting_participants ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ`;
    await sql`CREATE INDEX IF NOT EXISTS meetings_host_created ON meetings(host_id, created_at)`;
    await sql`CREATE INDEX IF NOT EXISTS participants_room_user ON meeting_participants(meeting_id, user_id)`;
    await sql`CREATE INDEX IF NOT EXISTS participants_user_room ON meeting_participants(user_id, meeting_id)`;
    await sql`CREATE INDEX IF NOT EXISTS messages_room_time ON meeting_messages(meeting_id, timestamp, id)`;

    await sql`ALTER TABLE meeting_participants ADD COLUMN IF NOT EXISTS audio_locked BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS video_locked BOOLEAN NOT NULL DEFAULT false`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_seats (
        socket_id TEXT PRIMARY KEY, owner TEXT NOT NULL,
        room TEXT NOT NULL REFERENCES meetings(meeting_id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        peer JSONB NOT NULL, expires_at TIMESTAMPTZ NOT NULL
    )`;
    await sql`CREATE INDEX IF NOT EXISTS seats_room ON meeting_seats(room,user_id)`;
    await sql`CREATE INDEX IF NOT EXISTS seats_expiry ON meeting_seats(expires_at)`;
    await sql`CREATE INDEX IF NOT EXISTS seats_owner ON meeting_seats(owner)`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_signals (
        id BIGSERIAL PRIMARY KEY, owner TEXT NOT NULL, room TEXT NOT NULL,
        event TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS signals_owner ON meeting_signals(owner,id)`;
    await sql`CREATE INDEX IF NOT EXISTS signals_age ON meeting_signals(created_at)`;
    // v2. Preserve direct entry on legacy rooms. New rooms default to host approval.
    await sql`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS access_policy jsonb NOT NULL DEFAULT '{"mode":"open","before":true}'`;
    await sql`ALTER TABLE meetings ALTER COLUMN access_policy SET DEFAULT '{"mode":"approval","before":false}'`;
    await sql`ALTER TABLE meeting_seats ADD COLUMN IF NOT EXISTS resume_key text`;
    await sql`CREATE SEQUENCE IF NOT EXISTS hand_order`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_requests (
        id bigserial PRIMARY KEY, room text NOT NULL REFERENCES meetings(meeting_id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, attempt text NOT NULL,
        state text NOT NULL CHECK(state IN ('waiting','approved','denied','cancelled','resume','used')),
        requested_at timestamptz NOT NULL DEFAULT clock_timestamp(), decided_at timestamptz,
        decided_by text, expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '75 seconds',
        UNIQUE(room,user_id,attempt)
    )`;
    await sql`CREATE INDEX IF NOT EXISTS requests_room ON meeting_requests(room,state,id)`;
    await sql`CREATE INDEX IF NOT EXISTS requests_expiry ON meeting_requests(expires_at)`;

    // Participation record. Events and typed replies only: never audio, video or transcripts.
    await sql`CREATE TABLE IF NOT EXISTS participation_requests (
        id BIGSERIAL PRIMARY KEY,
        meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        target_user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_by VARCHAR(255) NOT NULL,
        kind VARCHAR(20) NOT NULL, question TEXT NOT NULL DEFAULT '', spoken BOOLEAN NOT NULL DEFAULT false,
        state VARCHAR(24) NOT NULL DEFAULT 'open', evidence JSONB NOT NULL DEFAULT '{}',
        response JSONB, note TEXT, step INT NOT NULL DEFAULT 0, challenge TEXT, version INT NOT NULL DEFAULT 1,
        deadline TIMESTAMPTZ NOT NULL, closed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS participation_meeting ON participation_requests(meeting_id,target_user_id,id)`;
    await sql`CREATE INDEX IF NOT EXISTS participation_age ON participation_requests(created_at)`;
    // One open question per person makes a spoken or chat reply unambiguous.
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS participation_open
        ON participation_requests(meeting_id,target_user_id) WHERE state='open'`;
    await sql`CREATE TABLE IF NOT EXISTS participation_events (
        id BIGSERIAL PRIMARY KEY,
        request_id BIGINT NOT NULL REFERENCES participation_requests(id) ON DELETE CASCADE,
        type VARCHAR(24) NOT NULL, detail JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS participation_events_request ON participation_events(request_id,id)`;
    await sql`CREATE TABLE IF NOT EXISTS participation_passkeys (
        id TEXT PRIMARY KEY, user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        public_key TEXT NOT NULL, counter BIGINT NOT NULL DEFAULT 0, transports JSONB NOT NULL DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS participation_passkeys_user ON participation_passkeys(user_id)`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_decisions (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        topic VARCHAR(60) NOT NULL, choice VARCHAR(160) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS decisions_meeting ON meeting_decisions(meeting_id,id)`;

    // The delivery window and the reply window are separate. The reply window
    // (deadline) stays empty until the question is confirmed on screen.
    await sql`ALTER TABLE participation_requests ALTER COLUMN deadline DROP NOT NULL`;
    await sql`ALTER TABLE participation_requests
        ADD COLUMN IF NOT EXISTS seconds INT,
        ADD COLUMN IF NOT EXISTS deliver_by TIMESTAMPTZ NOT NULL DEFAULT NOW()+interval '60 seconds',
        ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS extensions INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS counted BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS source VARCHAR(12) NOT NULL DEFAULT 'host',
        ADD COLUMN IF NOT EXISTS spoken_from TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS spoken_to TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS request_key VARCHAR(64),
        ADD COLUMN IF NOT EXISTS thread_id BIGINT, ADD COLUMN IF NOT EXISTS topic_id BIGINT,
        ADD COLUMN IF NOT EXISTS opportunity_id BIGINT`;
    // A retried action carries the same key, so it can only ever be applied once.
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS participation_key ON participation_requests(meeting_id,request_key)`;
    await sql`ALTER TABLE participation_events ADD COLUMN IF NOT EXISTS op VARCHAR(64)`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS participation_events_op ON participation_events(request_id,op)`;

    await sql`CREATE TABLE IF NOT EXISTS meeting_policies (
        meeting_id INT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
        mode VARCHAR(16) NOT NULL DEFAULT 'discussion', asking VARCHAR(8) NOT NULL DEFAULT 'off',
        gap_minutes INT NOT NULL DEFAULT 10, automation JSONB NOT NULL DEFAULT '{}', retention_days INT,
        current_topic BIGINT, version INT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_roles (
        meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(16) NOT NULL DEFAULT 'contributor', responsibility VARCHAR(80) NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(meeting_id,user_id)
    )`;
    // One row per choice, so granting and withdrawing both stay visible.
    await sql`CREATE TABLE IF NOT EXISTS meeting_consents (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        feature VARCHAR(16) NOT NULL, granted BOOLEAN NOT NULL, policy_version INT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), withdrawn_at TIMESTAMPTZ
    )`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS consents_current ON meeting_consents(meeting_id,user_id,feature)
        WHERE withdrawn_at IS NULL`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_topics (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        name VARCHAR(60) NOT NULL, key VARCHAR(60) NOT NULL, started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(meeting_id,key)
    )`;
    await sql`ALTER TABLE meeting_decisions
        ADD COLUMN IF NOT EXISTS topic_id BIGINT REFERENCES meeting_topics(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS previous_id BIGINT, ADD COLUMN IF NOT EXISTS created_by VARCHAR(255),
        ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_action_items (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        topic_id BIGINT REFERENCES meeting_topics(id) ON DELETE SET NULL,
        assignee VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
        task VARCHAR(300) NOT NULL, due VARCHAR(40) NOT NULL DEFAULT '', state VARCHAR(8) NOT NULL DEFAULT 'open',
        request_id BIGINT UNIQUE, version INT NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS actions_meeting ON meeting_action_items(meeting_id,id)`;
    await sql`CREATE TABLE IF NOT EXISTS participation_opportunities (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE, topic_id BIGINT,
        key VARCHAR(120) NOT NULL, type VARCHAR(12) NOT NULL, detail JSONB NOT NULL DEFAULT '{}',
        state VARCHAR(10) NOT NULL DEFAULT 'draft', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL, UNIQUE(meeting_id,key)
    )`;
    await sql`CREATE INDEX IF NOT EXISTS opportunities_expiry ON participation_opportunities(expires_at)`;
    // Small observations with an expiry. Never frames, audio, transcripts or passkey secrets.
    await sql`CREATE TABLE IF NOT EXISTS participation_evidence (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        request_id BIGINT REFERENCES participation_requests(id) ON DELETE CASCADE,
        evidence_type VARCHAR(50) NOT NULL, source VARCHAR(50) NOT NULL, evidence_data JSONB NOT NULL DEFAULT '{}',
        source_event VARCHAR(120) NOT NULL, observed_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL,
        UNIQUE(meeting_id,user_id,source_event)
    )`;
    await sql`CREATE INDEX IF NOT EXISTS evidence_person_time ON participation_evidence(meeting_id,user_id,observed_at)`;
    await sql`CREATE INDEX IF NOT EXISTS evidence_request ON participation_evidence(request_id)`;
    await sql`CREATE INDEX IF NOT EXISTS evidence_expiry ON participation_evidence(expires_at)`;
    await sql`CREATE TABLE IF NOT EXISTS participation_states (
        meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(16) NOT NULL, reason VARCHAR(24) NOT NULL, missed INT NOT NULL DEFAULT 0,
        version INT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(meeting_id,user_id)
    )`;
    await sql`CREATE TABLE IF NOT EXISTS participation_interventions (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        request_id BIGINT REFERENCES participation_requests(id) ON DELETE CASCADE,
        kind VARCHAR(16) NOT NULL, step INT NOT NULL DEFAULT 0, detail JSONB NOT NULL DEFAULT '{}',
        personal BOOLEAN NOT NULL DEFAULT false, source_key VARCHAR(120) NOT NULL, resolution VARCHAR(24),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), resolved_at TIMESTAMPTZ,
        UNIQUE(meeting_id,user_id,source_key)
    )`;
    await sql`CREATE INDEX IF NOT EXISTS interventions_age ON participation_interventions(created_at)`;
    await sql`CREATE TABLE IF NOT EXISTS verification_attempts (
        id BIGSERIAL PRIMARY KEY, request_id BIGINT NOT NULL REFERENCES participation_requests(id) ON DELETE CASCADE,
        user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        method VARCHAR(8) NOT NULL, challenge TEXT, outcome VARCHAR(12) NOT NULL DEFAULT 'started',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ
    )`;
    await sql`CREATE INDEX IF NOT EXISTS verification_request ON verification_attempts(request_id,id)`;
    await sql`CREATE TABLE IF NOT EXISTS meeting_summaries (
        id BIGSERIAL PRIMARY KEY, meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        audience VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE, text VARCHAR(2000) NOT NULL,
        approved_by VARCHAR(255) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL
    )`;
    await sql`CREATE INDEX IF NOT EXISTS summaries_meeting ON meeting_summaries(meeting_id,id)`;
    await sql`CREATE INDEX IF NOT EXISTS summaries_expiry ON meeting_summaries(expires_at)`;
}
