import { sql } from "../config/db.js";

export function cursor(value) {
  if (value === undefined) return null;
  if (!/^[1-9]\d{0,9}$/.test(String(value)) || Number(value) > 2147483647) {
    throw Object.assign(new Error("Invalid page cursor"), { status: 400 });
  }
  return Number(value);
}

// Keep the timestamp comparison inside PostgreSQL to preserve sub-millisecond precision.
export async function messagePage(meetingId, before = null, live = false, search = "") {
  const rows = await sql`
        SELECT id, sender_id, sender_name, text, timestamp FROM meeting_messages
        WHERE meeting_id = ${meetingId} AND (${search}='' OR strpos(lower(concat_ws(' ',sender_name,text)),lower(${search}))>0) AND (${before}::int IS NULL OR (timestamp,id) <
            (SELECT timestamp,id FROM meeting_messages WHERE id = ${before} AND meeting_id = ${meetingId}))
        ORDER BY timestamp DESC, id DESC LIMIT 51`;
  const messages = rows.slice(0, 50).reverse();
  const nextBefore = rows.length > 50 ? messages[0].id : null;
  if (!live) return { messages, nextBefore };

  const reactions = await sql`
        SELECT message_id, emoji, COUNT(*)::int AS count, ARRAY_AGG(user_id) AS "userIds"
        FROM meeting_message_reactions WHERE message_id = ANY(${messages.map((m) => m.id)}::int[])
        GROUP BY message_id, emoji`;
  return {
    nextBefore,
    messages: messages.map((m) => ({
      id: String(m.id),
      senderId: m.sender_id,
      senderName: m.sender_name,
      text: m.text,
      timestamp: m.timestamp,
      reactions: reactions.filter((r) => r.message_id === m.id),
    })),
  };
}
