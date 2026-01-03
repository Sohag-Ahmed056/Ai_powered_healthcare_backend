import { Request, Response } from 'express';
import catchAsync from '../../../shared/catchAsync';
import sendResponse from '../../../shared/sendResponse';
import httpStatus from 'http-status';
import { ChatService } from './chat.service';
import { IAuthUser } from '../../interfaces/common';
import ApiError from '../../errors/ApiError';

const getOrCreateConversation = catchAsync(async (req: Request, res: Response) => {
  const user = (req as any).user as IAuthUser;
  const { targetUserId } = req.body;

  if(!user){
    throw new Error('User not found in request');
  }
  
  const result = await ChatService.getOrCreateConversation(
    user?.email as string,
    user?.role,
    targetUserId
  );
  
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Conversation retrieved successfully',
    data: result
  });
});

const getUserConversations = catchAsync(async (req: Request, res: Response) => {
  const user = (req as any).user as IAuthUser;

  if(!user){
    throw new Error('User not found in request');
  }

  const result = await ChatService.getUserConversations(user?.email as string, user.role);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Conversations retrieved successfully',
    data: result
  });
});

const getConversationMessages = catchAsync(async (req: Request, res: Response) => {
  const user = (req as any).user as IAuthUser;
  const { conversationId } = req.params;
  const { page = '1', limit = '50' } = req.query;
  
  if(!user){
    throw new Error('User not found in request');
  }
  
  const result = await ChatService.getConversationMessages(
    conversationId,
    user.email as string,
    Number(page),
    Number(limit)
  );
  
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Messages retrieved successfully',
    data: result.data,
    meta: result.meta
  });
});

const markAsRead = catchAsync(async (req: Request, res: Response) => {
  const user = (req as any).user as IAuthUser;
  const { conversationId } = req.params;
  
  if(!user){
    throw new Error('User not found in request');
  }

  await ChatService.markMessagesAsRead(conversationId, user.userId as string, user.role);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Messages marked as read',
    data: {}
  });
});

const deleteMessage = catchAsync(async (req: Request, res: Response) => {
  const user = (req as any).user as IAuthUser;
  const { messageId } = req.params;
  const { deleteForBoth } = req.body;
  
  if(!user){
    throw new Error('User not found in request');
  }

  await ChatService.deleteMessage(messageId, user.userId as string, deleteForBoth);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Message deleted successfully',
    data: {}
  });
});

const editMessage = catchAsync(async (req: Request, res: Response) => {
  const user = (req as any).user as IAuthUser;
  const { messageId } = req.params;
  const { content } = req.body;
  
  if(!user){
    throw new ApiError(401, 'User not found in request');
  }

  const result = await ChatService.editMessage(messageId, user?.userId as string, content);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Message updated successfully',
    data: result
  });
});

export const ChatController = {
  getOrCreateConversation,
  getUserConversations,
  getConversationMessages,
  markAsRead,
  deleteMessage,
  editMessage
};