import { SocketIOServer } from "../../../socket/socket.server";
import prisma from "../../../shared/prisma";
import {
  NotificationPriority,
  NotificationType,
} from "@prisma/client";

interface NotificationPayload {
  type: NotificationType;
  title: string;
  message: string;
  data?: any;
  priority?: NotificationPriority;
  actionUrl?: string;
}

/**
 * Emit notification to one or multiple users
 * - Validates users before DB insert
 * - Prevents Prisma P2003 foreign key errors
 * - Emits only to valid users
 */
const emitNotification = async (
  userId: string | string[],
  payload: NotificationPayload
) => {
  const io: SocketIOServer = (global as any).io;
  if (!io) {
    console.error("Socket.io not initialized");
    return;
  }

  // Normalize and sanitize user IDs
  const userIds = (Array.isArray(userId) ? userId : [userId]).filter(
    (id): id is string => typeof id === "string" && id.trim().length > 0
  );

  if (userIds.length === 0) return;

  // Validate users exist
  const existingUsers = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true },
  });

  const validUserIds = existingUsers.map((u) => u.id);
  if (validUserIds.length === 0) return;

  // Save notifications
  await prisma.notification.createMany({
    data: validUserIds.map((id) => ({
      userId: id,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      data: payload.data ?? {},
      priority: payload.priority ?? NotificationPriority.MEDIUM,
      actionUrl: payload.actionUrl,
    })),
  });

  // Emit to socket rooms
  validUserIds.forEach((id) => {
    io.to(`user:${id}`).emit("notification", {
      ...payload,
      timestamp: new Date().toISOString(),
    });
  });
};

/**
 * Emit notification to all users of a role
 * - Safe against deleted users
 * - Database + Socket consistency
 */
const emitToRole = async (
  role: "ADMIN" | "DOCTOR" | "PATIENT",
  payload: NotificationPayload
) => {
  const io: SocketIOServer = (global as any).io;
  if (!io) {
    console.error("Socket.io not initialized");
    return;
  }

  // Emit to role room
  io.to(`role:${role.toLowerCase()}`).emit("notification", {
    ...payload,
    timestamp: new Date().toISOString(),
  });

  // Fetch users of role
  const users = await prisma.user.findMany({
    where: { role },
    select: { id: true },
  });

  if (users.length === 0) return;

  // Save notifications
  await prisma.notification.createMany({
    data: users.map((user) => ({
      userId: user.id,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      data: payload.data ?? {},
      priority: payload.priority ?? NotificationPriority.MEDIUM,
      actionUrl: payload.actionUrl,
    })),
  });
};

/**
 * Broadcast notification to all connected clients
 * - Socket only (no DB write)
 */
const broadcastToAll = async (payload: NotificationPayload) => {
  const io: SocketIOServer = (global as any).io;
  if (!io) {
    console.error("Socket.io not initialized");
    return;
  }

  io.emit("notification", {
    ...payload,
    timestamp: new Date().toISOString(),
  });
};

export const NotificationService = {
  emitNotification,
  emitToRole,
  broadcastToAll,
};
