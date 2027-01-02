import { sendEmail, categoryEmail, type EmailCategory, type EmailAttachment } from '../utils/email';
import { siteLink } from '../utils/site-link';
import { authStore } from '../store/auth-store';
import { config } from '../config';
import { EventModel } from '../models/event.model';
import { EventRegistrationModel } from '../models/event-registration.model';
import { EventBookmarkModel } from '../models/event-bookmark.model';
import { EventSpeakerModel } from '../models/event-speaker.model';
import { EventVolunteerModel } from '../models/event-volunteer.model';
import { EventPartnershipModel } from '../models/event-partnership.model';
import { EventFeedbackModel } from '../models/event-feedback.model';
import { CertificateModel } from '../models/certificate.model';
import { TicketPaymentModel } from '../models/ticket-payment.model';
import { MembershipModel } from '../models/membership.model';
import { createNotification } from './notification.service';
import { autoFinalizeAt } from './event/event-shared';

export type NotifiableEvent = {
  /** This attendee joins online: no door pass; they check in and join from the event page. */
  online?: boolean;
  whatToBring?: string;
  attendanceSource?: 'GUILDOS' | 'EXTERNAL';
  title: string;
  slug: string;
  startDate?: Date | null;
  venue?: string;
  meetingLink?: string;
  /** Attendee group chat resolved for THIS recipient (their section's group when they have one). */
  chatLink?: string;
  /** Official partner form (e.g. Microsoft's for MLSA events) the attendee must also complete. */
  partnerRegistrationUrl?: string;
  partnerRegistrationLabel?: string;
};

/** "Also complete the official Microsoft registration: <url>" — empty when the event has no partner form. */
function partnerRegLines(event: NotifiableEvent): string[] {
  if (!event.partnerRegistrationUrl) return [];
  const label = event.partnerRegistrationLabel ? `${event.partnerRegistrationLabel} ` : 'partner ';
  return [`One more step: the organizers also need you on the official ${label}registration form: ${event.partnerRegistrationUrl}`];
}

/** Resolve the group-chat link a specific attendee should get: their section's group first, else the event-wide one. */
export function attendeeChatLinkFor(
  event: { attendeeChatLink?: string; sections?: { key: string; chatLink?: string }[] },
  sectionKey?: string | null,
): string {
  const section = sectionKey ? (event.sections ?? []).find((s) => s.key === sectionKey) : undefined;
  return section?.chatLink || event.attendeeChatLink || '';
}

function eventUrl(slug: string) {
  return siteLink(`/events/${encodeURIComponent(slug)}`);
}

async function notify(
  userId: string,
  category: EmailCategory,
  subject: string,
  heading: string,
  lines: string[],
  event?: NotifiableEvent,
  attachments?: EmailAttachment[],
) {
  try {
    const user = await authStore.getPublicUserById(userId);
    if (!user?.email) return;
    await sendEmail(
      user.email,
      categoryEmail(category, {
        name: user.fullName,
        subject,
        heading,
        message: (event?.attendanceSource === 'EXTERNAL' ? [...lines.filter(line => !/check.?in|check.?out|QR pass|QR at the door/i.test(line)), `This event runs on ${event.partnerRegistrationLabel || 'a partner site'}, so there is no check-in or check-out on ${config.brandName}. Register there with the same email as your ${config.brandName} account: the organizer's attendance report is how this event reaches your profile.`] : lines).join('\n\n'),
        ...(event ? { ctaLabel: 'View event details', ctaUrl: eventUrl(event.slug) } : {}),
      }),
      attachments,
    );
  } catch (error) {
    console.warn('[Kintriva] notification failed:', error instanceof Error ? error.message : error);
  }
}

/** Nigeria-standard date-time for emails/bells (server may run in any timezone). */
function fmtWhen(d: Date): string {
  return d.toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
}

function whenWhere(event: NotifiableEvent) {
  const lines: string[] = [];
  lines.push(`When: ${event.startDate ? fmtWhen(new Date(event.startDate)) : 'TBA'}`);
  if (event.venue) lines.push(`Where: ${event.venue}`);
  if (event.whatToBring) lines.push(`What to bring: ${event.whatToBring}`);
  // The meeting link is NOT emailed — online attendees unlock it by checking in
  // on the event page once the event is live (keeps attendance honest).
  if (event.meetingLink) lines.push('Online: tap “Check in and join” on the event page. It opens 15 minutes before the start and checks you in as it takes you into the call. After the end time, check out on the same page so the event counts');
  // The group chat IS emailed — every recipient of a whenWhere() notification holds a confirmed spot.
  if (event.chatLink) lines.push(`Join the attendee group chat: ${event.chatLink}`);
  return lines;
}

export function notifyRegistrationPending(userId: string, event: NotifiableEvent, status: 'WAITLISTED' | 'PENDING_APPROVAL') {
  const waiting = status === 'WAITLISTED';
  const title = waiting ? `You're on the waitlist: ${event.title}` : `Your request was received: ${event.title}`;
  const body = waiting ? 'Your place is not confirmed. We will notify you if an eligible place opens.' : 'Your place is not confirmed. The organizer needs to approve your request.';
  void createNotification({ userId, type: 'SYSTEM', title, body, link: `/events/${event.slug}` });
  void notify(userId, 'CONFIRMATION', title, waiting ? 'You are on the waitlist' : 'Waiting for organizer approval', [body, 'A QR pass becomes available after your place is confirmed. You can leave the queue from the event page.'], event);
}

export function notifyRegistrationConfirmed(userId: string, event: NotifiableEvent) {
  void createNotification({ userId, type: 'SYSTEM', title: `You're registered: ${event.title}`, body: event.online ? 'Join from the event page: Check in and join opens 15 minutes before it starts.' : 'Your pass is ready. Show it at the door to check in.', link: `/events/${event.slug}` });
  void notify(
    userId,
    'CONFIRMATION',
    `You're registered: ${event.title}`,
    'Registration confirmed',
    [
      `You are successfully registered for ${event.title}.`,
      ...whenWhere(event),
      ...partnerRegLines(event),
      event.online ? 'You’ll join from the event page: press Check in and join from 15 minutes before it starts, and Check out there after it ends.' : 'Your QR pass and the organizer’s attendance instructions are on the event page.',
      'Certificates are available only when offered by the organizer and the attendance requirements are met.',
    ],
    event,
  );
}

