import axios from "axios";
import config from "../../../config";
import prisma from "../../../shared/prisma";
import ApiError from "../../errors/ApiError";
import httpStatus from "http-status";
import { AppointmentStatus, PaymentStatus } from "@prisma/client";

const DAILY_API_URL = "https://api.daily.co/v1";

interface CreateRoomOptions {
  appointmentId: string;
  userId: string;
  userRole: "PATIENT" | "DOCTOR";
}

const createVideoRoom = async (options: CreateRoomOptions) => {
  const { appointmentId, userId, userRole } = options;
  console.log("Creating video room with options:", options);

  // Verify appointment
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      patient: true,
      doctor: true,
      schedule: true,
      payment: true,
    },
  });

  if (!appointment) {
    throw new ApiError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  // Verify payment
  if (appointment.paymentStatus !== PaymentStatus.PAID) {
    throw new ApiError(httpStatus.FORBIDDEN, "Payment not completed");
  }
    console.log("Appointment details:", appointment.patient.email);
  // Verify user is part of appointment
  // if (appointment.patientId !== userId && appointment.doctorId !== userId) {
  //   throw new ApiError(httpStatus.FORBIDDEN, "Unauthorized access");
  // }

  // Check if call window is valid (10 min before to appointment end)
  const now = new Date();
  const scheduleStart = new Date(appointment.schedule.startDateTime);
  const scheduleEnd = new Date(appointment.schedule.endDateTime);
  const callWindowStart = new Date(scheduleStart.getTime() - 10 * 60 * 1000);

  if (now < callWindowStart) {
    throw new ApiError(
      httpStatus.FORBIDDEN,
      `Call available from ${callWindowStart.toLocaleString()}`
    );
  }

  if (now > scheduleEnd) {
    throw new ApiError(httpStatus.FORBIDDEN, "Appointment time has passed");
  }

  // Check if room already exists
  let videoCall = await prisma.videoCall.findFirst({
    where: { appointmentId },
  });

  if (!videoCall) {
    // Create Daily.co room
    const roomResponse = await axios.post(
      `${DAILY_API_URL}/rooms`,
      {
        properties: {
          exp: Math.floor(scheduleEnd.getTime() / 1000), // Room expires at appointment end
          enable_chat: true,
          enable_screenshare: true,
          enable_recording: "cloud", // Enable cloud recording
          max_participants: 2, // Only doctor and patient
          enable_knocking: false,
          enable_prejoin_ui: false,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${config.dailyApiKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    const roomName = roomResponse.data.name;
    const roomUrl = roomResponse.data.url;

    // Save to database
    videoCall = await prisma.videoCall.create({
      data: {
        appointmentId,
        roomName,
        roomUrl,
        status: "CREATED",
      },
    });
  }

  // Generate user-specific token
  const tokenResponse = await axios.post(
    `${DAILY_API_URL}/meeting-tokens`,
    {
      properties: {
        room_name: videoCall.roomName,
        user_name:
          userRole === "PATIENT"
            ? appointment.patient.name
            : appointment.doctor.name,
        is_owner: userRole === "DOCTOR", // Doctor has owner privileges
        enable_recording: userRole === "DOCTOR" ? "cloud" : undefined,
        exp: Math.floor(scheduleEnd.getTime() / 1000),
      },
    },
    {
      headers: {
        Authorization: `Bearer ${config.dailyApiKey}`,
        "Content-Type": "application/json",
      },
    }
  );

  return {
    roomUrl: videoCall.roomUrl,
    token: tokenResponse.data.token,
    videoCallId: videoCall.id,
    expiresAt: scheduleEnd.toISOString(),
  };
};

const endVideoCall = async (videoCallId: string, userId: string) => {
  const videoCall = await prisma.videoCall.findUnique({
    where: { id: videoCallId },
    include: {
      appointment: {
        include: { patient: true, doctor: true },
      },
    },
  });

  if (!videoCall) {
    throw new ApiError(httpStatus.NOT_FOUND, "Video call not found");
  }

  // Verify user is participant
  if (
    videoCall.appointment.patientId !== userId &&
    videoCall.appointment.doctorId !== userId
  ) {
    throw new ApiError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  // Update call status
  const updatedCall = await prisma.videoCall.update({
    where: { id: videoCallId },
    data: {
      status: "COMPLETED",
      endedAt: new Date(),
    },
  });

  // Update appointment status
  await prisma.appointment.update({
    where: { id: videoCall.appointmentId },
    data: {
      status: AppointmentStatus.COMPLETED,
    },
  });

  // Delete Daily.co room
  try {
    await axios.delete(`${DAILY_API_URL}/rooms/${videoCall.roomName}`, {
      headers: {
        Authorization: `Bearer ${config.dailyApiKey}`,
      },
    });
  } catch (error) {
    console.error("Error deleting Daily.co room:", error);
  }

  return updatedCall;
};

const getCallRecording = async (videoCallId: string, userId: string) => {
  const videoCall = await prisma.videoCall.findUnique({
    where: { id: videoCallId },
    include: {
      appointment: true,
    },
  });

  if (!videoCall) {
    throw new ApiError(httpStatus.NOT_FOUND, "Video call not found");
  }

  // Verify access
  if (
    videoCall.appointment.patientId !== userId &&
    videoCall.appointment.doctorId !== userId
  ) {
    throw new ApiError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  // Get recordings from Daily.co
  const response = await axios.get(
    `${DAILY_API_URL}/recordings?room_name=${videoCall.roomName}`,
    {
      headers: {
        Authorization: `Bearer ${config.dailyApiKey}`,
      },
    }
  );

  return response.data.data || [];
};

export const VideoCallService = {
  createVideoRoom,
  endVideoCall,
  getCallRecording,
};