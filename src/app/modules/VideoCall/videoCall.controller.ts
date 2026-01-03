import { Request, Response } from "express";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import httpStatus from "http-status";
import { VideoCallService } from "./videoCall.service";

const createRoom = catchAsync(async (req: Request, res: Response) => {
  const { appointmentId } = req.body;
  console.log("req body:", req);
  const user = (req as any).user;
  console.log("User info:", user);

  const result = await VideoCallService.createVideoRoom({
    appointmentId,
    userId: user.userId,
    userRole: user.role,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Video room created successfully",
    data: result,
  });
});

const endCall = catchAsync(async (req: Request, res: Response) => {
  const { videoCallId } = req.params;
  const user = (req as any).user;

  const result = await VideoCallService.endVideoCall(videoCallId, user.userId);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Video call ended successfully",
    data: result,
  });
});

const getRecording = catchAsync(async (req: Request, res: Response) => {
  const { videoCallId } = req.params;
  const user = (req as any).user;

  const result = await VideoCallService.getCallRecording(
    videoCallId,
    user.userId
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Recordings retrieved successfully",
    data: result,
  });
});

export const VideoCallController = {
  createRoom,
  endCall,
  getRecording,
};