/** A spot opened up and the first person on the waitlist got it — bell + email so they actually show up. */
export function notifyWaitlistPromoted(userId: string, event: NotifiableEvent) {
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: `You're in! A spot opened up for ${event.title}`,
    body: 'You have been moved off the waitlist. Your registration is confirmed.',
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'CONGRATS',
    `You're off the waitlist: ${event.title}`,
    'A spot opened up. You are confirmed',
    [
      `A place became available at ${event.title}, and you were next in the eligible queue. Your registration is now confirmed.`,
      ...whenWhere(event),
      ...partnerRegLines(event),
      'Your QR pass is on the event page. Follow the organizer’s attendance instructions; certificates are available only when offered and attendance requirements are met.',
    ],
    event,
  );
}

/** Someone handed their ticket over — the new holder gets the good news + their own QR pointer. */
export function notifyTicketTransferred(userId: string, event: NotifiableEvent, fromName: string) {
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: `${fromName} transferred you a ticket: ${event.title}`,
    body: 'The ticket is now yours. Your personal QR pass is on the event page.',
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'CONGRATS',
    `A ticket to ${event.title} is now yours`,
    'Ticket transferred to you',
    [
      `${fromName} transferred their ticket for ${event.title} to you.`,
      ...whenWhere(event),
      'Your personal QR pass is on the event page. Show it at the door to check in.',
    ],
    event,
  );
}

/** Ticket confirmation: bell + branded email — a payment receipt for paid orders, a plain "you're in" for free ones. */
export function notifyTicketPurchased(
  userId: string,
  event: NotifiableEvent,
  payment: { totalNgn: number; ticketNgn: number; feeNgn: number; reference: string; quantity?: number; passCode?: string },
  ticketPng?: Buffer | null,
) {
  const qty = payment.quantity ?? 1;
  // Free orders (free tier / 100% promo) must never read like a ₦0 card charge.
  const free = payment.totalNgn <= 0;
  const gateCode = payment.passCode ? `${payment.passCode.slice(0, 3)}-${payment.passCode.slice(3)}` : '';
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: free
      ? `Free ticket${qty > 1 ? `s (${qty})` : ''} confirmed: ${event.title}`
      : `Ticket${qty > 1 ? `s (${qty})` : ''} confirmed: ${event.title} (₦${payment.totalNgn.toLocaleString()})`,
    body: `${free ? 'No payment was needed.' : `Payment reference ${payment.reference}.`} Your QR pass is on the event page.${qty > 1 ? ' Share the extra ticket links with your guests from the event page.' : ''}`,
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'CONFIRMATION',
    `Your ticket${qty > 1 ? 's' : ''}: ${event.title}`,
    free ? 'You’re in! Your free ticket is confirmed' : 'Payment received. You have a ticket',
    [
      free
        ? `Your free ticket${qty > 1 ? `s (×${qty})` : ''} for ${event.title} ${qty > 1 ? 'are' : 'is'} confirmed. There was nothing to pay.`
        : `Thanks for your purchase! Your payment of ₦${payment.totalNgn.toLocaleString()} (₦${payment.ticketNgn.toLocaleString()} ticket${qty > 1 ? `s ×${qty}` : ''} + ₦${payment.feeNgn.toLocaleString()} processing fee) for ${event.title} was successful.`,
      `${free ? 'Order' : 'Payment'} reference: ${payment.reference}`,
      ...(gateCode ? [`Gate code: ${gateCode}. If QR scanning fails at the door, give the crew this code.`] : []),
      ...(qty > 1 ? [`You have ${qty} tickets. Your guests' claim links are on the event page. Each guest gets their own QR pass when they claim.`] : []),
      ...whenWhere(event),
      ticketPng
        ? 'Your ticket is attached. Show the QR at the door to check in.'
        : 'Your QR pass is on the event page. Show it at the door to check in, or download your designed ticket there.',
    ],
    event,
    ticketPng ? [{ filename: `ticket-${event.slug}.png`, content: ticketPng, contentType: 'image/png' }] : undefined,
  );
}

/** The event was cancelled — free registrants (no payment involved) get told why. */
export function notifyEventCancelled(userId: string, event: { title: string; slug: string }, reason: string) {
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: `Event cancelled: ${event.title}`,
    body: reason,
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'WARNING',
    `Event cancelled: ${event.title}`,
    'This event has been cancelled',
    [
      `${event.title} has been cancelled and your registration is no longer valid.`,
      `Reason: ${reason}`,
      'We apologise for the inconvenience.',
    ],
    { title: event.title, slug: event.slug },
  );
}

/** One or more days of a multi-day event were cancelled — planned attendees get told why. */
export function notifyEventDayCancelled(userId: string, event: { title: string; slug: string }, days: number[], reason: string) {
  const label = days.length === 1 ? `Day ${days[0]}` : `Days ${days.join(' & ')}`;
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: `${label} of ${event.title} cancelled`,
    body: reason,
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'WARNING',
    `${label} of ${event.title} has been cancelled`,
    `${label} is not going ahead`,
    [
      `The organizers have cancelled ${label.toLowerCase()} of ${event.title}.`,
      `Reason: ${reason}`,
      'The rest of the programme still runs as scheduled. Your pass remains valid for the other days.',
    ],
    { title: event.title, slug: event.slug },
  );
}

/** A speaker was billed on a day that just got cancelled — tell them their session is off. */
export function notifySpeakerDayCancelled(userId: string, event: { title: string; slug: string }, days: number[], reason: string) {
  const label = days.length === 1 ? `Day ${days[0]}` : `Days ${days.join(' & ')}`;
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: `Your speaking day at ${event.title} was cancelled`,
    body: reason,
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'WARNING',
    `${label} of ${event.title} has been cancelled`,
    'A day you were speaking on is not going ahead',
    [
      `The organizers have cancelled ${label.toLowerCase()} of ${event.title}, which you were scheduled to speak on.`,
      `Reason: ${reason}`,
      'The rest of the programme still runs as scheduled. Reach out to the organizers if you need to rearrange your session.',
    ],
    { title: event.title, slug: event.slug },
  );
}

/**
 * Part of the buyer's ticket days got cancelled — a proportional slice of the ticket
 * price is coming back, and the ticket stays valid for the remaining day(s).
 */
