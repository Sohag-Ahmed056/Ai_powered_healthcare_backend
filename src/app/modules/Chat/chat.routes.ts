import express from 'express';
import { ChatController } from './chat.controller';
import auth from '../../middlewares/auth';
import { UserRole } from '@prisma/client';
import validateRequest from '../../middlewares/validateRequest';
import { ChatValidation } from './chat.validation';

const router = express.Router();

router.post(
  '/conversations',
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  validateRequest(ChatValidation.createConversation),
  ChatController.getOrCreateConversation
);

router.get(
  '/conversations',
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  ChatController.getUserConversations
);

router.get(
  '/conversations/:conversationId/messages',
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  ChatController.getConversationMessages
);

router.post(
  '/conversations/:conversationId/read',
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  ChatController.markAsRead
);

router.delete(
  '/messages/:messageId',
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  validateRequest(ChatValidation.deleteMessage),
  ChatController.deleteMessage
);

router.patch(
  '/messages/:messageId',
  auth(UserRole.PATIENT, UserRole.DOCTOR),
  validateRequest(ChatValidation.editMessage),
  ChatController.editMessage
);

export const ChatRoutes = router;