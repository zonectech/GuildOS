import mongoose, { Schema, model, type HydratedDocument, type Model } from 'mongoose';
import { LINK_PLATFORMS, type LinkPlatform } from '../utils/link-answer';

export type EventType =
  | 'WORKSHOP'
  | 'SEMINAR'
  | 'WEBINAR'
  | 'HACKATHON'
  | 'BOOTCAMP'
  | 'COMPETITION'
  | 'CONFERENCE'
  | 'MEETUP'
  | 'TRAINING'
  | 'VOLUNTEER'
  | 'FIELD_TRIP'
  | 'OTHER';

export type EventMode = 'PHYSICAL' | 'HYBRID' | 'VIRTUAL';
export type EventVisibility = 'PUBLIC' | 'PRIVATE' | 'UNLISTED';
export type EventRegistrationPolicy = 'OPEN' | 'APPROVAL' | 'INVITE';
export type EventStatus = 'DRAFT' | 'ANNOUNCED' | 'PUBLISHED' | 'POSTPONED' | 'CHECK_IN' | 'CHECK_OUT' | 'COMPLETED' | 'ARCHIVED';

export type CertificateMode = 'STANDARD' | 'CUSTOM';
export type CertificateType = 'ATTENDANCE' | 'COMPLETION' | 'LEADERSHIP' | 'VOLUNTEER';

export type CertificateNamePlacement = {
  x: number;
  y: number;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
  /** Font for the attendee's name: one of CERTIFICATE_FONTS, or '' = the original Georgia look. */
  font?: CertificateFont | '';
};

export type CertificateBackground = 'IVORY' | 'WHITE' | 'CREAM' | 'SLATE' | 'BLUSH' | 'NAVY' | 'CHARCOAL' | 'FOREST' | 'BURGUNDY';
export type CertificateFont = 'SERIF' | 'ELEGANT' | 'SANS' | 'PLAYFAIR' | 'CORMORANT' | 'MERRIWEATHER' | 'MONTSERRAT' | 'SCRIPT';

/** Organizer-tunable theme for the auto-generated STANDARD certificate. */
export type CertificateTheme = {
  accent: string;
  background: CertificateBackground;
  font: CertificateFont;
};

export const CERTIFICATE_BACKGROUNDS: CertificateBackground[] = ['IVORY', 'WHITE', 'CREAM', 'SLATE', 'BLUSH', 'NAVY', 'CHARCOAL', 'FOREST', 'BURGUNDY'];
export const CERTIFICATE_FONTS: CertificateFont[] = ['SERIF', 'ELEGANT', 'SANS', 'PLAYFAIR', 'CORMORANT', 'MERRIWEATHER', 'MONTSERRAT', 'SCRIPT'];
export const DEFAULT_CERTIFICATE_THEME: CertificateTheme = { accent: '#b8933a', background: 'IVORY', font: 'SERIF' };

/** Ready-made certificate layouts. All are free (premium gates customization, not designs). */
export type CertificateStyle =
  | 'CLASSIC'
  | 'MODERN'
  | 'MINIMAL'
  | 'CORPORATE'
  | 'DECO'
  | 'GEOMETRIC'
  | 'RIBBON'
  | 'DOUBLE'
  | 'ROUNDED'
  | 'LAUREL'
  | 'TECH'
  | 'WAVE';
export const CERTIFICATE_STYLES: CertificateStyle[] = ['CLASSIC', 'MODERN', 'MINIMAL', 'CORPORATE', 'DECO', 'GEOMETRIC', 'RIBBON', 'DOUBLE', 'ROUNDED', 'LAUREL', 'TECH', 'WAVE'];
export const PREMIUM_CERTIFICATE_STYLES: CertificateStyle[] = [];

export type CertificateSignatory = { name: string; title: string; image: string };

export type TicketQrPlacement = 'BOTTOM_RIGHT' | 'BOTTOM_LEFT' | 'TOP_RIGHT' | 'TOP_LEFT' | 'CENTER';
export const TICKET_QR_PLACEMENTS: TicketQrPlacement[] = ['BOTTOM_RIGHT', 'BOTTOM_LEFT', 'TOP_RIGHT', 'TOP_LEFT', 'CENTER'];

