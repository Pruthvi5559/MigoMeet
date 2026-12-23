import {cursor, messagePage} from "../services/history.js";
import {durationSeconds, limits, meetingIdPattern, monthlyFreeLimit} from "../services/meetingPolicy.js";
import { sql } from "../config/db.js";

const generateMeetingId = ()=>{
    const chars = 'abcdefghijklmnopqrstuvwxyz'
    const segment = (len)=> Array.from({length: len}, ()=> chars[Math.floor(Math.random() * chars.length)]).join("");
    return `${segment(3)}-${segment(3)}-${segment(3)}`;
}

//create meeting
export const createMeeting = async (req, res)=>{
    const title = req.body?.title ?? "";
    if (typeof title !== "string" || title.trim().length > 255) {
        return res.status(400).json({ error: "Expected a title of up to 255 characters." });
    }
    const userId = req.user.id;
    // Separate statements under READ COMMITTED give the count a fresh
    // snapshot after any competing creator releases this host's row.
    const [, [usage], [meeting]] = await sql.transaction([
        sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`,
        sql`SELECT count(*)::int AS count FROM meetings
            WHERE host_id = ${userId} AND created_at >= date_trunc('month', NOW())`,
        sql`INSERT INTO meetings(meeting_id, title, host_id)
            SELECT ${generateMeetingId()}, ${title.trim() || "Instant Meeting"}, id
            FROM users WHERE id = ${userId} AND deleted_at IS NULL
            AND (plan = 'premium' OR (SELECT count(*) FROM meetings
                WHERE host_id = ${userId} AND created_at >= date_trunc('month', NOW())) < ${monthlyFreeLimit})
            RETURNING *`
    ]);
    if (!meeting) {
        return res.status(403).json({
            error: "Monthly limit reached or account unavailable.",
            limitReached: usage.count >= monthlyFreeLimit, monthlyCount: usage.count, limit: monthlyFreeLimit,
        });
    }
    // Attendance starts at socket admission, including for the host.
    res.status(201).json({
        meeting:{
            id: meeting.id,
            meetingId: meeting.meeting_id,
            title: meeting.title,
            host: meeting.host_id,
            status: meeting.status,
            createdAt: meeting.created_at,
        }
    })

}

//get meeting by id
export const getMeeting = async (req, res)=>{
    const { meetingId } = req.params;
    if (!meetingIdPattern.test(meetingId)) {
        return res.status(400).json({ error: "Invalid meeting code" });
    }

    const meetings = await sql`SELECT m.*, u.id as host_user_id, u.name as host_name,
    u.email as host_email FROM meetings m JOIN users u ON m.host_id = u.id WHERE m.meeting_id = ${meetingId}`;

    if(meetings.length === 0){
        return res.status(404).json({ error: "Meeting not found" });
    }

    const meeting = meetings[0];

    if (meeting.status === "ended"){
        return res.status(400).json({ error: "This meeting has ended" });
    }

    res.json({
        meeting:{
            id: meeting.id,
            meetingId: meeting.meeting_id,
            title: meeting.title,
            status: meeting.status,
            createdAt: meeting.created_at,
            host:{
                id: meeting.host_user_id,
                name: meeting.host_name,
                email: meeting.host_email,
            }
        }
    })

}

export const getUserSession = async (req,res) => {
    const userId = req.user.id;
    const before = cursor(req.query.before);
    const rows = await sql`
        SELECT m.*, u.name AS host_name, u.email AS host_email,
            (SELECT COUNT(*)::int FROM meeting_participants p WHERE p.meeting_id=m.id) AS people,
            (SELECT COUNT(*)::int FROM meeting_messages c WHERE c.meeting_id=m.id) AS messages
        FROM meetings m JOIN users u ON u.id=m.host_id
        WHERE (m.host_id=${userId} OR EXISTS (
            SELECT 1 FROM meeting_participants p WHERE p.meeting_id=m.id AND p.user_id=${userId}))
        AND (${before}::int IS NULL OR (m.created_at,m.id) <
            (SELECT created_at,id FROM meetings WHERE id=${before}))
        ORDER BY m.created_at DESC,m.id DESC LIMIT 21`;
    const meetings = rows.slice(0,20).map(m => ({
        ...summary(m), participantCount:m.people, messageCount:m.messages,
    }));
    res.json({meetings, nextBefore:rows.length>20 ? meetings.at(-1).id : null});
}

//get meeting session details by id
export const getSessionDetails = async (req, res)=>{
    const {id} = req.params;
    const userId = req.user.id;

    const meetings = await sql`
        SELECT m.*, u.id AS host_user_id, u.name AS host_name, u.email AS host_email
        FROM meetings m
        JOIN users u ON m.host_id = u.id
        WHERE m.meeting_id = ${id}
            AND (
                m.host_id = ${userId}
                OR EXISTS (
                    SELECT 1
                    FROM meeting_participants mp
                    WHERE mp.meeting_id = m.id AND mp.user_id = ${userId}
                )
            )
    `;

    if(meetings.length === 0){
        return res.status(404).json({ error: "Session details not found "});
    }

    const m = meetings[0];

    const participants = await sql`
        SELECT mp.*, u.email
        FROM meeting_participants mp
        LEFT JOIN users u ON mp.user_id = u.id
        WHERE mp.meeting_id = ${m.id}
    `;

    const {messages,nextBefore} = await messagePage(m.id, cursor(req.query.before));
    const [count] = await sql`SELECT COUNT(*)::int AS total FROM meeting_messages WHERE meeting_id=${m.id}`;
    res.json({meeting:{...formatSession(m,participants,messages), nextBefore, messageCount:count.total}});
}

function summary(m) {
    return {
        durationSeconds: durationSeconds(m.created_at, m.ended_at),
        id: m.id,
        meetingId: m.meeting_id,
        title: m.title,
        status: m.status,
        createdAt: m.created_at,
        endedAt: m.ended_at,
        host: {
            id: m.host_id,
            name: m.host_name,
            email: m.host_email,
        },
    };
}

function formatSession(m, participants, messages) {
    return {
        ...summary(m),
        participants: participants.map((p)=>({
            user: p.user_id ? {id: p.user_id, email: p.email} : null,
            name: p.name,
            joinedAt: p.joined_at,
            leftAt: p.left_at,
        })),
        messages: messages.map((msg)=>({
            id: msg.id,
            sender: msg.sender_id,
            senderName: msg.sender_name,
            text: msg.text,
            timestamp: msg.timestamp,
        }))
    }
}

//get plan & meetings statistics for user dashboard
export const getMeetingStats = async (req, res)=>{
    const userId = req.user.id;
    const users = await sql`SELECT plan FROM users WHERE id = ${userId}`;
    const plan = users[0]?.plan || "free";
    const monthlyCountResult = await sql`
        SELECT COUNT(*) as count
        FROM meetings
        WHERE host_id = ${userId}
        AND created_at >= date_trunc('month', NOW())
    `;

    const monthlyCount = parseInt(monthlyCountResult[0]?.count || '0', 10);

    res.json({
        plan,
        monthlyCount,
        ...limits(plan),
    })

}
