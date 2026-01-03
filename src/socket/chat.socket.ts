import { Server, Socket } from 'socket.io';
import { ChatService } from '../app/modules/Chat/chat.service';
import { decryptMessage } from '../helpers/encryption';
import prisma from '../shared/prisma';

export function initializeChatSocket(io: Server) {
  io.on('connection', (socket: Socket) => {
    const userId = socket.data.user?.userId;
    const userRole = socket.data.user?.role;
    
    if (!userId) return;
    
    // Join user to their personal room
    socket.join(`user:${userId}`);
    
    // Join conversation room
    socket.on('chat:join', async (conversationId: string) => {
      try {
        // Verify user is part of conversation
        const conversation = await prisma.conversation.findUnique({
          where: { id: conversationId }
        });
        
        if (!conversation) return;
        
        if (conversation.patientId === userId || conversation.doctorId === userId) {
          socket.join(`conversation:${conversationId}`);
          console.log(`User ${userId} joined conversation ${conversationId}`);
        }
      } catch (error) {
        console.error('Error joining conversation:', error);
      }
    });
    
    // Leave conversation room
    socket.on('chat:leave', (conversationId: string) => {
      socket.leave(`conversation:${conversationId}`);
      console.log(`User ${userId} left conversation ${conversationId}`);
    });
    
    // Send message
    socket.on('chat:message', async (data: {
      conversationId: string;
      content: string;
      replyToId?: string;
    }) => {
      try {
        const message = await ChatService.sendMessage(
          data.conversationId,
          userId,
          userRole,
          data.content,
          undefined,
          data.replyToId
        );
        
        // Decrypt for broadcasting
        const decryptedContent = decryptMessage(message.content, message.contentIV!);
        
        // Broadcast to conversation room
        io.to(`conversation:${data.conversationId}`).emit('chat:message', {
          ...message,
          content: decryptedContent
        });
        
        // Send notification to recipient if offline
        const conversation = await prisma.conversation.findUnique({
          where: { id: data.conversationId }
        });
        
        const recipientId = conversation!.patientId === userId 
          ? conversation!.doctorId 
          : conversation!.patientId;
        
        // Check if recipient is online
        const recipientSockets = await io.in(`user:${recipientId}`).fetchSockets();
        if (recipientSockets.length === 0) {
          // Recipient is offline, send push notification
          // Integration with NotificationService from Task 01
          const { NotificationService } = await import('../app/modules/notification/notification.service');
          await NotificationService.emitNotification(recipientId, {
            type: 'NEW_MESSAGE',
            title: 'New message',
            message: data.content.substring(0, 100),
            priority: 'MEDIUM',
            actionUrl: `/chat/${data.conversationId}`
          });
        }
      } catch (error) {
        console.error('Error sending message:', error);
        socket.emit('chat:error', { message: 'Failed to send message' });
      }
    });
    
    // Typing indicator
    socket.on('chat:typing:start', (conversationId: string) => {
      socket.to(`conversation:${conversationId}`).emit('chat:typing', {
        userId,
        userRole,
        isTyping: true
      });
    });
    
    socket.on('chat:typing:stop', (conversationId: string) => {
      socket.to(`conversation:${conversationId}`).emit('chat:typing', {
        userId,
        userRole,
        isTyping: false
      });
    });
    
    // Mark messages as read
    socket.on('chat:read', async (data: { conversationId: string }) => {
      try {
        await ChatService.markMessagesAsRead(data.conversationId, userId, userRole);
        
        // Notify sender that messages were read
        socket.to(`conversation:${data.conversationId}`).emit('chat:read', {
          conversationId: data.conversationId,
          readBy: userId,
          readAt: new Date()
        });
      } catch (error) {
        console.error('Error marking as read:', error);
      }
    });
    
    // Delete message
    socket.on('chat:delete', async (data: { messageId: string; deleteForBoth: boolean }) => {
      try {
        await ChatService.deleteMessage(data.messageId, userId, data.deleteForBoth);
        
        // Get conversation ID for broadcasting
        const message = await prisma.message.findUnique({
          where: { id: data.messageId },
          select: { conversationId: true }
        });
        
        if (message) {
          io.to(`conversation:${message.conversationId}`).emit('chat:deleted', {
            messageId: data.messageId,
            deleteForBoth: data.deleteForBoth
          });
        }
      } catch (error) {
        console.error('Error deleting message:', error);
        socket.emit('chat:error', { message: 'Failed to delete message' });
      }
    });
    
    // Edit message
    socket.on('chat:edit', async (data: { messageId: string; content: string }) => {
      try {
        const updatedMessage = await ChatService.editMessage(data.messageId, userId, data.content);
        
        // Decrypt for broadcasting
        const decryptedContent = decryptMessage(updatedMessage.content, updatedMessage.contentIV!);
        
        io.to(`conversation:${updatedMessage.conversationId}`).emit('chat:edited', {
          messageId: data.messageId,
          content: decryptedContent,
          editedAt: updatedMessage.editedAt
        });
      } catch (error) {
        console.error('Error editing message:', error);
        socket.emit('chat:error', { message: 'Failed to edit message' });
      }
    });
  });
}