import { verifyWebhook } from '@clerk/express/webhooks'
import { sql } from "../config/db.js"
import { upsertUser } from "../services/userSync.js"

const getUserEmail = (user) => user.email_addresses?.find(
    (email) => email.id === user.primary_email_address_id
)?.email_address || user.email_addresses?.[0]?.email_address || null;

const getUserName = (user) => [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ") || user.username || "User";

export const handledClerkWebhook = async (req, res) => {
    let evt;
    try {
        evt = await verifyWebhook(req)
    } catch {
        return res.status(400).json({error: "Invalid webhook"});
    }
    try {

        const eventType = evt.type;
        const data = evt.data;

        switch (eventType) {
            case "user.created":
            case "user.updated":{
                await upsertUser({
                    id: data.id,
                    name: getUserName(data),
                    email: getUserEmail(data),
                    image: data.image_url,
                });
                break;
            }

            case "user.deleted":{
                const userId = data.id;
                if(userId){
                    // A physical delete cascades through every hosted transcript.
                    await sql.transaction([
                        sql`INSERT INTO users(id, name, deleted_at) VALUES (${userId}, 'Deleted user', NOW())
                            ON CONFLICT(id) DO UPDATE SET name = 'Deleted user', email = NULL,
                                image = NULL, deleted_at = NOW(), plan = 'free'`,
                        sql`DELETE FROM participation_passkeys WHERE user_id = ${userId}`,
                        sql`UPDATE meetings SET status = 'ended', ended_at = NOW()
                            WHERE host_id = ${userId} AND status = 'active'`,
                        sql`UPDATE meeting_participants SET left_at = NOW()
                            WHERE left_at IS NULL AND (user_id = ${userId} OR meeting_id IN
                                (SELECT id FROM meetings WHERE host_id = ${userId}))`
                    ]);
                    await req.app.locals.accountDeleted?.(userId);
                }
                break;
            }

            default:
                console.log(`Unhandled Clerk webhook event type: ${eventType}`);
        }
        return res.status(200).json({ success: true, eventType });
    } catch (error) {
        console.error("Webhook processing failed", error.code);
        return res.status(500).json({error: "Webhook processing failed"});
    }
}