/** Exact QR spot on custom ticket artwork (percentages; see ticket-canvas TicketQrBox). Wins over ticketQrPlacement. */
export type TicketQrBoxValue = { x: number; y: number; size: number };

/** Named looks for the Kintriva standard ticket (custom artwork ignores these). */
export type TicketStyle = 'MIDNIGHT' | 'DAYLIGHT' | 'BOLD' | 'MINIMAL';
export const TICKET_STYLES: TicketStyle[] = ['MIDNIGHT', 'DAYLIGHT', 'BOLD', 'MINIMAL'];

/** A named price level for a paid event, e.g. Early Bird / Regular / VIP. capacity 0 = unlimited.
 *  `days` (multi-day events only): 1-based day numbers this ticket covers; [] = whole event.
 *  `sectionKey`: buying this tier registers you into that section/track ('' = buyer picks). */
export type TicketTier = { name: string; price: number; capacity: number; days: number[]; sectionKey: string };

/** Organizer discount code. percentOff 1-100; maxUses 0 = unlimited; usedCount tracks PAID redemptions. */
export type TicketPromoCode = { code: string; percentOff: number; maxUses: number; usedCount: number };

/** Custom form field attendees answer when registering (or buying/claiming a ticket).
 *  PHONE answers sync with the attendee's profile: prefilled from profile.phoneNumber when present,
 *  and saved back to an empty profile so they never type it twice. */
export type RegistrationQuestionType = 'TEXT' | 'PHONE' | 'SELECT' | 'YES_NO' | 'LINK';
export const REGISTRATION_QUESTION_TYPES: RegistrationQuestionType[] = ['TEXT', 'PHONE', 'SELECT', 'YES_NO', 'LINK'];
export type RegistrationQuestion = {
  /** Stable slug identifier derived from the label (answers reference it). */
  key: string;
  label: string;
  type: RegistrationQuestionType;
  /** Choices for SELECT questions; ignored for other types. */
  options: string[];
  /** LINK questions: which site the link must point at (synced with the profile's social links). */
  platform: LinkPlatform;
  required: boolean;
};

// A subdocument with a field literally named `type` needs a real Schema instance —
// an inline object literal makes mongoose (and its TS types) read it as a type declaration.
const registrationQuestionSchema = new Schema<RegistrationQuestion>(
  {
    key: { type: String, default: '', maxlength: 48 },
    label: { type: String, default: '', maxlength: 120 },
    type: { type: String, enum: REGISTRATION_QUESTION_TYPES, default: 'TEXT' },
    options: { type: [String], default: [] },
    platform: { type: String, enum: LINK_PLATFORMS, default: 'WEBSITE' },
    required: { type: Boolean, default: false },
  },
  { _id: false },
);

/** Selar-style group-buy deal: buy `minQuantity`+ tickets in one order, each is `percentOff`% cheaper. minQuantity 0 = off. */
export type TicketGroupDiscount = { minQuantity: number; percentOff: number };

/** Organizer-supplied text/content overrides for the STANDARD certificate (blank = use default). */
export type CertificateLogoAlign = 'LEFT' | 'CENTER' | 'RIGHT';
export const CERTIFICATE_LOGO_ALIGNS: CertificateLogoAlign[] = ['LEFT', 'CENTER', 'RIGHT'];

export type CertificateContent = {
  title: string;
  presentation: string;
  message: string;
  signatories: CertificateSignatory[];
  logo: string;
  /** Horizontal position of the logo row (issuer logo + partner logos) at the top of the certificate. */
  logoAlign: CertificateLogoAlign;
};

export const DEFAULT_CERTIFICATE_CONTENT: CertificateContent = {
  title: '',
  presentation: '',
  message: '',
  signatories: [],
  logo: '',
  logoAlign: 'CENTER',
};

export type SponsorshipPackage = {
  name: string;
  price: string;
  perks: string[];
  benefits: string;
};

