import prisma from '../../../shared/prisma';
import ApiError from '../../errors/ApiError';
import httpStatus from 'http-status';
import { encryptMessage, decryptMessage } from '../../../helpers/encryption';
import { UserRole } from '@prisma/client';
import { IAuthUser } from '../../interfaces/common';

const getOrCreateConversation = async (
  email: string,
  userRole: UserRole,
  targetUserId: string
) => {
  // Determine patient and doctor IDs
  const isUserPatient = userRole === 'PATIENT';
  const patientemail = isUserPatient ? email : targetUserId;
  const doctorId = isUserPatient ? targetUserId : email;


  const patient = await prisma.patient.findFirst({
  where: {
    email: patientemail
  },
  select: { id: true }
});
  console.log({ patientemail, doctorId, patient });
  
  // Verify they have an appointment together
  const hasAppointment = await prisma.appointment.findFirst({
    where: {
      patientId: patient?.id,
      doctorId,
    
    }
  });
  
  if (!hasAppointment) {
    throw new ApiError(
      httpStatus.FORBIDDEN,
      'You can only chat with doctors/patients you have appointments with'
    );
  }
  
  // Get or create conversation
  let conversation = await prisma.conversation.findUnique({
    where: {
      patientId_doctorId: {
        patientId: patient?.id as string,
        doctorId
      }
    },
    include: {
      patient: {
        select: {
          id: true,
          name: true,
          email: true,
          profilePhoto: true
        }
      },
      doctor: {
        select: {
          id: true,
          name: true,
          email: true,
          profilePhoto: true,
          qualification: true,
          designation: true
        }
      }
    }
  });
  
  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: {
        patientId: patient?.id as string,
        doctorId
      },
      include: {
        patient: {
          select: {
            id: true,
            name: true,
            email: true,
            profilePhoto: true
          }
        },
        doctor: {
          select: {
            id: true,
            name: true,
            email: true,
            profilePhoto: true,
            qualification: true,
            designation: true
          }
        }
      }
    });
  }
  
  return conversation;
};

const getUserConversations = async (email: string, userRole: UserRole) => {

   const patient = await prisma.patient.findFirst({
  where: {
    email: email
  },
  select: { id: true }
});
  const whereClause = userRole === 'PATIENT' 
    ? { patientId: patient?.id  as string } 
    : { doctoremail: email };
  
  const conversations = await prisma.conversation.findMany({
    where: {
      ...whereClause,
      isArchived: false
    },
    include: {
      patient: {
        select: {
          id: true,
          name: true,
          email: true,
          profilePhoto: true
        }
      },
      doctor: {
        select: {
          id: true,
          name: true,
          email: true,
          profilePhoto: true,
          qualification: true,
          designation: true
        }
      },
      messages: {
        take: 1,
        orderBy: {
          createdAt: 'desc'
        },
        select: {
          content: true,
          contentIV: true,
          createdAt: true,
          senderId: true
        }
      }
    },
    orderBy: {
      lastMessageAt: 'desc'
    }
  });
  
  // Decrypt last messages
  const conversationsWithDecrypted = conversations.map(conv => {
    const lastMessage = conv.messages[0];
    return {
      ...conv,
      lastMessageDecrypted: lastMessage 
        ? decryptMessage(lastMessage.content, lastMessage.contentIV!)
        : null,
      unreadCount: userRole === 'PATIENT' 
        ? conv.patientUnread 
        : conv.doctorUnread
    };
  });
  
  return conversationsWithDecrypted;
};

