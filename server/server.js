import express from "express"
import "dotenv/config";
import { pathToFileURL } from "node:url";
import cors from "cors";
import http from "http";
import cookieParser from "cookie-parser";
import { initDB } from "./config/db.js";
import { clerkMiddleware } from '@clerk/express'
import { handledClerkWebhook } from "./controllers/webhookController.js";
import meetingRouter from "./routes/meetingRoutes.js";
import { Server } from "socket.io";
import { setupSocketIO } from "./socket.js";

const app = express();
const server = http.createServer(app)

const allowedOrigins = (process.env.ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
app.use(cors({ origin: allowedOrigins, credentials: true }))
app.use(cookieParser())

// The HTTP listener starts after initDB. Keep probes independent of Clerk and AI.
app.get("/healthz", (_req, res) => res.json({ ok: true }))

app.post("/api/clerk", express.raw({type: "application/json"}), handledClerkWebhook)
app.use(express.json())
app.use(clerkMiddleware())

app.get("/", (req, res)=> res.send("API is Live"))
app.use("/api/meetings", meetingRouter)

const io = new Server(server, {
    cors: {origin: allowedOrigins, credentials: true}
})

const lifecycle = setupSocketIO(io, { allowedOrigins })
app.locals.accountDeleted = lifecycle?.accountDeleted;
app.locals.participation = lifecycle?.participation;

//centralized error handler
app.use((err, _req, res, _next)=>{
    const status = [400,401,403,404,413,429].includes(err.status) ? err.status : 500;
    console.error("Request failed", status, err.code);
    res.status(status).json({error: status === 500 ? "Internal server error" : "Request rejected"});
})

const port = process.env.PORT || 3000;

async function startServer() {
    await initDB();
    const shutdown = () => io.close(async () => { await lifecycle.drain(); });
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
    server.on("error", error => {
        console.error("Server listen failed", error.code);
        process.exitCode = 1;
    });
    server.listen(port, () => {
        console.log(`Server is running at http://localhost:${port}`);
    });
}

export { server, io, lifecycle };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startServer().catch((error) => {
    console.error("Failed to initialize the server", error.code);
    process.exitCode = 1;
});
