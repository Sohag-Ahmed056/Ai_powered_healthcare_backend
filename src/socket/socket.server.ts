import { Server as SocketServer } from "socket.io";


import { Server as HttpServer } from "http";
import config from "../config";
import { jwtHelpers } from "../helpers/jwtHelpers";
import { Secret } from "jsonwebtoken";
import { initializeChatSocket } from "./chat.socket";
import { createAdapter } from "socket.io-redis-adapter";
import { createClient } from "redis";

// Extend Express Request to include user
declare module "socket.io" {
  interface Socket {
    user?: {
      userId: string;
      email: string;
      role: string;
    };
  }
}

export function initializeSocket(httpServer: HttpServer) {
  const io = new SocketServer(httpServer, {
    cors: {
      origin: [
        "http://localhost:3000",
        "http://localhost:3001",
        process.env.FRONTEND_URL || "http://localhost:3000",
      ],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Redis adapter for scaling (optional but recommended)
  if (config.redis?.host) {
    const pubClient = createClient({
      url: `redis://${config.redis.host}:${config.redis.port}`,
    });
    const subClient = pubClient.duplicate();

    Promise.all([pubClient.connect(), subClient.connect()]).then(() => {
      io.adapter(createAdapter(pubClient, subClient));
      console.log("✅ Socket.io Redis adapter connected");
    });
  }

  // Authentication middleware
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth.token || socket.handshake.headers.authorization;

      if (!token) {
        return next(new Error("Authentication token missing"));
      }

      const decoded = jwtHelpers.verifyToken(
        token,
        config.jwt.jwt_secret as Secret
      );

      // Attach user info to socket
      socket.user = {
        userId: decoded.userId,
        email: decoded.email as string,
        role: decoded.role,
      };

      next();
    } catch (error) {
      next(new Error("Invalid authentication token"));
    }
  });

  // Connection handling
  io.on("connection", (socket) => {
    const user = socket.user!;
    console.log(`✅ User connected: ${user.email} (${user.role})`);

    // Join user-specific room
    socket.join(`user:${user.userId}`);

    // Join role-specific room
    socket.join(`role:${user.role.toLowerCase()}`);

    // If doctor, join doctor-specific room
    if (user.role === "DOCTOR") {
      socket.join(`doctor:${user.userId}`);
    }

    // If patient, join patient-specific room
    if (user.role === "PATIENT") {
      socket.join(`patient:${user.userId}`);
    }

    // Broadcast online status
    io.to(`role:admin`).emit("user:online", {
      userId: user.userId,
      email: user.email,
      role: user.role,
      timestamp: new Date().toISOString(),
    });

    // Handle disconnection
    socket.on("disconnect", (reason) => {
      console.log(`❌ User disconnected: ${user.email} (${reason})`);

      io.to(`role:admin`).emit("user:offline", {
        userId: user.userId,
        email: user.email,
        role: user.role,
        timestamp: new Date().toISOString(),
        reason,
      });
    });

    // Handle errors
    socket.on("error", (error) => {
      console.error("Socket error:", error);
    });
  });
    initializeChatSocket(io);

  return io;
}

export type SocketIOServer = ReturnType<typeof initializeSocket>;