const getConversationMessages = async (
  conversationId: string,
  email: string,
  page: number = 1,
  limit: number = 50
) => {
  // Verify user is part of conversation
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId }
  });
  
  // if (!conversation) {
  //   throw new ApiError(httpStatus.NOT_FOUND, 'Conversation not found');
  // }
  
  // if (conversation.patientId !== userId && conversation.doctorId !== userId) {
  //   throw new ApiError(httpStatus.FORBIDDEN, 'Access denied');
  // }
  
  const skip = (page - 1) * limit;
  
  const [messages, total] = await Promise.all([
    prisma.message.findMany({
      where: {
        conversationId,
        isDeleted: false
      },
      include: {
        attachments: true,
        replyTo: {
          select: {
            id: true,
            content: true,
            contentIV: true,
            senderId: true,
            senderRole: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      },
      skip,
      take: limit
    }),
    prisma.message.count({
      where: {
        conversationId,
        isDeleted: false
      }
    })
  ]);
  
  // Decrypt messages
  const decryptedMessages = messages.map(msg => ({
    ...msg,
    content: decryptMessage(msg.content, msg.contentIV!),
    replyTo: msg.replyTo ? {
      ...msg.replyTo,
      content: decryptMessage(msg.replyTo.content, msg.replyTo.contentIV!)
    } : null
  }));
  
  return {
    data: decryptedMessages.reverse(), // Oldest first for chat display
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
};

const sendMessage = async (
  conversationId: string,
  senderId: string,
  senderRole: UserRole,
  content: string,
  attachments?: Express.Multer.File[],
  replyToId?: string
) => {
  // Verify conversation exists and user is member
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId }
  });
  
  if (!conversation) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Conversation not found');
  }
  
  if (conversation.patientId !== senderId && conversation.doctorId !== senderId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Access denied');
  }
  
  // Encrypt message content
  const { encrypted, iv } = encryptMessage(content);
  
  // Create message with transaction
  const message = await prisma.$transaction(async (tx) => {
    const newMessage = await tx.message.create({
      data: {
        conversationId,
        senderId,
        senderRole,
        content: encrypted,
        contentIV: iv,
        replyToId
      },
      include: {
        attachments: true
      }
    });
    
    // Update conversation
    const updateData: any = {
      lastMessage: content.substring(0, 100), // Store first 100 chars unencrypted for preview
      lastMessageAt: new Date()
    };
    
    // Increment unread count for recipient
    if (senderRole === 'PATIENT') {
      updateData.doctorUnread = { increment: 1 };
    } else {
      updateData.patientUnread = { increment: 1 };
    }
    
    await tx.conversation.update({
      where: { id: conversationId },
      data: updateData
    });
    
    return newMessage;
  });
  
  return message;
};

const markMessagesAsRead = async (
  conversationId: string,
  userId: string,
  userRole: UserRole
) => {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId }
  });
  
  if (!conversation) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Conversation not found');
  }
  
  // Verify access
  if (conversation.patientId !== userId && conversation.doctorId !== userId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Access denied');
  }
  
  // Get opposite role (who sent the messages to read)
  const senderRole = userRole === 'PATIENT' ? 'DOCTOR' : 'PATIENT';
  
  await prisma.$transaction([
    // Mark messages as read
    prisma.message.updateMany({
      where: {
        conversationId,
        senderRole,
        readAt: null
      },
      data: {
        readAt: new Date()
      }
    }),
    // Reset unread count
    prisma.conversation.update({
      where: { id: conversationId },
      data: userRole === 'PATIENT' 
        ? { patientUnread: 0 }
        : { doctorUnread: 0 }
    })
  ]);
};

const deleteMessage = async (
  messageId: string,
  userId: string,
  deleteForBoth: boolean = false
) => {
  const message = await prisma.message.findUnique({
    where: { id: messageId }
  });
  
  if (!message) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Message not found');
  }
  
  // Only sender can delete
  if (message.senderId !== userId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Only sender can delete message');
  }
  
  if (deleteForBoth) {
    // Hard delete or mark as deleted for all
    await prisma.message.update({
      where: { id: messageId },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: userId,
        content: '[Message deleted]'
      }
    });
  } else {
    // Soft delete (just mark, keep encrypted content)
    await prisma.message.update({
      where: { id: messageId },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: userId
      }
    });
  }
};

const editMessage = async (
  messageId: string,
  userId: string,
  newContent: string
) => {
  const message = await prisma.message.findUnique({
    where: { id: messageId }
  });
  
  if (!message) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Message not found');
  }
  
  if (message.senderId !== userId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Only sender can edit message');
  }
  
  // Check if within edit window (15 minutes)
  const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
  if (message.createdAt < fifteenMinutesAgo) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Edit window expired (15 minutes)');
  }
  
  // Encrypt new content
  const { encrypted, iv } = encryptMessage(newContent);
  
  const updatedMessage = await prisma.message.update({
    where: { id: messageId },
    data: {
      content: encrypted,
      contentIV: iv,
      isEdited: true,
      editedAt: new Date()
    }
  });
  
  return updatedMessage;
};

export const ChatService = {
  getOrCreateConversation,
  getUserConversations,
  getConversationMessages,
  sendMessage,
  markMessagesAsRead,
  deleteMessage,
  editMessage
};