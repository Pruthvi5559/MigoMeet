import { waiting } from "../services/admission.js";
import express from "express";
import { createMeeting, getMeeting, getMeetingStats, getSessionDetails, getUserSession } from "../controllers/meetingController.js";
import * as p from "../controllers/participationController.js";
import { protect } from "../middleware/auth.js";

const meetingRouter = express.Router();

meetingRouter.post("/", protect, createMeeting);
meetingRouter.get("/stats", protect, getMeetingStats);
meetingRouter.get("/sessions", protect, getUserSession);
meetingRouter.get("/sessions/:id", protect, getSessionDetails);
meetingRouter.get("/sessions/:id/participation", protect, p.member, p.getParticipation);
meetingRouter.post("/sessions/:id/participation", protect, p.member, p.correctParticipation);
meetingRouter.post("/:meetingId/waiting", protect, waiting);
meetingRouter.get("/:meetingId", protect, getMeeting);

meetingRouter.get("/:id/policy", protect, p.member, p.getPolicy);
meetingRouter.patch("/:id/policy", protect, p.member, p.hostOnly, p.active, p.patchPolicy);
meetingRouter.post("/:id/consent", protect, p.member, p.active, p.postConsent);
meetingRouter.get("/:id/roles", protect, p.member, p.getRoles);
meetingRouter.put("/:id/roles", protect, p.member, p.hostOnly, p.active, p.putRoles);
meetingRouter.get("/:id/context", protect, p.member, p.getContext);
meetingRouter.get("/:id/summary", protect, p.member, p.getSummary);
meetingRouter.post("/:id/summary", protect, p.member, p.hostOnly, p.postSummary);
meetingRouter.get("/:id/insights", protect, p.member, p.getInsights);
meetingRouter.post("/:id/review", protect, p.member, p.hostOnly, p.active, p.postReview);

export default meetingRouter;
