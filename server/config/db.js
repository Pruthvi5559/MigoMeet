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
}
