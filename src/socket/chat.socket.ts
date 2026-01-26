import { Server, Socket } from "socket.io";
import { ChatService } from "../app/modules/Chat/chat.service";

export function initializeChatSocket(io: Server) {
  io.on("connection", (socket: Socket) => {
    const user = socket.user;
    if (!user) {
      console.error("No user found on socket connection");
      return;
    }

    console.log(`🔌 Chat socket handlers initialized for user: ${user.email}`);

    // Join a conversation room
    socket.on("chat:join", (conversationId: string) => {
      try {
        socket.join(`conversation:${conversationId}`);
        console.log(`📥 User ${user.email} joined conversation: ${conversationId}`);
        
        socket.emit("chat:joined", {
          conversationId,
          message: "Successfully joined conversation",
        });
      } catch (error) {
        console.error("Error joining conversation:", error);
        socket.emit("chat:error", { message: "Failed to join conversation" });
      }
    });

    // Leave a conversation room
    socket.on("chat:leave", (conversationId: string) => {
      try {
        socket.leave(`conversation:${conversationId}`);
        console.log(`📤 User ${user.email} left conversation: ${conversationId}`);
        
        socket.emit("chat:left", {
          conversationId,
          message: "Successfully left conversation",
        });
      } catch (error) {
        console.error("Error leaving conversation:", error);
      }
    });

    // Send a message
    socket.on(
      "chat:message",
      async (data: { conversationId: string; content: string }) => {
        try {
          console.log(`💬 Message from ${user.email} in conversation ${data.conversationId}`);

          if (!data.conversationId || !data.content) {
            socket.emit("chat:error", {
              message: "Conversation ID and content are required",
            });
            return;
          }

          // Save message to database
          const message = await ChatService.sendMessage(
            data.conversationId,
            user.userId,
            user.role as any,
            data.content
          );

          const messageData = {
            ...message,
            content: data.content, // Plain text for real-time display
            sender: {
              userId: user.userId,
              email: user.email,
              role: user.role,
            },
          };

          // Send to the specific chat room
          io.to(`conversation:${data.conversationId}`).emit(
            "chat:message",
            messageData
          );

          console.log(`✅ Message sent successfully in conversation ${data.conversationId}`);
        } catch (error) {
          console.error("Error sending message:", error);
          socket.emit("chat:error", {
            message: "Failed to send message",
            error: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }
    );

    // Mark messages as read
    socket.on("chat:read", async ({ conversationId }) => {
      try {
        await ChatService.markMessagesAsRead(
          conversationId,
          user.userId,
          user.role as any
        );

        // Notify other participants
        socket.to(`conversation:${conversationId}`).emit("chat:read_receipt", {
          conversationId,
          readBy: user.userId,
          readByEmail: user.email,
          timestamp: new Date().toISOString(),
        });

        console.log(`✅ Messages marked as read in conversation ${conversationId}`);
      } catch (error) {
        console.error("Error marking messages as read:", error);
        socket.emit("chat:error", {
          message: "Failed to mark messages as read",
        });
      }
    });

    // Typing indicator - START
    socket.on("chat:typing:start", (conversationId: string) => {
      if (!conversationId) return;
      
      socket.to(`conversation:${conversationId}`).emit("chat:typing", {
        conversationId,
        userId: user.userId,
        email: user.email,
        isTyping: true,
      });
      
      console.log(`⌨️  User ${user.email} started typing in ${conversationId}`);
    });

    // Typing indicator - STOP
    socket.on("chat:typing:stop", (conversationId: string) => {
      if (!conversationId) return;
      
      socket.to(`conversation:${conversationId}`).emit("chat:typing", {
        conversationId,
        userId: user.userId,
        email: user.email,
        isTyping: false,
      });
      
      console.log(`⌨️  User ${user.email} stopped typing in ${conversationId}`);
    });
  });
}