/** An external partner organization (non-paying collaborator) shown on the event page and certificates. */
export type EventPartner = {
  name: string;
  logo: string;
  website: string;
};

/** A contact person organizers list on the event page for attendee inquiries. */
export type EventContact = {
  name: string;
  phone: string;
  email: string;
};

/** A facilitator/anchor running a specific day of a multi-day event. */
export type EventDayFacilitator = {
  name: string;
  title: string;
  userId?: mongoose.Types.ObjectId | null;
};

/** A timed programme item within one day (e.g. "4:30 PM — Amir's Cup Final @ GK School Field"). */
export type EventDaySession = {
  /** "HH:mm" or '' for untimed items (e.g. "After Jum'ah" goes in the title). */
  time: string;
  title: string;
  venue: string;
  facilitator: string;
  /** Section/track this session belongs to ('' = shared spine, every track attends). */
  sectionKey: string;
};

/**
 * One day of a multi-day event. Each day can have its own sub-theme, venue,
 * activities, facilitators and timed sessions while the event's `theme` field
 * carries the grand theme.
 */
export type EventDay = {
  date: Date | null;
  theme: string;
  venue: string;
  /** Daily start/end times as "HH:mm" ('' = not set). */
  startTime: string;
  endTime: string;
  features: string[];
  facilitators: EventDayFacilitator[];
  /** Timed programme items — for days with multiple sessions at different times/venues. */
  sessions: EventDaySession[];
  /** Per-day seat cap (0 = no day-specific cap; the whole-event capacity still applies). Venues often differ per day. */
  capacity: number;
  /** Organizer cancelled just this day (registrants notified; day-scoped tickets refunded). */
  cancelled: boolean;
  /** Why the day was cancelled — shown on the agenda. '' = not cancelled. */
  cancellationNote: string;
};

/**
 * A parallel track/cohort within an event (e.g. "Data Science" vs "Coding" in one
 * 7-day workshop). Attendees pick exactly ONE section at registration and follow it
 * for the whole event; each section can have its own trainers, venue and seat cap.
 * Orthogonal to `days[]` — sections run side by side across the same timeline.
 */
export type EventSection = {
  /** Stable identifier referenced by registrations and trainers (slug of the name at creation). */
  key: string;
  name: string;
  description: string;
  /** Per-section seat cap (0 = unlimited; the whole-event capacity still applies). */
  capacity: number;
  /** Where this section meets, when it differs from the main venue ('' = main venue). */
  venue: string;
  /** Section group chat (WhatsApp/Telegram…) — revealed only to THIS section's registered attendees. */
  chatLink: string;
};

/**
 * System-defined sponsor deliverables. Organizers pick which perks each package
 * includes (they set the price); the catalog itself is platform-controlled so
 * "what a sponsor gets" is consistent across every event.
 */
export const SPONSOR_PERK_KEYS = [
  'LOGO_EVENT_PAGE',
  'LOGO_CERTIFICATES',
  'SOCIAL_ANNOUNCEMENT',
  'ATTENDANCE_REPORT',
  'STAGE_MENTION',
  'BOOTH',
  'VENUE_BANNER',
] as const;

export const EVENT_TYPES: EventType[] = [
  'WORKSHOP',
  'SEMINAR',
  'WEBINAR',
  'HACKATHON',
  'BOOTCAMP',
  'COMPETITION',
  'CONFERENCE',
  'MEETUP',
  'TRAINING',
  'VOLUNTEER',
  'FIELD_TRIP',
  'OTHER',
];

