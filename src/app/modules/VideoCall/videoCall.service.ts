import axios from "axios";
import config from "../../../config";
import prisma from "../../../shared/prisma";
import ApiError from "../../errors/ApiError";
import httpStatus from "http-status";
import { AppointmentStatus, PaymentStatus, VideoCallStatus } from "@prisma/client";

// const DAILY_API_URL = "https://api.daily.co/v1";

// types/video-call.ts
export interface JitsiCallData {
  roomName: string;
  displayName: string;
  email: string;      // Added this
  videoCallId: string;
}
export interface CreateRoomOptions {
  appointmentId: string;
  userId: string;
  userRole: "PATIENT" | "DOCTOR";
}
const createVideoRoom = async (options: CreateRoomOptions): Promise<JitsiCallData> => {
  const { appointmentId, userId, userRole } = options;

  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: { patient: true, doctor: true },
  });

  if (!appointment) throw new ApiError(httpStatus.NOT_FOUND, "Appointment not found");

  // Backend logic
const roomName = `MedConsult${appointmentId}`.replace(/[^a-zA-Z0-9]/g, "");
  
  // Get Name and Email based on role
  const displayName = userRole === "DOCTOR" ? `Dr. ${appointment.doctor.name}` : appointment.patient.name;
  const email = userRole === "DOCTOR" ? appointment.doctor.email : appointment.patient.email;

  let videoCall = await prisma.videoCall.findFirst({ where: { appointmentId } });

  if (!videoCall) {
    videoCall = await prisma.videoCall.create({
      data: {
        appointmentId,
        roomName,
        roomUrl: "https://meet.jit.si/" + roomName,
        status: VideoCallStatus.IN_PROGRESS,
      },
    });
  }

  return {
    roomName,
    displayName,
    email, // Return email to frontend
    videoCallId: videoCall.id,
  };
};

const endVideoCall = async (videoCallId: string): Promise<VideoCall> => {
  const updatedCall = await prisma.videoCall.update({
    where: { id: videoCallId },
    data: { 
      status: "COMPLETED", 
      endedAt: new Date() 
    },
  });

  await prisma.appointment.update({
    where: { id: updatedCall.appointmentId },
    data: { status: AppointmentStatus.COMPLETED },
  });

  return updatedCall;
};

export const VideoCallService = { createVideoRoom, endVideoCall };





