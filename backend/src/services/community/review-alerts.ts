import { config } from '../../config';
import { UserModel } from '../../models/user.model';
import { createNotification } from '../notification.service';
import { sendEmail, confirmationEmail } from '../../utils/email';

/**
 * Tell platform admins that something is waiting in the review queue: an in-app notification for
 * every active admin, plus an email to each. Best-effort — alerting admins must never block or
 * fail the submission itself, so everything here is wrapped and swallowed.
 */
export async function alertAdminsOfReview(input: { kind: 'community' | 'chapter'; name: string; detail: string }) {
  try {
    const admins = await UserModel.find({ role: 'ADMIN', status: 'ACTIVE', deletedAt: null }).select('_id fullName email').lean();
    if (!admins.length) return;
    const title = input.kind === 'community' ? `New community to review: ${input.name}` : `New chapter check: ${input.name}`;
    const reviewUrl = `${config.frontendUrl}/review`;
    for (const admin of admins) {
      void createNotification({ userId: admin._id.toString(), type: 'SYSTEM', title, body: input.detail, link: '/review' });
      if (admin.email) void sendEmail(admin.email, confirmationEmail(admin.fullName ?? 'there', title, input.detail, 'Open the review queue', reviewUrl)).catch(() => undefined);
    }
  } catch { /* alerting admins is best-effort and never blocks a submission */ }
}
