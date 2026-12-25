import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { GroupChatError, editGroupMessage, ensureGroupRooms, listMyGroupPlaces, openGroupRoom, pinGroupMessage, reactGroupMessage, removeGroupMessage, reportGroupMessage, sendGroupMessage, unpinGroupMessage } from '../services/community/group-chat.service';

export const groupChatRouter = Router();
const uid = (req: AuthenticatedRequest) => req.userId as string;
const fail = (res: any, error: unknown, fallback: string) => {
  if (error instanceof GroupChatError) return res.status(error.status).json({ error: error.message });
  return res.status(400).json({ error: error instanceof Error ? error.message : fallback });
};

groupChatRouter.get('/mine', requireAuth, async (req, res) => {
  try { return res.json({ places: await listMyGroupPlaces(uid(req)) }); }
  catch (error) { return fail(res, error, 'Unable to load chats'); }
});
groupChatRouter.get('/communities/:communityId/rooms', requireAuth, async (req, res) => {
  try { return res.json({ rooms: await ensureGroupRooms(req.params.communityId, uid(req)) }); }
  catch (error) { return fail(res, error, 'Unable to load chats'); }
});
groupChatRouter.get('/rooms/:roomId', requireAuth, async (req, res) => {
  try {
    const cursor = typeof req.query?.cursor === 'string' ? req.query.cursor : undefined;
    const limitRaw = typeof req.query?.limit === 'string' ? Number(req.query.limit) : undefined;
    const limit = Number.isFinite(limitRaw) ? limitRaw : undefined;
    return res.json(await openGroupRoom(req.params.roomId, uid(req), { cursor, limit }));
  }
  catch (error) { return fail(res, error, 'Unable to open chat'); }
});
groupChatRouter.post('/rooms/:roomId/messages', requireAuth, async (req, res) => {
  try { return res.status(201).json({ message: await sendGroupMessage(req.params.roomId, uid(req), req.body?.content, req.body?.replyToMessageId) }); }
  catch (error) { return fail(res, error, 'Unable to send'); }
});
groupChatRouter.post('/rooms/:roomId/messages/:messageId/react', requireAuth, async (req, res) => {
  try { return res.json(await reactGroupMessage(req.params.roomId, req.params.messageId, uid(req), req.body?.emoji)); }
  catch (error) { return fail(res, error, 'Unable to react'); }
});
// Backward-compatible alias used by older clients.
groupChatRouter.post('/rooms/:roomId/react', requireAuth, async (req, res) => {
  try { return res.json(await reactGroupMessage(req.params.roomId, String(req.body?.messageId ?? ''), uid(req), req.body?.emoji)); }
  catch (error) { return fail(res, error, 'Unable to react'); }
});
groupChatRouter.post('/rooms/:roomId/pin', requireAuth, async (req, res) => {
  try { return res.json(await pinGroupMessage(req.params.roomId, String(req.body?.messageId ?? ''), uid(req))); }
  catch (error) { return fail(res, error, 'Unable to pin'); }
});
groupChatRouter.delete('/rooms/:roomId/pin', requireAuth, async (req, res) => {
  try { return res.json(await unpinGroupMessage(req.params.roomId, uid(req), req.body?.messageId)); }
  catch (error) { return fail(res, error, 'Unable to unpin'); }
});
groupChatRouter.patch('/rooms/:roomId/messages/:messageId', requireAuth, async (req, res) => {
  try { return res.json(await editGroupMessage(req.params.roomId, req.params.messageId, uid(req), (req.body as { content?: unknown })?.content)); }
  catch (error) { return fail(res, error, 'Unable to edit the message'); }
});
groupChatRouter.delete('/rooms/:roomId/messages/:messageId', requireAuth, async (req, res) => {
  try { return res.json(await removeGroupMessage(req.params.roomId, req.params.messageId, uid(req))); }
  catch (error) { return fail(res, error, 'Unable to remove the message'); }
});
groupChatRouter.post('/rooms/:roomId/messages/:messageId/report', requireAuth, async (req, res) => {
  try { return res.json(await reportGroupMessage(req.params.roomId, req.params.messageId, uid(req), req.body?.reason)); }
  catch (error) { return fail(res, error, 'Unable to report the message'); }
});
