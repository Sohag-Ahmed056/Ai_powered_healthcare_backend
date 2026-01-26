import prisma from '../../../shared/prisma';
import ApiError from '../../errors/ApiError';
import httpStatus from 'http-status';
import { encryptMessage, decryptMessage } from '../../../helpers/encryption';
import { UserRole } from '@prisma/client';

/**
 * Ensures a conversation exists between a doctor and patient.
 */
const getOrCreateConversation = async (
  email: string,
  userRole: UserRole,
  targetUserId: string
) => {
  let patientId: string;
  let doctorId: string;

  // 1. Resolve IDs from Emails to ensure we use database UUIDs
  if (userRole === UserRole.PATIENT) {
    const patient = await prisma.patient.findUnique({ where: { email } });
    if (!patient) throw new ApiError(httpStatus.NOT_FOUND, 'Patient not found');
    patientId = patient.id;
    doctorId = targetUserId;
  } else {
    const doctor = await prisma.doctor.findUnique({ where: { email } });
    if (!doctor) throw new ApiError(httpStatus.NOT_FOUND, 'Doctor not found');
    doctorId = doctor.id;
    patientId = targetUserId;
  }

  // 2. Security Check: Verify Appointment History
  const hasAppointment = await prisma.appointment.findFirst({
    where: { patientId, doctorId }
  });

  if (!hasAppointment) {
    throw new ApiError(
      httpStatus.FORBIDDEN,
      'Chat is restricted to users with established appointments.'
    );
  }

  // 3. Upsert Conversation using the unique composite key
  let conversation = await prisma.conversation.findUnique({
    where: { patientId_doctorId: { patientId, doctorId } },
    include: {
      patient: { select: { id: true, name: true, profilePhoto: true } },
      doctor: { select: { id: true, name: true, profilePhoto: true, qualification: true } }
    }
  });

  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: { patientId, doctorId },
      include: {
        patient: { select: { id: true, name: true, profilePhoto: true } },
        doctor: { select: { id: true, name: true, profilePhoto: true, qualification: true } }
      }
    });
  }

  return conversation;
};

/**
 * Fetches all chats for the logged-in user.
 */
const getUserConversations = async (email: string, userRole: UserRole) => {
  let userId: string;
  const limit = 50; // Fetch only the latest message for preview

  if (userRole === UserRole.PATIENT) {
    const user = await prisma.patient.findUnique({ where: { email }, select: { id: true } });
    userId = user?.id as string;
  } else {
    const user = await prisma.doctor.findUnique({ where: { email }, select: { id: true } });
    userId = user?.id as string;
  }

  const conversations = await prisma.conversation.findMany({
    where: {
      OR: [{ patientId: userId }, { doctorId: userId }],
      isArchived: false
    },
    include: {
      patient: { select: { id: true, name: true, profilePhoto: true } },
      doctor: { select: { id: true, name: true, profilePhoto: true, designation: true } },
      messages: {
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: { content: true, contentIV: true, createdAt: true }
      }
    },
    orderBy: { lastMessageAt: 'desc' }
  });

  return conversations.map(conv => {
    const lastMsg = conv.messages[0];
    return {
      ...conv,
      lastMessageDecrypted: lastMsg ? decryptMessage(lastMsg.content, lastMsg.contentIV!) : conv.lastMessage,
      unreadCount: userRole === UserRole.PATIENT ? conv.patientUnread : conv.doctorUnread
    };
  });
};

/**
 * Message creation logic.
 */
const sendMessage = async (
  conversationId: string,
  senderId: string,
  senderRole: UserRole,
  content: string
) => {
  const { encrypted, iv } = encryptMessage(content);

  return await prisma.$transaction(async (tx) => {
    const message = await tx.message.create({
      data: {
        conversationId,
        senderId,
        senderRole,
        content: encrypted,
        contentIV: iv
      }
    });

    const recipientUnreadField = senderRole === UserRole.PATIENT ? 'doctorUnread' : 'patientUnread';

    await tx.conversation.update({
      where: { id: conversationId },
      data: {
        lastMessage: content.substring(0, 50) + (content.length > 50 ? '...' : ''),
        lastMessageAt: new Date(),
        [recipientUnreadField]: { increment: 1 }
      }
    });

    return { ...message, content }; 
  });
};

/**
 * FIXED: Paginated message fetching.
 */
const getConversationMessages = async (
  conversationId: string, 
  page: number = 1, 
  limit: number = 50
) => {
  const pageNumber = Number(page) || 1;
  const limitNumber = Number(limit) || 50;
  const skipValue = (pageNumber - 1) * limitNumber;

  const [messages, total] = await Promise.all([
    prisma.message.findMany({
      where: { conversationId, isDeleted: false },
      include: { attachments: true },
      orderBy: { createdAt: 'desc' }, // Get newest first for pagination
      skip: skipValue,
      take: limitNumber
    }),
    prisma.message.count({ where: { conversationId, isDeleted: false } })
  ]);

  // Decrypt and return in CHRONOLOGICAL order (Oldest -> Newest)
  const decrypted = messages.map(msg => ({
    ...msg,
    content: msg.content && msg.contentIV ? decryptMessage(msg.content, msg.contentIV) : msg.content
  })).reverse(); // This makes the last item in array the latest message

  return {
    data: decrypted,
    meta: { 
      page: pageNumber, 
      limit: limitNumber, 
      total, 
      totalPages: Math.ceil(total / limitNumber) 
    }
  };
};

const markMessagesAsRead = async (conversationId: string, userRole: UserRole) => {
  const fieldToReset = userRole === UserRole.PATIENT ? 'patientUnread' : 'doctorUnread';
  const oppositeRole = userRole === UserRole.PATIENT ? UserRole.DOCTOR : UserRole.PATIENT;

  await prisma.$transaction([
    prisma.message.updateMany({
      where: { conversationId, senderRole: oppositeRole, readAt: null },
      data: { readAt: new Date() }
    }),
    prisma.conversation.update({
      where: { id: conversationId },
      data: { [fieldToReset]: 0 }
    })
  ]);
};

export const ChatService = {
  getOrCreateConversation,
  getUserConversations,
  getConversationMessages,
  sendMessage,
  markMessagesAsRead
};