export function notifyTicketPartiallyRefunded(
  userId: string,
  event: { title: string; slug: string },
  refund: { amountNgn: number; days: number[]; queued: boolean; reason: string },
) {
  const label = refund.days.length === 1 ? `Day ${refund.days[0]}` : `Days ${refund.days.join(' & ')}`;
  const title = refund.queued
    ? `Partial refund on its way: ${event.title}`
    : `Partial refund issued: ${event.title} (₦${refund.amountNgn.toLocaleString()})`;
  void createNotification({
    userId,
    type: 'SYSTEM',
    title,
    body: refund.queued
      ? `${label} was cancelled. Your ₦${refund.amountNgn.toLocaleString()} refund is being processed manually and will reach you shortly. Your ticket remains valid for the other days.`
      : `${label} was cancelled and ₦${refund.amountNgn.toLocaleString()} of your ticket has been refunded. Your ticket remains valid for the other days.`,
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'WARNING',
    `${label} of ${event.title} cancelled: partial refund`,
    'Part of your ticket has been refunded',
    [
      `The organizers have cancelled ${label.toLowerCase()} of ${event.title}, which your ticket covered.`,
      `Reason: ${refund.reason}`,
      refund.queued
        ? `A partial refund of ₦${refund.amountNgn.toLocaleString()} is being processed manually and will reach you shortly.`
        : `A partial refund of ₦${refund.amountNgn.toLocaleString()} has been issued. It should reach your account within a few days, depending on your bank.`,
      'Your ticket remains valid for the remaining day(s). No action needed.',
    ],
    { title: event.title, slug: event.slug },
  );
}

/** The event was cancelled and the buyer's money is coming back (or queued for manual settlement). */
export function notifyTicketRefunded(
  userId: string,
  event: { title: string; slug: string },
  refund: { amountNgn: number; queued: boolean; reason: string },
) {
  const title = refund.queued
    ? `Refund on its way: ${event.title}`
    : `Refund issued: ${event.title} (₦${refund.amountNgn.toLocaleString()})`;
  void createNotification({
    userId,
    type: 'SYSTEM',
    title,
    body: refund.queued
      ? 'The event was cancelled. Your refund is being processed manually and will reach you shortly.'
      : 'The event was cancelled and your payment has been refunded. It should reach your account within a few days, depending on your bank.',
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'WARNING',
    `Event cancelled: ${event.title}`,
    'Your ticket has been refunded',
    [
      `${event.title} was cancelled (${refund.reason}). Your ticket is no longer valid.`,
      refund.queued
        ? `Your refund of ₦${refund.amountNgn.toLocaleString()} is being processed manually and will be sent to you shortly.`
        : `Your payment of ₦${refund.amountNgn.toLocaleString()} has been refunded. Card refunds can take 3–15 days to appear; bank transfers are usually back within 24 hours.`,
      'We apologise for the inconvenience.',
    ],
    { title: event.title, slug: event.slug },
  );
}

/** Guest claimed a group-buy ticket: confirmation with THEIR ticket PNG attached. */
export function notifyTicketClaimed(userId: string, event: NotifiableEvent, ticketPng?: Buffer | null) {
  void notify(
    userId,
    'CONFIRMATION',
    `Your ticket: ${event.title}`,
    'Ticket claimed. You’re in!',
    [
      `A ticket for ${event.title} is now yours.`,
      ...whenWhere(event),
      ...partnerRegLines(event),
      ticketPng
        ? 'Your personal ticket is attached. Show the QR at the door to check in.'
        : 'Your QR pass is on the event page. Show it at the door to check in.',
    ],
    event,
    ticketPng ? [{ filename: `ticket-${event.slug}.png`, content: ticketPng, contentType: 'image/png' }] : undefined,
  );
}

/** Heads-up to the event creator that a ticket was sold (bell only — no email spam on busy sales days). */
export function notifyTicketSold(organizerId: string, event: NotifiableEvent, sale: { ticketNgn: number; buyerName: string }) {
  void createNotification({
    userId: organizerId,
    type: 'SYSTEM',
    title: `Ticket sold: ${event.title} (₦${sale.ticketNgn.toLocaleString()})`,
    body: `${sale.buyerName} bought a ticket. See your earnings in the Wallet.`,
    link: `/dashboard/wallet`,
  });
}

export function notifyRegistrationApproved(userId: string, event: NotifiableEvent) {
  void notify(
    userId,
    'CONGRATS',
    `Registration approved: ${event.title}`,
    'Registration approved',
    [`Your registration for ${event.title} has been approved.`, ...whenWhere(event), ...partnerRegLines(event)],
    event,
  );
}

export function notifyRegistrationRejected(userId: string, event: NotifiableEvent) {
  void notify(
    userId,
    'WARNING',
    `Registration update: ${event.title}`,
    'Registration not approved',
    [`Unfortunately your registration for ${event.title} was not approved.`],
    event,
  );
}

/** The organizers cancelled this person's (free) registration — they hear why immediately. */
export function notifyRegistrationCancelledByOrganizer(userId: string, event: { title: string; slug: string }, reason: string) {
  void createNotification({
    userId,
    type: 'SYSTEM',
    title: `Registration cancelled: ${event.title}`,
    body: reason,
    link: `/events/${event.slug}`,
  });
  void notify(
    userId,
    'WARNING',
    `Registration cancelled: ${event.title}`,
    'The organizers cancelled your registration',
    [
      `Your registration for ${event.title} was cancelled by the organizers.`,
      `Reason: ${reason}`,
      'If you believe this was a mistake, you can contact the organizers through the event page.',
    ],
    { title: event.title, slug: event.slug },
  );
}

export async function notifyVenueChanged(eventId: string, event: NotifiableEvent) {
  const registrations = await EventRegistrationModel.find({
    eventId,
    status: { $in: ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN'] },
  })
    .select('userId')
    .lean();

  await Promise.all(
    registrations.map(async (registration) => {
      const userId = registration.userId.toString();
      // Bell + realtime push, alongside the email.
      await createNotification({
        userId,
        type: 'SYSTEM',
        title: `Venue updated: ${event.title}`,
        body: event.venue ? `New location: ${event.venue}` : 'The location has changed. See the event page for details.',
        link: `/events/${event.slug}`,
      }).catch(() => undefined);
      await notify(
        userId,
        'WARNING',
        `Venue updated: ${event.title}`,
        'Event location changed',
        [`The location for ${event.title} has been updated.`, ...whenWhere(event)],
        event,
      );
    }),
  );
}

/** Registration just opened on an announced event — tell everyone who anticipated it. */
export async function notifyRegistrationOpened(eventId: string, event: NotifiableEvent) {
  const bookmarks = await EventBookmarkModel.find({ eventId }).select('userId').lean();
  const when = event.startDate
    ? new Date(event.startDate).toLocaleString('en-NG', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })
    : 'soon';

  await Promise.all(
    bookmarks.map(async (b) => {
      const userId = b.userId.toString();
      await createNotification({
        userId,
        type: 'SYSTEM',
        title: `Registration is open: ${event.title}`,
        body: `The event you anticipated starts ${when}. Grab your spot before it fills up.`,
        link: `/events/${event.slug}`,
      }).catch(() => undefined);
      await notify(
        userId,
        'CONFIRMATION',
        `Registration is open: ${event.title}`,
        'The event you anticipated is ready',
        [`Registration just opened for ${event.title}.`, 'You saved this event. Register now before spots run out.', ...whenWhere(event)],
        event,
      );
    }),
  );
}

/** The event was postponed — registrations stay valid; a new date is coming. */
export async function notifyEventPostponed(eventId: string, event: NotifiableEvent, note = '') {
  const registrations = await EventRegistrationModel.find({
    eventId,
    status: { $in: ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN'] },
  })
    .select('userId')
    .lean();

  await Promise.all(
    registrations.map(async (registration) => {
      const userId = registration.userId.toString();
      await createNotification({
        userId,
        type: 'SYSTEM',
        title: `Postponed: ${event.title}`,
        body: note || 'The event is postponed. A new date will be announced, and your registration stays valid.',
        link: `/events/${event.slug}`,
      }).catch(() => undefined);
      await notify(
        userId,
        'WARNING',
        `Postponed: ${event.title}`,
        'Event postponed: new date coming',
        [
          `${event.title} has been postponed by the organizers.`,
          note ? `Organizer's note: ${note}` : '',
          'Your registration and any ticket remain valid. We’ll notify you as soon as the new date is announced.',
        ].filter(Boolean),
        event,
      );
    }),
  );
}

/** The event's date/time moved — every active registrant gets a bell + email (venue-change parallel). */
export async function notifyDateChanged(eventId: string, event: NotifiableEvent) {
  const registrations = await EventRegistrationModel.find({
    eventId,
    status: { $in: ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN'] },
  })
    .select('userId')
    .lean();

  const when = event.startDate
    ? new Date(event.startDate).toLocaleString('en-NG', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })
    : 'a new date (see the event page)';

  await Promise.all(
    registrations.map(async (registration) => {
      const userId = registration.userId.toString();
      await createNotification({
        userId,
        type: 'SYSTEM',
        title: `New date: ${event.title}`,
        body: `The event now starts ${when}.`,
        link: `/events/${event.slug}`,
      }).catch(() => undefined);
      await notify(
        userId,
        'WARNING',
        `Date changed: ${event.title}`,
        'Event schedule changed',
        [`${event.title} has moved. It now starts ${when}.`, 'Your registration and pass remain valid for the new date.', ...whenWhere(event)],
        event,
      );
    }),
  );

  // Anticipators too: people who SAVED the event but never registered still want
  // to hear the new date — that interest is exactly what the bookmark captured.
  const registrantIds = new Set(registrations.map((r) => r.userId.toString()));
  const bookmarks = await EventBookmarkModel.find({ eventId }).select('userId').lean();
  await Promise.all(
    bookmarks
      .filter((b) => !registrantIds.has(b.userId.toString()))
      .map((b) =>
        createNotification({
          userId: b.userId.toString(),
          type: 'SYSTEM',
          title: `New date: ${event.title}`,
          body: `An event you saved now starts ${when}. Register before it fills up.`,
          link: `/events/${event.slug}`,
        }).catch(() => undefined),
      ),
  );
}

/**
 * Anticipation nudge: people who saved an event but never registered get one
 * reminder when it starts within 48 hours. Runs from the server scheduler;
 * `anticipatorsRemindedAt` dedupes it to once per event.
 */
export async function remindAnticipators(now = new Date()) {
  const events = await EventModel.find({
    deletedAt: null,
    status: 'PUBLISHED',
    anticipatorsRemindedAt: null,
    startDate: { $gt: now, $lt: new Date(now.getTime() + 48 * 60 * 60 * 1000) },
  })
    .select('title slug startDate venue meetingLink')
    .limit(50)
    .lean();

  for (const event of events) {
    const [bookmarks, registrations] = await Promise.all([
      EventBookmarkModel.find({ eventId: event._id }).select('userId').lean(),
      EventRegistrationModel.find({ eventId: event._id, status: { $nin: ['CANCELLED', 'REJECTED'] } }).select('userId').lean(),
    ]);
    const registered = new Set(registrations.map((r) => r.userId.toString()));
    const when = event.startDate
      ? new Date(event.startDate).toLocaleString('en-NG', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })
      : 'soon';
    await Promise.all(
      bookmarks
        .filter((b) => !registered.has(b.userId.toString()))
        .map((b) =>
          createNotification({
            userId: b.userId.toString(),
            type: 'SYSTEM',
            title: `Starts ${when}: ${event.title}`,
            body: 'You saved this event. It starts soon and you haven’t registered yet.',
            link: `/events/${event.slug}`,
          }).catch(() => undefined),
        ),
    );
    await EventModel.updateOne({ _id: event._id }, { anticipatorsRemindedAt: new Date() });
  }
}

/**
 * The event was cancelled — tell the TEAM, not just the audience: speakers with linked
 * accounts, volunteers, and the leadership (VP+) of accepted co-host communities.
 * Pending co-host invites are deleted (a dead event must not keep collecting partners).
 * Best-effort per person; deduped so someone who is both speaker and volunteer hears once.
 */
export async function notifyEventTeamCancelled(eventId: string, event: { title: string; slug: string }, reason: string) {
  const [speakers, volunteers, partnerships] = await Promise.all([
    EventSpeakerModel.find({ eventId, userId: { $ne: null } }).select('userId').lean(),
    EventVolunteerModel.find({ eventId }).select('userId').lean(),
    EventPartnershipModel.find({ eventId, status: { $in: ['ACCEPTED', 'PENDING'] } }).select('communityId status').lean(),
  ]);

  const teamIds = new Set<string>();
  for (const s of speakers) if (s.userId) teamIds.add(s.userId.toString());
  for (const v of volunteers) teamIds.add(v.userId.toString());

  // Co-host leadership (VP+) of every accepted or still-pending partner community.
  const partnerCommunityIds = partnerships.map((p) => p.communityId);
  if (partnerCommunityIds.length) {
    const leaders = await MembershipModel.find({
      communityId: { $in: partnerCommunityIds },
      role: { $in: ['VICE_PRESIDENT', 'PRESIDENT', 'FOUNDER'] },
      status: 'ACTIVE',
    })
      .select('userId')
      .lean();
    for (const l of leaders) teamIds.add(l.userId.toString());
  }

  // A dead event must not keep an open co-host invitation dangling.
  await EventPartnershipModel.deleteMany({ eventId, status: 'PENDING' }).catch(() => undefined);

  await Promise.all(
    [...teamIds].map(async (userId) => {
      await createNotification({
        userId,
        type: 'SYSTEM',
        title: `Event cancelled: ${event.title}`,
        body: reason,
        link: `/events/${event.slug}`,
      }).catch(() => undefined);
      await notify(
        userId,
        'WARNING',
        `Event cancelled: ${event.title}`,
        'An event you are part of has been cancelled',
        [
          `${event.title}, which you were involved in as a speaker, volunteer, or co-host, has been cancelled.`,
          `Reason: ${reason}`,
          'No further action is needed from you.',
        ],
        { title: event.title, slug: event.slug },
      );
    }),
  );

  return { teamNotified: teamIds.size };
}

// Sends a one-time reminder to active registrants for events starting within the window.
export async function sendDueEventReminders(windowMs = config.eventReminderWindowMs) {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + windowMs);

  const events = await EventModel.find({
    deletedAt: null,
    status: { $in: ['PUBLISHED', 'CHECK_IN'] },
    reminderSentAt: null,
    startDate: { $ne: null, $gte: now, $lte: windowEnd },
  });

  let sent = 0;
  for (const event of events) {
    const registrations = await EventRegistrationModel.find({
      eventId: event._id,
      status: { $in: ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN'] },
    })
      .select('userId status')
      .lean();

    const payload: NotifiableEvent = {
      title: event.title,
      slug: event.slug,
      startDate: event.startDate,
      venue: event.venue,
      meetingLink: event.meetingLink, attendanceSource: event.attendanceSource,
    };

    await Promise.all(
      registrations.map(async (registration) => {
        const userId = registration.userId.toString();
        const waitlisted = (registration as { status?: string }).status === 'WAITLISTED';
        // Bell + realtime push, alongside the email.
        await createNotification({
          userId,
          type: 'SYSTEM',
          title: waitlisted ? `${event.title} starts soon · you're on the waitlist` : `${event.title} starts soon`,
          body: event.startDate ? `Starts ${fmtWhen(new Date(event.startDate))}${event.venue ? ` · ${event.venue}` : ''}` : '',
          link: `/events/${event.slug}`,
        }).catch(() => undefined);
        await notify(
          userId,
          'INFO',
          `Reminder: ${event.title}`,
          'Your event is coming up',
          waitlisted
            ? [
              `${event.title} is starting soon, and you're still on the waitlist.`,
              ...whenWhere(payload),
              'If a place opens up, you\'ll get an alert straight away. Until then, your place isn\'t confirmed.',
            ]
            : [
              `This is a reminder that ${event.title} is starting soon.`,
              ...whenWhere(payload),
              event.certificateEnabled
                ? 'Check in when you arrive and check out at the end to get your stamp and certificate.'
                : 'Check in when you arrive and check out at the end to get your stamp.',
              'Can\'t make it? Cancel on the event page so someone on the waitlist gets your place.',
            ],
          payload,
        );
      }),
    );

    event.reminderSentAt = new Date();
    await event.save();
    sent += 1;
  }

  sent += await sendDueDayReminders(now, windowEnd);
  sent += await sendFinalReminders(now);
  sent += await sendDoorsOpenNudges(now);
  sent += await sendCheckoutNudges(now);

  return sent;
}

/**
 * Virtual/hybrid "doors open" nudge: online check-in unlocks 15 minutes before
 * start (and needs the organizer to have opened check-in). The moment both are
 * true, ping online registrants who haven't checked in yet — one tap on the
 * event page checks them in and opens the meeting. Fires once per event
 * (doorsOpenNudgeSentAt, claimed atomically), from the reminder sweep AND from
 * the organizer's flip to CHECK_IN — whichever lands inside the window first.
 */
export async function sendDoorsOpenNudges(now = new Date()) {
  const events = await EventModel.find({
    deletedAt: null,
    status: 'CHECK_IN',
    mode: { $in: ['VIRTUAL', 'HYBRID'] },
    meetingLink: { $nin: [null, ''] },
    doorsOpenNudgeSentAt: null,
    attendanceSource: { $ne: 'EXTERNAL' },
    // The 15-min gate has opened, and the event hasn't been running for over an hour.
    startDate: { $ne: null, $gte: new Date(now.getTime() - 60 * 60_000), $lte: new Date(now.getTime() + 15 * 60_000) },
  });

  let sent = 0;
  for (const event of events) {
    // Atomic claim so the sweep and the status-flip trigger never double-send.
    const claimed = await EventModel.findOneAndUpdate(
      { _id: event._id, doorsOpenNudgeSentAt: null },
      { $set: { doorsOpenNudgeSentAt: new Date() } },
    ).lean();
    if (!claimed) continue;

    const filter: Record<string, unknown> = {
      eventId: event._id,
      status: 'CONFIRMED', // not yet checked in
    };
    if (event.mode === 'HYBRID') filter.attendanceMode = { $ne: 'PHYSICAL' };
    const registrations = await EventRegistrationModel.find(filter).select('userId').lean();

    // Bell + realtime push only — the 1-hour last-call email already went out.
    await Promise.all(
      registrations.map((registration) =>
        createNotification({
          userId: registration.userId.toString(),
          type: 'SYSTEM',
          title: `Doors open: ${event.title}`,
          body: 'Check in on the event page to unlock the meeting link and join.',
          link: `/events/${event.slug}`,
        }).catch(() => undefined),
      ),
    );
    sent += 1;
  }
  return sent;
}

/**
 * Online "event ended" nudge. People leave a video call without coming back to
 * tap Check out, and anyone still checked in when attendance is finalized gets
 * partial attendance (no certificate). Once the scheduled end has passed, ping
 * online attendees who are still checked in. Fires once per event, before the
 * auto-finalize grace period runs out.
 */
export async function sendCheckoutNudges(now = new Date()) {
  const events = await EventModel.find({
    deletedAt: null,
    status: { $in: ['CHECK_IN', 'CHECK_OUT'] },
    mode: { $in: ['VIRTUAL', 'HYBRID'] },
    checkoutNudgeSentAt: null,
    attendanceSource: { $ne: 'EXTERNAL' },
    attendanceFinalizedAt: null,
    endDate: { $ne: null, $lte: now, $gte: new Date(now.getTime() - config.eventFinalizeGraceMs) },
  });

  let sent = 0;
  for (const event of events) {
    const claimed = await EventModel.findOneAndUpdate(
      { _id: event._id, checkoutNudgeSentAt: null },
      { $set: { checkoutNudgeSentAt: new Date() } },
    ).lean();
    if (!claimed) continue;

    const filter: Record<string, unknown> = { eventId: event._id, status: 'CHECKED_IN' };
    if (event.mode === 'HYBRID') filter.attendanceMode = { $ne: 'PHYSICAL' };
    const registrations = await EventRegistrationModel.find(filter).select('userId').lean();
    await Promise.all(
      registrations.map((registration) =>
        createNotification({
          userId: registration.userId.toString(),
          type: 'SYSTEM',
          title: `${event.title} has ended. Check out now`,
          body: event.certificateEnabled
            ? 'Tap Check out on the event page to complete your attendance and get your certificate.'
            : 'Tap Check out on the event page to complete your attendance.',
          link: `/events/${event.slug}`,
        }).catch(() => undefined),
      ),
    );
    sent += 1;
  }
  return sent;
}

/**
 * When an event ends, tell its organizers there is a window to review attendance before it is
 * finalized automatically. Sent once per event, to whoever created it and the community's Owner.
 */
export async function notifyOrganizersToReviewAttendance(now = new Date()) {
  const events = await EventModel.find({
    deletedAt: null,
    status: { $in: ['PUBLISHED', 'CHECK_IN', 'CHECK_OUT'] },
    attendanceSource: { $ne: 'EXTERNAL' },
    attendanceFinalizedAt: null,
    finalizeReminderSentAt: null,
    // Only events that ended within the grace period: older ones are about to be finalized anyway.
    endDate: { $ne: null, $lte: now, $gt: new Date(now.getTime() - config.eventFinalizeGraceMs) },
  }).select('_id title slug communityId createdBy endDate attendanceFinalizedAt attendanceSource status').lean();

  let sent = 0;
  for (const event of events) {
    const claimed = await EventModel.findOneAndUpdate({ _id: event._id, finalizeReminderSentAt: null }, { $set: { finalizeReminderSentAt: now } }).lean();
    if (!claimed) continue;
    const owner = await MembershipModel.findOne({ communityId: event.communityId, role: 'FOUNDER', status: 'ACTIVE' }).select('userId').lean();
    const recipients = [...new Set([event.createdBy, owner?.userId].filter(Boolean).map(String))];
    const at = autoFinalizeAt(event as never);
    if (!at || !recipients.length) continue;
    const text = `Review attendance for ${event.title}. It will be finalized automatically on ${fmtWhen(at)}.`;
    for (const userId of recipients) {
      await createNotification({
        userId, type: 'SYSTEM', title: `Review attendance for ${event.title}`,
        body: `It will be finalized automatically on ${fmtWhen(at)}.`, link: `/events/${event.slug}/manage`,
        deliveryKey: `finalize-reminder:${String(event._id)}:${userId}`,
      }).catch(() => undefined);
      await notify(userId, 'INFO', `Review attendance for ${event.title}`, 'Your event has ended', [
        text,
        'Until then you can correct missing check-outs; every correction is recorded with your reason. Once attendance is finalized, stamps and certificates go out and attendance can no longer be changed.',
        'Finalize it yourself as soon as it is right, and attendees get their stamps straight away.',
      ], { title: event.title, slug: event.slug } as NotifiableEvent);
    }
    sent += 1;
  }
  return sent;
}

/** "Starting in less than an hour" window for the last-call nudge. */
const FINAL_REMINDER_WINDOW_MS = 60 * 60_000;

/** Shared last-call blast: bell + short email to active registrants. */
async function sendLastCall(
  event: { _id: unknown; title: string; slug: string; venue: string; meetingLink: string; attendanceSource?: 'GUILDOS' | 'EXTERNAL' },
  startsAt: Date,
  options: { dayNumber?: number; venue?: string; plannedDaysFilter?: number } = {},
) {
  const registrations = await EventRegistrationModel.find({
    eventId: event._id,
    status: { $in: ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN', 'CHECKED_OUT'] },
    ...(options.plannedDaysFilter ? { $or: [{ plannedDays: { $size: 0 } }, { plannedDays: options.plannedDaysFilter }] } : {}),
  })
    .select('userId')
    .lean();

  const what = options.dayNumber ? `Day ${options.dayNumber} of ${event.title}` : event.title;
  const venue = options.venue || event.venue;
  const payload: NotifiableEvent = { title: event.title, slug: event.slug, startDate: startsAt, venue, meetingLink: event.meetingLink, attendanceSource: event.attendanceSource };
  await Promise.all(
    registrations.map(async (registration) => {
      const userId = registration.userId.toString();
      await createNotification({
        userId,
        type: 'SYSTEM',
        title: `${what} starts in less than an hour`,
        body: [startsAt.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }), venue].filter(Boolean).join(' · '),
        link: `/events/${event.slug}`,
      }).catch(() => undefined);
      await notify(
        userId,
        'INFO',
        `Starting soon: ${what}`,
        `${what} starts in less than an hour`,
        [`${what} is about to begin. Head over and check in when you arrive.`, ...whenWhere(payload)],
        payload,
      );
    }),
  );
}

/**
 * Last-call nudges (~1 hour before): the event start, and each agenda day of a
 * multi-day event. Skipped when the day-before reminder just went out (avoids
 * a double ping for events created at the last minute).
 */
async function sendFinalReminders(now: Date) {
  const windowEnd = new Date(now.getTime() + FINAL_REMINDER_WINDOW_MS);
  let sent = 0;

  // Event start (covers single-day events and Day 1 of multi-day ones).
  const starting = await EventModel.find({
    deletedAt: null,
    status: { $in: ['PUBLISHED', 'CHECK_IN'] },
    finalReminderSentAt: null,
    startDate: { $ne: null, $gte: now, $lte: windowEnd },
  });
  for (const event of starting) {
    const dayBeforeAge = event.reminderSentAt ? now.getTime() - new Date(event.reminderSentAt).getTime() : Infinity;
    if (dayBeforeAge < 30 * 60_000) continue; // the 24h reminder just went out — don't double-ping
    await sendLastCall(event, new Date(event.startDate as Date));
    event.finalReminderSentAt = new Date();
    await event.save();
    sent += 1;
  }

  // Multi-day: each later agenda day gets its own last call.
  const multiDay = await EventModel.find({
    deletedAt: null,
    status: { $in: ['PUBLISHED', 'CHECK_IN', 'CHECK_OUT'] },
    'days.1': { $exists: true },
  });
  for (const event of multiDay) {
    let stamped = false;
    for (let index = 1; index < (event.days ?? []).length; index += 1) {
      const day = event.days[index];
      const marker = `d${index + 1}-final`;
      if (!day.date || event.dayRemindersSent.includes(marker)) continue;
      const timeMatch = day.startTime ? /^(\d{2}):(\d{2})$/.exec(day.startTime) : null;
      const startsAt = new Date(new Date(day.date).getTime() + (timeMatch ? Number(timeMatch[1]) * 3600_000 + Number(timeMatch[2]) * 60_000 : 0));
      if (startsAt < now || startsAt > windowEnd) continue;
      await sendLastCall(event, startsAt, { dayNumber: index + 1, venue: day.venue, plannedDaysFilter: index + 1 });
      event.dayRemindersSent.push(marker);
      stamped = true;
      sent += 1;
    }
    if (stamped) await event.save();
  }

  return sent;
}

/**
 * Multi-day events: remind registrants the evening before each agenda day
 * ("Day 2 starts soon") — the hardest problem of multi-day events is day-2+
 * turnout. Day 1 is covered by the whole-event reminder above. Recipients are
 * filtered by their RSVP plan (no plan = attending every day).
 */
async function sendDueDayReminders(now: Date, windowEnd: Date) {
  const events = await EventModel.find({
    deletedAt: null,
    status: { $in: ['PUBLISHED', 'CHECK_IN', 'CHECK_OUT'] },
    'days.1': { $exists: true }, // at least two agenda days
  });

  let sent = 0;
  for (const event of events) {
    let stamped = false;
    for (let index = 1; index < (event.days ?? []).length; index += 1) {
      const day = event.days[index];
      const marker = `d${index + 1}`;
      if (!day.date || event.dayRemindersSent.includes(marker)) continue;
      // Day start = agenda date (+ its start time when set).
      const timeMatch = day.startTime ? /^(\d{2}):(\d{2})$/.exec(day.startTime) : null;
      const startsAt = new Date(new Date(day.date).getTime() + (timeMatch ? Number(timeMatch[1]) * 3600_000 + Number(timeMatch[2]) * 60_000 : 0));
      if (startsAt < now || startsAt > windowEnd) continue;

      const dayNumber = index + 1;
      const registrations = await EventRegistrationModel.find({
        eventId: event._id,
        status: { $in: ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN', 'CHECKED_OUT'] },
        $or: [{ plannedDays: { $size: 0 } }, { plannedDays: dayNumber }],
      })
        .select('userId')
        .lean();

      const payload: NotifiableEvent = { title: event.title, slug: event.slug, startDate: startsAt, venue: day.venue || event.venue, meetingLink: event.meetingLink, attendanceSource: event.attendanceSource };
      await Promise.all(
        registrations.map(async (registration) => {
          const userId = registration.userId.toString();
          // Bell + realtime push, alongside the email.
          await createNotification({
            userId,
            type: 'SYSTEM',
            title: `Day ${dayNumber} of ${event.title} starts soon`,
            body: [day.theme, `Starts ${fmtWhen(startsAt)}`, day.venue || event.venue].filter(Boolean).join(' · '),
            link: `/events/${event.slug}`,
          }).catch(() => undefined);
          await notify(
            userId,
            'INFO',
            `Reminder: Day ${dayNumber} of ${event.title}`,
            `Day ${dayNumber} starts soon`,
            [
              day.theme
                ? `Day ${dayNumber} of ${event.title} (${day.theme}) is coming up.`
                : `Day ${dayNumber} of ${event.title} is coming up.`,
              ...whenWhere(payload),
              'Bring your QR pass. The same pass works every day, and checking in on arrival makes the day count.',
            ],
            payload,
          );
        }),
      );

      event.dayRemindersSent.push(marker);
      stamped = true;
      sent += 1;
    }
    if (stamped) await event.save();
  }

  return sent;
}

/**
 * Event finished → thank everyone it counts for (bell + email), automatically, once per event
 * (the ratingNudgeSentAt stamp keeps its old name). It tells them the event is on their profile
 * and links their certificate when the organizer offered one. Nothing for the organizer to set.
 */
export async function notifyAttendeeThankYou(eventId: string) {
  // Atomic one-time claim: closing attendance again never re-sends. One thank-you per event:
  // skipped when the organizer's own message already went out, and it counts as theirs after.
  const now = new Date();
  const event = await EventModel.findOneAndUpdate(
    { _id: eventId, deletedAt: null, ratingNudgeSentAt: null, appreciationSentAt: null },
    { $set: { ratingNudgeSentAt: now, appreciationSentAt: now } },
  ).lean();
  if (!event) return { sent: 0 };

  // COMPLETED is what puts the event on a profile, scanned at the door or taken from a partner site's report.
  const attended = await EventRegistrationModel.find({ eventId, status: 'COMPLETED' }).select('userId').lean();
  // Everyone else who was waiting is told too (the event page promises it), in the app only.
  const notCounted = await EventRegistrationModel.find({ eventId, status: { $in: ['NO_SHOW', 'PARTIAL_ATTENDANCE'] } }).select('userId status').lean();
  for (const registration of notCounted) {
    await createNotification({
      userId: String(registration.userId),
      type: 'SYSTEM',
      title: `Attendance for ${event.title} is final`,
      body: registration.status === 'NO_SHOW'
        ? 'We have no check-in for you, so this event doesn\u2019t count on your profile.'
        : 'Your attendance didn\u2019t meet this event\u2019s rules, so it doesn\u2019t count on your profile. The event page says why.',
      link: `/events/${event.slug}`,
    }).catch(() => undefined);
  }
  if (!attended.length) return { sent: 0 };
  const certificates = new Map(
    (await CertificateModel.find({ eventId, status: 'VERIFIED' }).select('userId serial').lean()).map((c) => [String(c.userId), c.serial]),
  );

  let sent = 0;
  for (const registration of attended) {
    const userId = String(registration.userId);
    const serial = certificates.get(userId);
    sent += 1;
    await createNotification({
      userId,
      type: 'SYSTEM',
      title: `Thanks for attending ${event.title}`,
      body: serial ? 'It counts on your profile, and your certificate is ready.' : 'It counts on your profile.',
      link: serial ? `/certificates/${serial}` : `/events/${event.slug}`,
    }).catch(() => undefined);
    await notify(
      userId,
      'INFO',
      `Thanks for attending ${event.title}`,
      'Thanks for coming',
      [
        `Thanks for attending ${event.title}. Your attendance is recorded and the event now counts on your profile.`,
        ...(serial ? [`Your certificate is ready: ${siteLink(`/certificates/${serial}`)}`] : []),
        'Your attendance seal is on the event page, where you can also tell the organizer how it went: one tap, and it helps them run the next one.',
      ],
      { title: event.title, slug: event.slug },
    );
  }
  return { sent };
}

/**
 * Event finished → one wrap-up digest to the organizer: attendance, revenue,
 * ratings, and the next steps (report + certificates). One-time per event.
 */
export async function notifyOrganizerWrapUp(eventId: string) {
  const event = await EventModel.findOneAndUpdate(
    { _id: eventId, deletedAt: null, organizerSummarySentAt: null, createdBy: { $ne: null } },
    { $set: { organizerSummarySentAt: new Date() } },
  ).lean();
  if (!event?.createdBy) return { sent: false };

  const [regAgg, salesAgg, feedbackAgg] = await Promise.all([
    EventRegistrationModel.aggregate<{ _id: string; count: number }>([
      { $match: { eventId: event._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    TicketPaymentModel.aggregate<{ _id: null; sold: number; earned: number }>([
      { $match: { eventId: event._id, status: 'PAID' } },
      { $group: { _id: null, sold: { $sum: { $ifNull: ['$quantity', 1] } }, earned: { $sum: '$organizerAmount' } } },
    ]),
    EventFeedbackModel.aggregate<{ _id: null; average: number; count: number }>([
      { $match: { eventId: event._id } },
      { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]),
  ]);

  const byStatus = new Map(regAgg.map((r) => [r._id, r.count]));
  const registered = regAgg.filter((r) => !['CANCELLED', 'REJECTED'].includes(r._id)).reduce((sum, r) => sum + r.count, 0);
  const completed = byStatus.get('COMPLETED') ?? 0;
  const partial = byStatus.get('PARTIAL_ATTENDANCE') ?? 0;
  const noShows = byStatus.get('NO_SHOW') ?? 0;
  const checkedIn = completed + partial;
  const rate = registered > 0 ? Math.round((checkedIn / registered) * 100) : 0;
  const sales = salesAgg[0] ?? { sold: 0, earned: 0 };
  const feedback = feedbackAgg[0] ?? { average: 0, count: 0 };

  const lines = [
    `${event.title} is a wrap! Here's how it went:`,
    [
      `Registered: ${registered}`,
      `Showed up: ${checkedIn} (${rate}%)`,
      `Completed: ${completed}`,
      ...(partial ? [`Partial attendance: ${partial}`] : []),
      ...(noShows ? [`No-shows: ${noShows}`] : []),
    ].join('\n'),
    ...(sales.sold > 0 ? [`Tickets: ${sales.sold} sold · ₦${Math.round(sales.earned / 100).toLocaleString()} earned. Earnings are now released for withdrawal in your Wallet.`] : []),
    feedback.count > 0
      ? `Ratings: ${feedback.average.toFixed(1)}/5 from ${feedback.count} attendee${feedback.count === 1 ? '' : 's'}.`
      : '',
    'Everyone who attended has been thanked by email and the event is on their profiles. You can download the attendee list from the Attendees page of your event.',
  ];

  await createNotification({
    userId: String(event.createdBy),
    type: 'SYSTEM',
    title: `Wrap-up: ${event.title}, ${checkedIn} attended (${rate}%)`,
    body: `${registered} registered · ${completed} completed${sales.sold ? ` · ₦${Math.round(sales.earned / 100).toLocaleString()} earned` : ''}`,
    link: `/events/${event.slug}/attendees`,
  }).catch(() => undefined);
  await notify(
    String(event.createdBy),
    'CONGRATS',
    `Your event wrap-up: ${event.title}`,
    'Event wrapped: your numbers',
    lines.filter(Boolean),
    { title: event.title, slug: event.slug },
  );
  return { sent: true };
}

let reminderRunning = false;

export function startEventReminderScheduler(intervalMs = config.eventReminderIntervalMs) {
  const tick = async () => {
    if (reminderRunning) return;
    reminderRunning = true;
    try {
      const count = await sendDueEventReminders();
      if (count) {
        console.log(`[Kintriva] Sent reminders for ${count} event(s)`);
      }
    } catch (error) {
      console.warn('[Kintriva] reminder sweep failed:', error instanceof Error ? error.message : error);
    } finally {
      reminderRunning = false;
    }
  };

  // Run shortly after boot, then on the configured interval.
  setTimeout(() => void tick(), 10_000);
  const handle = setInterval(() => void tick(), intervalMs);
  if (typeof handle.unref === 'function') handle.unref();
  console.log(`[Kintriva] Event reminder scheduler started (every ${Math.round(intervalMs / 60000)} min)`);
  return handle;
}
