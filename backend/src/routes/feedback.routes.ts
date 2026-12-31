import { Router } from 'express';
import { optionalAuth, type AuthenticatedRequest } from '../middleware/auth';
import { makeRateLimit } from '../middleware/rate-limit';
import { ProductFeedbackModel } from '../models/product-feedback.model';
import { HelpVoteModel } from '../models/help-vote.model';
import { aiLimiter } from '../middleware/rate-limit';
import { askHelp } from '../services/help-ask.service';
import { authStore } from '../store/auth-store';
import { categoryEmail, sendEmail } from '../utils/email';
import { config } from '../config';

/** "Send feedback" from the website. Anyone can send it; signed-in people are linked to their account. */
export const feedbackRouter = Router();

const feedbackLimiter = makeRateLimit({ windowMs: 60 * 60_000, max: 10, keyBy: 'ip', message: 'Thanks! You have sent a lot of feedback this hour. Please try again later.' });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The topics the help center's "Still stuck?" form offers. */
export const HELP_TOPICS = ['Registering or my pass', 'Certificates', 'Events on another site', 'Communities', 'Running an event', 'My account', 'Something else'];
const voteLimiter = makeRateLimit({ windowMs: 60 * 60_000, max: 60, keyBy: 'ip', message: 'Thanks, that is plenty for now.' });

feedbackRouter.post('/', optionalAuth, feedbackLimiter, async (req: AuthenticatedRequest, res) => {
  const body = (req.body ?? {}) as { message?: unknown; page?: unknown; email?: unknown; kind?: unknown; topic?: unknown };
  const kind = body.kind === 'QUESTION' ? 'QUESTION' : 'FEEDBACK';
  const topic = kind === 'QUESTION' && HELP_TOPICS.includes(String(body.topic)) ? String(body.topic) : kind === 'QUESTION' ? 'Something else' : '';
  const message = String(body.message ?? '').trim().slice(0, 2000);
  const page = String(body.page ?? '').trim().slice(0, 300);
  const email = req.userId ? '' : String(body.email ?? '').trim().slice(0, 200);
  if (message.length < 3) return res.status(400).json({ error: 'Write a few words so we know what to fix.' });
  if (email && !EMAIL.test(email)) return res.status(400).json({ error: 'That email does not look right.' });

  try {
    const feedback = await ProductFeedbackModel.create({ userId: req.userId ?? null, email, message, page, kind, topic });
    // A copy to the team inbox when one is set, so nobody has to go looking.
    if (config.feedbackEmail) {
      const user = req.userId ? await authStore.getPublicUserById(req.userId).catch(() => null) : null;
      const from = user ? `${user.fullName} (${user.email})` : email || 'Someone not signed in, no email given';
      void sendEmail(config.feedbackEmail, categoryEmail('INFO', {
        subject: `${kind === 'QUESTION' ? 'Question' : 'Feedback'}: ${message.slice(0, 60)}${message.length > 60 ? '…' : ''}`,
        heading: kind === 'QUESTION' ? `New question: ${topic}` : 'New feedback from the website',
        message: [`From: ${from}`, page ? `Page: ${page}` : '', message].filter(Boolean).join('\n\n'),
      })).catch(() => undefined);
    }
    return res.status(201).json({ ok: true, id: String(feedback._id) });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to send feedback' });
  }
});

/** "Did this help?" on a help-center answer. Anonymous counts only; nothing about the person is kept. */
feedbackRouter.post('/help-vote', voteLimiter, async (req, res) => {
  const body = (req.body ?? {}) as { key?: unknown; helpful?: unknown };
  const key = String(body.key ?? '').trim();
  if (!/^[a-z0-9-]{1,80}$/.test(key) || typeof body.helpful !== 'boolean') return res.status(400).json({ error: 'Invalid vote' });
  try {
    await HelpVoteModel.updateOne({ key }, { $inc: body.helpful ? { yes: 1 } : { no: 1 } }, { upsert: true });
    return res.json({ ok: true });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to save' });
  }
});

/** Ask Kintriva: a short answer from the help answers, with the answers it used. */
feedbackRouter.post('/ask', aiLimiter, optionalAuth, async (req: AuthenticatedRequest, res) => {
  const question = String(((req.body ?? {}) as { question?: unknown }).question ?? '').trim().slice(0, 400);
  if (question.length < 3) return res.status(400).json({ error: 'Type your question first' });
  try {
    // Only the page address and a short step or tab label come with the question.
    const raw = ((req.body ?? {}) as { page?: { path?: unknown; hint?: unknown } }).page;
    const page = raw && typeof raw.path === 'string' && raw.path.startsWith('/')
      ? { path: raw.path.slice(0, 200), hint: typeof raw.hint === 'string' ? raw.hint.slice(0, 80) : '' }
      : undefined;
    // The last question and answer in this chat, so a follow-up makes sense.
    const prev = ((req.body ?? {}) as { previous?: { q?: unknown; a?: unknown } }).previous;
    const previous = prev && typeof prev.q === 'string' && typeof prev.a === 'string' ? { q: prev.q.slice(0, 400), a: prev.a.slice(0, 900) } : undefined;
    return res.json(await askHelp(question, page, req.userId, previous));
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to answer right now' });
  }
});