export type EventDocument = {
  communityId: mongoose.Types.ObjectId;
  title: string;
  normalizedTitle: string;
  eventStartDay: string;
  slug: string;
  type: EventType;
  whatToBring: string;
  shortDescription: string;
  description: string;
  /** Event theme/topic (e.g. "AI for Social Good") — distinct from the title. */
  theme: string;
  /** Highlights of what attendees get (bullet list on the event page). */
  features: string[];
  /** Day-by-day agenda for multi-day events (own sub-theme/venue/activities per day). */
  days: EventDay[];
  /** Parallel tracks attendees register into (one each), e.g. Data Science vs Coding. [] = no sections. */
  sections: EventSection[];
  /**
   * Multi-day certificate rule: distinct days an attendee must check in on to be
   * certificate-eligible. 0 = every scheduled day. Ignored for single-day events.
   */
  minimumAttendanceDays: number;
  /** Contact persons for attendee inquiries. */
  contacts: EventContact[];
  bannerImage: string;
  mode: EventMode;
  venue: string;
  /** Nigerian state (or 'FCT') where a physical/hybrid event holds — powers the state discovery filter. '' = not set. */
  state: string;
  tags: string[];
  refreshments: boolean;
  /** Promotional images (flyers, speaker cards) shown in a slider on the event page. */
  gallery: string[];
  address: string;
  meetingLink: string;
  /** Attendee group chat (WhatsApp/Telegram…) — revealed only to registered attendees, never public. */
  attendeeChatLink: string;
  /** The organizer's own message for people sharing the event (WhatsApp and the share menu). '' uses the default. */
  shareCaption: string;
  startDate: Date | null;
  endDate: Date | null;
  timezone: string;
  registrationPolicy: EventRegistrationPolicy;
  registrationDeadline: Date | null;
  /** Custom form fields answered at registration/ticket purchase. [] = none. Max 8. */
  registrationQuestions: RegistrationQuestion[];
  /** Organizer's manual "stop sign-ups now" switch — blocks registration and ticket sales while flipped, reversible. Walk-ins unaffected. */
  registrationClosed: boolean;
  /** Shareable secret for INVITE-policy events ('' = none generated). NEVER exposed on public reads (select:false). */
  inviteToken: string;
  teamShareToken: string;
  capacity: number;
  waitlistEnabled: boolean;
  /** Ticket price in NGN. 0 = free event. Paid events register through the ticket checkout. */
  ticketPrice: number;
  /** Optional named price levels (Early Bird / Regular / VIP). When present, they are the source of truth
   *  and `ticketPrice` is kept in sync with the cheapest paid tier so "is this paid?" checks keep working. */
  ticketTiers: TicketTier[];
  /** Discount codes for this event's tickets. */
  ticketPromoCodes: TicketPromoCode[];
  /** Group-buy discount rule (minQuantity 0 = disabled). */
  ticketGroupDiscount: TicketGroupDiscount;
  /** Organizer-uploaded ticket artwork (/uploads path). '' = Kintriva standard ticket design. */
  ticketTemplate: string;
  /** Which Kintriva standard ticket look to render (ignored when ticketTemplate is set). */
  ticketStyle: TicketStyle;
  /** Accent colour (hex) for the standard ticket's bar/chips/decor. */
  ticketAccent: string;
  /** Why the event was cancelled — shown to attendees on the event page. '' = not cancelled. */
  cancellationReason: string;
  /** Set while status is POSTPONED — shown on the event page ("new date to be announced"). */
  postponedAt: Date | null;
  postponementNote: string;
  /** When savers (bookmarkers who never registered) got their "starts soon" nudge. */
  anticipatorsRemindedAt: Date | null;
  /** When attendees got the "the album is open, add your photos" alert after the event. */
  albumNudgeSentAt: Date | null;
  /** Virtual/hybrid: when online registrants got the "doors open — check in & join" nudge. */
  doorsOpenNudgeSentAt: Date | null;
  /** Online events: when the "event ended, check out for your certificate" nudge went out. */
  checkoutNudgeSentAt: Date | null;
  /** When the organizers were told the event ended and attendance will be finalized automatically. */
  finalizeReminderSentAt: Date | null;
  /** Official partner/parent-org registration form (e.g. Microsoft's for MLSA events) attendees
   * must ALSO complete — shown as a follow-up step after registering on Kintriva. */
  attendanceSource: 'GUILDOS' | 'EXTERNAL';
  /** Who may register: everyone, or only students of the host community's school. */
  audience: 'EVERYONE' | 'SCHOOL';
  /** When the type is OTHER: what the organizer typed (e.g. "Career fair"). */
  typeLabel: string;
  /** Show attendees each other's names on the event page (each student can still hide themselves). */
  guestListVisible: boolean;
  partnerRegistrationUrl: string;
  /** What to call the partner form, e.g. "Microsoft" → "Complete the Microsoft registration". */
  partnerRegistrationLabel: string;
  /** Where the QR block is composited on a custom ticket template. */
  ticketQrPlacement: TicketQrPlacement;
  ticketQrBox: TicketQrBoxValue | null;
  allowWalkIns: boolean;
  qrEnabled: boolean;
  certificateEnabled: boolean;
  certificateMode: CertificateMode;
  certificateType: CertificateType;
  certificateTemplate: string;
  /** Optional artwork for the event team's volunteer certificates; '' means the Kintriva design. */
  certificateTeamTemplate: string;
  /** Who gets certificates: everyone, only attendees, or only the event team marked as here. */
  certificateAudience: 'ALL' | 'ATTENDEES' | 'TEAM';
  certificateNamePlacement: CertificateNamePlacement;
  /** Verification QR spot on a custom certificate template (percent of the artwork); null = no QR. */
  certificateQrBox: TicketQrBoxValue | null;
  /** Where the signer's signature goes on custom artwork (centre x/y and width, in percent); null = none. */
  certificateSignatureBox: TicketQrBoxValue | null;
  certificateTheme: CertificateTheme;
  certificateStyle: CertificateStyle;
  certificateContent: CertificateContent;
  premiumUnlocked: boolean;
  minimumAttendanceDuration: number;
  checkOutRequired: boolean;
  checkoutCodeHash: string;
  checkoutCodeExpiresAt: Date | null;
  visibility: EventVisibility;
  status: EventStatus;
  /** AUTO = system thank-you sent with certificates; CUSTOM = organizer designs it; OFF = none. */
  appreciationDesign?: { subject?: string; message?: string; imageUrl?: string; ctaLabel?: string; ctaUrl?: string };
  appreciationMode: 'AUTO' | 'CUSTOM' | 'OFF';
  appreciationSentAt: Date | null;
  sponsorshipOpen: boolean;
  sponsorshipPitch: string;
  sponsorshipPackages: SponsorshipPackage[];
  /** External partner organizations (display + certificates). Co-host communities live in EventPartnership. */
  partners: EventPartner[];
  registrationCount: number;
  capacityRevision: number;
  /** Public event-page views (deduped per browser session client-side) — powers the sales conversion funnel. */
  viewCount: number;
  checkedInCount: number;
  completedCount: number;
  certificatesIssued: number;
  createdBy: mongoose.Types.ObjectId;
  deletedAt: Date | null;
  /** The organizer hid their verified chapter's organization from this event's sponsors. */
  hideChapterSponsor: boolean;
  /** Hosts the organizer types in by hand (chief host, host, co-host), with a Kintriva handle when they have one. */
  namedHosts: { _id?: mongoose.Types.ObjectId; role: 'CHIEF_HOST' | 'HOST' | 'CO_HOST'; name: string; username: string }[];
  reminderSentAt: Date | null;
  /** "Starting in less than an hour" nudge stamp (event start / multi-day Day 1). */
  finalReminderSentAt: Date | null;
  /** Multi-day: agenda days already reminded (markers like "d2", "d3"; final nudges "d2-final"). */
  dayRemindersSent: string[];
  communityEventNotifiedAt: Date | null;
  communityEventAlertPending: boolean;
  communityEventAlertExcludeAnticipated: boolean;
  attendanceFinalizedAt: Date | null;
  /** "Rate this event" nudge to attendees sent (one-time, on finalize). */
  ratingNudgeSentAt: Date | null;
  /** Wrap-up digest (attendance/revenue/ratings) sent to the organizer (one-time, on finalize). */
  organizerSummarySentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const ticketQrBoxSchema = new Schema(
  {
    x: { type: Number, required: true, min: 0, max: 100 },
    y: { type: Number, required: true, min: 0, max: 100 },
    size: { type: Number, required: true, min: 5, max: 70 },
  },
  { _id: false },
);

const eventSchema = new Schema<EventDocument>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true, index: true },
    title: { type: String, required: true, trim: true },
    normalizedTitle: { type: String, default: '', trim: true },
    eventStartDay: { type: String, default: 'unscheduled', trim: true },
    slug: { type: String, required: true, unique: true, index: true, lowercase: true, trim: true },
    type: { type: String, enum: EVENT_TYPES, default: 'WORKSHOP' },
    shortDescription: { type: String, default: '', trim: true },
    whatToBring: { type: String, default: '', trim: true, maxlength: 1000 },
    description: { type: String, default: '', trim: true },
    theme: { type: String, default: '', trim: true },
    features: { type: [String], default: [] },
    days: {
      type: [
        {
          _id: false,
          date: { type: Date, default: null },
          theme: { type: String, default: '', trim: true },
          venue: { type: String, default: '', trim: true },
          startTime: { type: String, default: '', trim: true },
          endTime: { type: String, default: '', trim: true },
          features: { type: [String], default: [] },
          facilitators: {
            type: [
              {
                _id: false,
                name: { type: String, default: '', trim: true },
                title: { type: String, default: '', trim: true },
                userId: {type:Schema.Types.ObjectId,ref:'User',default:null},
              },
            ],
            default: [],
          },
          sessions: {
            type: [
              {
                _id: false,
                time: { type: String, default: '', trim: true },
                title: { type: String, default: '', trim: true },
                venue: { type: String, default: '', trim: true },
                facilitator: { type: String, default: '', trim: true },
                sectionKey: { type: String, default: '', trim: true },
              },
            ],
            default: [],
          },
          capacity: { type: Number, default: 0 },
          cancelled: { type: Boolean, default: false },
          cancellationNote: { type: String, default: '', trim: true },
        },
      ],
      default: [],
    },
    sections: {
      type: [
        {
          _id: false,
          key: { type: String, default: '', trim: true },
          name: { type: String, default: '', trim: true },
          description: { type: String, default: '', trim: true },
          capacity: { type: Number, default: 0 },
          venue: { type: String, default: '', trim: true },
          chatLink: { type: String, default: '', trim: true },
        },
      ],
      default: [],
    },
    minimumAttendanceDays: { type: Number, default: 0 },
    contacts: {
      type: [
        {
          _id: false,
          name: { type: String, default: '', trim: true },
          phone: { type: String, default: '', trim: true },
          email: { type: String, default: '', trim: true },
        },
      ],
      default: [],
    },
    bannerImage: { type: String, default: '', trim: true },
    mode: { type: String, enum: ['PHYSICAL', 'HYBRID', 'VIRTUAL'], default: 'PHYSICAL' },
    venue: { type: String, default: '', trim: true },
    state: { type: String, default: '', trim: true, maxlength: 40 },
    tags: { type: [String], default: [] },
    // "Item 7" 🍛 — refreshments provided at physical/hybrid events.
    refreshments: { type: Boolean, default: false },
    gallery: { type: [String], default: [] },
    address: { type: String, default: '', trim: true },
    meetingLink: { type: String, default: '', trim: true },
    // Attendee group chat (WhatsApp/Telegram…) — revealed only to registered attendees, never public.
    attendeeChatLink: { type: String, default: '', trim: true },
    shareCaption: { type: String, default: '', trim: true, maxlength: 1200 },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    timezone: { type: String, default: '' },
    registrationPolicy: { type: String, enum: ['OPEN', 'APPROVAL', 'INVITE'], default: 'OPEN' },
    registrationDeadline: { type: Date, default: null },
    registrationQuestions: {
      type: [registrationQuestionSchema],
      default: [],
    },
    registrationClosed: { type: Boolean, default: false },
    inviteToken: { type: String, default: '', select: false },
    /** Secret for the shareable team list (names shortened, duties). Empty = switched off. */
    teamShareToken: { type: String, default: '', select: false },
    capacity: { type: Number, default: 0 },
    waitlistEnabled: { type: Boolean, default: false },
    ticketPrice: { type: Number, default: 0 },
    ticketTiers: {
      type: [{ _id: false, name: { type: String, maxlength: 40 }, price: { type: Number, default: 0 }, capacity: { type: Number, default: 0 }, days: { type: [Number], default: [] }, sectionKey: { type: String, default: '', maxlength: 48 } }],
      default: [],
    },
    ticketPromoCodes: {
      type: [{ _id: false, code: { type: String, maxlength: 20 }, percentOff: { type: Number, default: 0 }, maxUses: { type: Number, default: 0 }, usedCount: { type: Number, default: 0 } }],
      default: [],
    },
    ticketGroupDiscount: {
      type: new Schema<TicketGroupDiscount>(
        { minQuantity: { type: Number, default: 0 }, percentOff: { type: Number, default: 0 } },
        { _id: false },
      ),
      default: { minQuantity: 0, percentOff: 0 },
    },
    ticketTemplate: { type: String, default: '', maxlength: 300 },
    ticketStyle: { type: String, enum: TICKET_STYLES, default: 'MIDNIGHT' },
    ticketAccent: { type: String, default: '#6366f1', maxlength: 7 },
    cancellationReason: { type: String, default: '', maxlength: 300 },
    postponedAt: { type: Date, default: null },
    postponementNote: { type: String, default: '', maxlength: 300 },
    anticipatorsRemindedAt: { type: Date, default: null },
    albumNudgeSentAt: { type: Date, default: null },
    doorsOpenNudgeSentAt: { type: Date, default: null },
    checkoutNudgeSentAt: { type: Date, default: null },
    finalizeReminderSentAt: { type: Date, default: null },
    attendanceSource: { type: String, enum: ['GUILDOS', 'EXTERNAL'], default: 'GUILDOS' },
    audience: { type: String, enum: ['EVERYONE', 'SCHOOL'], default: 'EVERYONE' },
    typeLabel: { type: String, default: '', trim: true, maxlength: 40 },
    guestListVisible: { type: Boolean, default: true },
    partnerRegistrationUrl: { type: String, default: '' },
    partnerRegistrationLabel: { type: String, default: '' },
    ticketQrPlacement: { type: String, enum: TICKET_QR_PLACEMENTS, default: 'BOTTOM_RIGHT' },
    ticketQrBox: { type: ticketQrBoxSchema, default: null },
    allowWalkIns: { type: Boolean, default: true },
    qrEnabled: { type: Boolean, default: true },
    certificateEnabled: { type: Boolean, default: false },
    certificateMode: { type: String, enum: ['STANDARD', 'CUSTOM'], default: 'STANDARD' },
    certificateType: { type: String, enum: ['ATTENDANCE', 'COMPLETION', 'LEADERSHIP', 'VOLUNTEER'], default: 'ATTENDANCE' },
    certificateTemplate: { type: String, default: '' },
    certificateTeamTemplate: { type: String, default: '' },
    certificateAudience: { type: String, enum: ['ALL', 'ATTENDEES', 'TEAM'], default: 'ALL' },
    certificateNamePlacement: {
      x: { type: Number, default: 50 },
      y: { type: Number, default: 55 },
      fontSize: { type: Number, default: 6 },
      color: { type: String, default: '#111111' },
      align: { type: String, enum: ['left', 'center', 'right'], default: 'center' },
      font: { type: String, default: '' },
    },
    certificateQrBox: { type: ticketQrBoxSchema, default: null },
    certificateSignatureBox: { type: ticketQrBoxSchema, default: null },
    certificateTheme: {
      accent: { type: String, default: '#b8933a' },
      background: { type: String, enum: CERTIFICATE_BACKGROUNDS, default: 'IVORY' },
      font: { type: String, enum: CERTIFICATE_FONTS, default: 'SERIF' },
    },
    certificateStyle: { type: String, enum: CERTIFICATE_STYLES, default: 'CLASSIC' },
    certificateContent: {
      title: { type: String, default: '' },
      presentation: { type: String, default: '' },
      message: { type: String, default: '' },
      signatories: {
        type: [{ _id: false, name: { type: String, default: '' }, title: { type: String, default: '' }, image: { type: String, default: '' } }],
        default: [],
      },
      logo: { type: String, default: '' },
      logoAlign: { type: String, enum: CERTIFICATE_LOGO_ALIGNS, default: 'CENTER' },
    },
    premiumUnlocked: { type: Boolean, default: false },
    minimumAttendanceDuration: { type: Number, default: 0 },
    checkOutRequired: { type: Boolean, default: true },
    checkoutCodeHash: { type: String, default: '', select: false },
    checkoutCodeExpiresAt: { type: Date, default: null, select: false },
    visibility: { type: String, enum: ['PUBLIC', 'PRIVATE', 'UNLISTED'], default: 'PUBLIC' },
    status: { type: String, enum: ['DRAFT', 'ANNOUNCED', 'PUBLISHED', 'POSTPONED', 'CHECK_IN', 'CHECK_OUT', 'COMPLETED', 'ARCHIVED'], default: 'DRAFT', index: true },
    appreciationDesign: { subject: String, message: String, imageUrl: String, ctaLabel: String, ctaUrl: String },
    appreciationMode: { type: String, enum: ['AUTO', 'CUSTOM', 'OFF'], default: 'AUTO' },
    appreciationSentAt: { type: Date, default: null },
    sponsorshipOpen: { type: Boolean, default: false, index: true },
    sponsorshipPitch: { type: String, default: '', trim: true },
    sponsorshipPackages: {
      type: [
        {
          _id: false,
          name: { type: String, required: true, trim: true },
          price: { type: String, default: '', trim: true },
          perks: { type: [String], default: [] },
          benefits: { type: String, default: '', trim: true },
        },
      ],
      default: [],
    },
    partners: {
      type: [
        {
          _id: false,
          name: { type: String, required: true, trim: true },
          logo: { type: String, default: '', trim: true },
          website: { type: String, default: '', trim: true },
        },
      ],
      default: [],
    },
    registrationCount: { type: Number, default: 0 },
    capacityRevision: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    checkedInCount: { type: Number, default: 0 },
    completedCount: { type: Number, default: 0 },
    certificatesIssued: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deletedAt: { type: Date, default: null },
    hideChapterSponsor: { type: Boolean, default: false },
    namedHosts: {
      type: [new Schema({
        role: { type: String, enum: ['CHIEF_HOST', 'HOST', 'CO_HOST'], default: 'HOST' },
        name: { type: String, trim: true, maxlength: 80, default: '' },
        username: { type: String, trim: true, lowercase: true, maxlength: 40, default: '' },
      })],
      default: [],
    },
    reminderSentAt: { type: Date, default: null },
    finalReminderSentAt: { type: Date, default: null },
    dayRemindersSent: { type: [String], default: [] },
    communityEventNotifiedAt: { type: Date, default: null },
    communityEventAlertPending: { type: Boolean, default: false },
    communityEventAlertExcludeAnticipated: { type: Boolean, default: false },
    attendanceFinalizedAt: { type: Date, default: null },
    ratingNudgeSentAt: { type: Date, default: null },
    organizerSummarySentAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Friendly similarity checks run in the service. This index is the final
// protection against concurrent exact duplicates on the same UTC day.
eventSchema.index(
  { communityId: 1, normalizedTitle: 1, eventStartDay: 1 },
  {
    unique: true,
    partialFilterExpression: {
      normalizedTitle: { $type: 'string', $gt: '' },
      eventStartDay: { $type: 'string' },
      deletedAt: null,
    },
  },
);
eventSchema.index({ createdBy: 1, createdAt: -1 });
eventSchema.index({ communityId: 1, createdAt: -1 });

export type EventModelType = Model<EventDocument>;
export type EventHydratedDocument = HydratedDocument<EventDocument>;

export const EventModel = (mongoose.models.Event as EventModelType) ?? model<EventDocument>('Event', eventSchema);