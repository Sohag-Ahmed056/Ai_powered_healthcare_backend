import express from "express";
import auth from "../../middlewares/auth";
import { VideoCallController } from "./videoCall.controller";
import { UserRole } from "@prisma/client";

const router = express.Router();

router.post(
  "/create-room",
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  VideoCallController.createRoom
);

router.patch(
  "/:videoCallId/end",
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  VideoCallController.endCall
);

router.get(
  "/:videoCallId/recordings",
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  VideoCallController.getRecording
);

export const VideoCallRoutes = router;