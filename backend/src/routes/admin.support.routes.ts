import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { ProductFeedbackModel } from '../models/product-feedback.model';
import { HelpVoteModel } from '../models/help-vote.model';
import { UserModel } from '../models/user.model';
import { recordAdminAction } from '../services/admin-audit.service';
import { categoryEmail, sendEmail } from '../utils/email';

/** The support inbox: help-center questions and site feedback, which admins answer by email or mark done. */
export const adminSupportRouter = Router();
const PAGE = 30;

adminSupportRouter.get('/', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    const status = String(req.query.status ?? 'open');
    const page = Math.max(1, Number(req.query.page) || 1);
    const filter = status === 'done' ? { status: 'DONE' } : status === 'all' ? {} : { status: { $ne: 'DONE' } };
    const [rows, total, open, votes] = await Promise.all([
      ProductFeedbackModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(),
      ProductFeedbackModel.countDocuments(filter),
      ProductFeedbackModel.countDocuments({ status: { $ne: 'DONE' } }),
      HelpVoteModel.find({ no: { $gt: 0 } }).sort({ no: -1 }).limit(10).lean(),
    ]);
    const ids = rows.map((r) => r.userId).filter(Boolean) as mongoose.Types.ObjectId[];
    const users = ids.length ? await UserModel.find({ _id: { $in: ids } }).select('fullName email').lean() : [];
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const items = rows.map((r) => {
      const u = r.userId ? byId.get(String(r.userId)) : undefined;
      return {
        id: String(r._id), kind: r.kind ?? 'FEEDBACK', topic: r.topic ?? '', status: r.status ?? 'OPEN',
        name: u?.fullName ?? '', email: u?.email ?? r.email ?? '', signedIn: Boolean(u),
        message: r.message, page: r.page, reply: r.reply ?? '', repliedAt: r.repliedAt ?? null, createdAt: r.createdAt,
      };
    });
    return res.json({ items, total, open, pages: Math.max(1, Math.ceil(total / PAGE)), page, votes: votes.map((v) => ({ key: v.key, yes: v.yes, no: v.no })) });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load the inbox' });
  }
});

async function load(id: string) {
  if (!mongoose.isValidObjectId(id)) return null;
  return ProductFeedbackModel.findById(id);
}

adminSupportRouter.post('/:id/reply', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    const item = await load(req.params.id);
    if (!item) return res.status(404).json({ error: 'Message not found' });
    const reply = String((req.body ?? {}).message ?? '').trim().slice(0, 4000);
    if (reply.length < 2) return res.status(400).json({ error: 'Write your reply first' });
    const user = item.userId ? await UserModel.findById(item.userId).select('fullName email').lean() : null;
    const to = user?.email || item.email;
    if (!to) return res.status(400).json({ error: 'There is no email to reply to. Mark it done instead.' });
    await sendEmail(to, categoryEmail('INFO', {
      name: user?.fullName,
      subject: item.kind === 'QUESTION' ? 'Your question to Kintriva' : 'About your feedback to Kintriva',
      heading: item.kind === 'QUESTION' ? 'An answer to your question' : 'Thanks for your feedback',
      message: reply,
      note: `You wrote: ${item.message.slice(0, 600)}`,
    }), undefined, { requireConfigured: true });
    item.reply = reply; item.status = 'DONE'; item.repliedAt = new Date(); item.repliedBy = new mongoose.Types.ObjectId(req.userId);
    await item.save();
    await recordAdminAction({ adminId: req.userId as string, action: 'SUPPORT_REPLIED', targetType: 'FEEDBACK', targetId: String(item._id) });
    return res.json({ ok: true });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to send the reply' });
  }
});

adminSupportRouter.post('/:id/status', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    const item = await load(req.params.id);
    if (!item) return res.status(404).json({ error: 'Message not found' });
    item.status = (req.body ?? {}).status === 'OPEN' ? 'OPEN' : 'DONE';
    await item.save();
    await recordAdminAction({ adminId: req.userId as string, action: item.status === 'DONE' ? 'SUPPORT_DONE' : 'SUPPORT_REOPENED', targetType: 'FEEDBACK', targetId: String(item._id) });
    return res.json({ ok: true, status: item.status });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to update' });
  }
});
