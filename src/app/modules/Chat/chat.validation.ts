import { z } from 'zod';

const createConversation = z.object({
  body: z.object({
    targetUserId: z.string().uuid('Invalid user ID format')
  })
});

const sendMessage = z.object({
  body: z.object({
    content: z.string()
      .min(1, 'Message cannot be empty')
      .max(5000, 'Message too long (max 5000 characters)'),
    replyToId: z.string().uuid().optional()
  })
});

const deleteMessage = z.object({
  body: z.object({
    deleteForBoth: z.boolean().optional().default(false)
  })
});

const editMessage = z.object({
  body: z.object({
    content: z.string()
      .min(1, 'Message cannot be empty')
      .max(5000, 'Message too long (max 5000 characters)')
  })
});

export const ChatValidation = {
  createConversation,
  sendMessage,
  deleteMessage,
  editMessage
};