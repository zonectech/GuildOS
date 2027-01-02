/**
 * Hosting: create and edit events (drafts autosave), publish, and run them (registrations, live
 * attendance, scanning, corrections, finalizing, certificates, ratings, external reports).
 * Real endpoints throughout. Field names here are the backend's, so drafts round-trip unchanged.
 */
import { api, ApiError, enc, mediaUrl } from './client';
import type { RegistrationQuestion } from './types';

export const EVENT_TYPES = ['WORKSHOP', 'SEMINAR', 'MEETUP', 'HACKATHON', 'BOOTCAMP', 'TRAINING', 'CONFERENCE', 'COMPETITION', 'WEBINAR', 'VOLUNTEER', 'FIELD_TRIP', 'OTHER'] as const;
export type HostEventType = (typeof EVENT_TYPES)[number];

/** Everything the create/edit form owns. */
export interface EventDraft {
  registrationQuestions: RegistrationQuestion[];
  title: string;
  type: HostEventType;
  /** When the type is OTHER: what it is, in the organizer's words. */
  typeLabel: string;
  shortDescription: string;
  description: string;
  bannerImage: string;
  startDate: string; // ISO
  endDate: string; // ISO
  timezone: string;
  mode: 'PHYSICAL' | 'VIRTUAL' | 'HYBRID';
  venue: string;
  /** Written directions for places a map can’t find. Stored in the event’s address field. */
  address: string;
  meetingLink: string;
  /** RegistrationSettings */
  attendanceSource: 'GUILDOS' | 'EXTERNAL';
  partnerRegistrationUrl: string;
  partnerRegistrationLabel: string;
  waitlistEnabled: boolean;
  whatToBring: string;
  /** Up to 5 short topics, shown as popular tags on the Events page. */
  tags: string[];
  capacity: number;
  registrationDeadline: string | null;
  registrationClosed: boolean;
  audience: 'EVERYONE' | 'SCHOOL';
  registrationPolicy: 'OPEN' | 'APPROVAL' | 'INVITE';
  guestListVisible: boolean;
  qrEnabled: boolean;
  checkOutRequired: boolean;
  /** Certificate: a participation certificate for verified attendees, or none. */
  certificateEnabled: boolean;
  /** STANDARD: the Kintriva design. CUSTOM: the organizer's own artwork, with the name and QR placed on it. */
  certificateMode: 'STANDARD' | 'CUSTOM';
  /** The uploaded artwork (/uploads path); '' when none. */
  certificateTemplate: string;
  /** Artwork for the event team's volunteer certificates; '' means they get the Kintriva design. */
  certificateTeamTemplate: string;
  /** Who gets certificates: attendees and the team, attendees only, or the team only. */
  certificateAudience: 'ALL' | 'ATTENDEES' | 'TEAM';
  /** Where the attendee's name goes on the artwork: centre x/y in percent, size as percent of the height. */
  certificateNamePlacement: CertificateNamePlacement;
  /** The check QR on the artwork: top-left x/y in percent, size as percent of the shorter side. null = none. */
  certificateQrBox: CertificateBox | null;
  /** The signature on the artwork: centre x/y and width in percent. null = none (or already printed on it). */
  certificateSignatureBox: CertificateBox | null;
  /** The one person who signs: name, title and an optional signature picture (/uploads path). */
  certificateSigner: { name: string; title: string; image: string };
  /**
   * Who can find it. PUBLIC: in the events list, and the club's members are told. UNLISTED: only
   * people with the link (no listing, no announcement), e.g. a test run or a private workshop.
   */
  visibility: 'PUBLIC' | 'UNLISTED';
}

export type CertificateNamePlacement = { x: number; y: number; fontSize: number; color: string; align: 'left' | 'center' | 'right' };
export type CertificateBox = { x: number; y: number; size: number };
const defaultNamePlacement = (): CertificateNamePlacement => ({ x: 50, y: 55, fontSize: 6, color: '#111111', align: 'center' });

export const emptyDraft = (): EventDraft => {
  const start = new Date(); start.setDate(start.getDate() + 7); start.setHours(16, 0, 0, 0);
  const end = new Date(start); end.setHours(18, 0, 0, 0);
  return {
    registrationQuestions: [], waitlistEnabled: false, whatToBring: '', tags: [],
    title: '', type: 'WORKSHOP', typeLabel: '', shortDescription: '', description: '', bannerImage: '', startDate: start.toISOString(), endDate: end.toISOString(), timezone: 'Africa/Lagos',
    mode: 'PHYSICAL', venue: '', address: '', meetingLink: '', attendanceSource: 'GUILDOS', partnerRegistrationUrl: '', partnerRegistrationLabel: '', capacity: 0, registrationDeadline: null,
    audience: 'EVERYONE', registrationPolicy: 'OPEN', registrationClosed: false, guestListVisible: true, qrEnabled: true, checkOutRequired: true, certificateEnabled: false,
    certificateMode: 'STANDARD', certificateTemplate: '', certificateTeamTemplate: '', certificateAudience: 'ALL', certificateNamePlacement: defaultNamePlacement(), certificateQrBox: null, certificateSignatureBox: null, certificateSigner: { name: '', title: '', image: '' },
    visibility: 'PUBLIC',
  };
};

type RawHostEvent = Partial<EventDraft> & {
  certificateContent?: { signatories?: { name?: string; title?: string; image?: string }[] };
  _id: string; slug: string; status: string; communityId: string; title: string; startDate: string | null; endDate: string | null;
  registrationCount?: number; checkedInCount?: number; completedCount?: number; attendanceFinalizedAt?: string | null; cancellationReason?: string; shareCaption?: string;
};
export interface HostEvent { id: string; slug: string; status: string; communityId: string; draft: EventDraft; registrationCount: number; checkedInCount: number; completedCount: number; finalizedAt: string | null; finalizesAt: string | null; cancellationReason: string; shareCaption: string }
const toHostEvent = (e: RawHostEvent): HostEvent => {
  const d = emptyDraft();
  const pick = <K extends keyof EventDraft>(k: K) => (e[k] ?? d[k]) as EventDraft[K];
  return {
    id: e._id, slug: e.slug, status: e.status, communityId: String(e.communityId),
    draft: {
      registrationQuestions: pick('registrationQuestions'), waitlistEnabled: pick('waitlistEnabled'), whatToBring: pick('whatToBring'), tags: Array.isArray(e.tags) ? e.tags : [],
      title: e.title ?? '', type: (EVENT_TYPES as readonly string[]).includes(String(e.type)) ? (e.type as HostEventType) : 'OTHER', typeLabel: e.typeLabel ?? '', shortDescription: pick('shortDescription'), description: pick('description'),
      bannerImage: e.bannerImage ?? '', startDate: e.startDate ?? d.startDate, endDate: e.endDate ?? d.endDate, timezone: pick('timezone'), mode: pick('mode'), venue: pick('venue'), address: pick('address'), meetingLink: pick('meetingLink'),
      attendanceSource: pick('attendanceSource'), partnerRegistrationUrl: pick('partnerRegistrationUrl'), partnerRegistrationLabel: pick('partnerRegistrationLabel'), capacity: pick('capacity'),
      registrationDeadline: e.registrationDeadline ?? null, registrationClosed: pick('registrationClosed'), visibility: e.visibility === 'UNLISTED' ? 'UNLISTED' : 'PUBLIC', audience: pick('audience'), registrationPolicy: pick('registrationPolicy'), guestListVisible: pick('guestListVisible'), qrEnabled: pick('qrEnabled'), checkOutRequired: pick('checkOutRequired'), certificateEnabled: pick('certificateEnabled'),
      certificateMode: e.certificateMode === 'CUSTOM' ? 'CUSTOM' : 'STANDARD', certificateTemplate: e.certificateTemplate ?? '',
      certificateTeamTemplate: e.certificateTeamTemplate ?? '', certificateAudience: e.certificateAudience === 'ATTENDEES' || e.certificateAudience === 'TEAM' ? e.certificateAudience : 'ALL',
      certificateNamePlacement: { ...defaultNamePlacement(), ...(e.certificateNamePlacement ?? {}) }, certificateQrBox: e.certificateQrBox ?? null, certificateSignatureBox: e.certificateSignatureBox ?? null,
      certificateSigner: (() => { const s = e.certificateContent?.signatories?.[0]; return { name: s?.name ?? '', title: s?.title ?? '', image: s?.image ?? '' }; })(),
    },
    registrationCount: e.registrationCount ?? 0, checkedInCount: e.checkedInCount ?? 0, completedCount: e.completedCount ?? 0, finalizedAt: e.attendanceFinalizedAt ?? null, finalizesAt: null, cancellationReason: e.cancellationReason ?? '', shareCaption: e.shareCaption ?? '',
  };
};
/** What the API is sent: the form, with the one signer as the certificate's signatory. */
const toBody = (d: Partial<EventDraft>) => {
  const { certificateSigner: signer, ...rest } = d;
  const signs = signer && (signer.name.trim() || signer.title.trim() || signer.image);
  return {
    ...rest,
    ...(d.certificateEnabled !== undefined ? { certificateType: 'ATTENDANCE' } : {}),
    ...(signer !== undefined ? { certificateContent: { title: '', presentation: '', message: '', logo: '', logoAlign: 'CENTER', signatories: signs ? [{ name: signer.name.trim(), title: signer.title.trim(), image: signer.image }] : [] } } : {}),
    ...(d.capacity !== undefined ? { capacity: Math.max(0, Math.round(d.capacity || 0)) } : {}),
  };
};

export const loadHostEvent = (slug: string) => api<{ event: RawHostEvent; attendance?: { finalizesAt?: string | null }; canManage: boolean; canScan?: boolean; viewerIsHelper?: boolean; community: { id: string; name: string; slug: string; logo: string } | null }>(`/api/events/${enc(slug)}`)
  .then((r) => ({ ...toHostEvent(r.event), finalizesAt: r.attendance?.finalizesAt ?? null, canManage: r.canManage, canScan: Boolean(r.canScan), viewerIsHelper: Boolean(r.viewerIsHelper), community: r.community ? { ...r.community, logo: mediaUrl(r.community.logo) } : null }));
export const createDraft = (communityId: string, d: Partial<EventDraft>) =>
  api<{ event: RawHostEvent }>('/api/events', { method: 'POST', body: JSON.stringify({ communityId, ...toBody(d) }) }).then((r) => toHostEvent(r.event));
export const saveDraft = (id: string, d: Partial<EventDraft>) =>
  api<{ event: RawHostEvent }>(`/api/events/${enc(id)}`, { method: 'PATCH', body: JSON.stringify(toBody(d)) }).then((r) => toHostEvent(r.event));
export const publishEvent = (id: string) => api<{ event: RawHostEvent }>(`/api/events/${enc(id)}/publish`, { method: 'POST', body: '{}' }).then((r) => toHostEvent(r.event));
export const cloneEvent = (id: string) => api<{ event: RawHostEvent }>(`/api/events/${enc(id)}/clone`, { method: 'POST', body: '{}' }).then((r) => toHostEvent(r.event));
export const deleteDraft = (id: string) => api(`/api/events/${enc(id)}`, { method: 'DELETE' });
export function uploadCover(file: File) {
  const form = new FormData(); form.append('banner', file);
  return api<{ banner: string }>('/api/events/upload', { method: 'POST', body: form }).then((r) => r.banner);
}
/** Certificate artwork or a signature picture, uploaded for an event. Returns the stored /uploads path. */
export function uploadCertificateFile(field: 'certificateTemplate' | 'certificateTeamTemplate' | 'signature', file: File) {
  const form = new FormData(); form.append(field, file);
  return api<Record<string, string>>('/api/events/upload', { method: 'POST', body: form }).then((r) => r[field] ?? '');
}
/** "Import from a Luma / Eventbrite link": reads the public page and fills the basics. */
export const importLink = (communityId: string, url: string) =>
  api<{ draft: Partial<EventDraft>; warnings: string[] }>('/api/events/import-link', { method: 'POST', body: JSON.stringify({ communityId, url }) });

/* ── Workspace ── */
export const cancelEvent = (id: string, reason: string) => api(`/api/events/${enc(id)}/archive`, { method: 'POST', body: JSON.stringify({ reason }) });
export const sendUpdate = (id: string, subject: string, message: string) =>
  api<{ recipients: number; notified: number }>(`/api/events/${enc(id)}/message`, { method: 'POST', body: JSON.stringify({ subject, message }) });
export const openAttendance = (id: string, status: 'CHECK_IN' | 'CHECK_OUT') => api(`/api/events/${enc(id)}/status`, { method: 'POST', body: JSON.stringify({ status }) });
/** The event finished early: the end time becomes now and check-out starts. */
export const endEventNow = (id: string) => api(`/api/events/${enc(id)}/end-now`, { method: 'POST', body: '{}' });
/** After the end time: checks out every online attendee who is still checked in, by the same rules as the scanner. */
export const checkOutOnline = (id: string) => api<{ checkedOut: number; completed: number; partial: number }>(`/api/events/${enc(id)}/attendance/check-out-online`, { method: 'POST', body: '{}' });
/** The event is running late: move the end time back by 5 to 240 minutes (only before any check-out). */
export const extendEventEnd = (id: string, minutes: number) => api(`/api/events/${enc(id)}/extend`, { method: 'POST', body: JSON.stringify({ minutes }) });
export const setRegistrationClosed = (id: string, closed: boolean) =>
  api<{ event: RawHostEvent }>(`/api/events/${enc(id)}/registration-closed`, { method: 'POST', body: JSON.stringify({ closed }) }).then((r) => toHostEvent(r.event));
export const eventInviteLink = (id: string, regenerate = false) =>
  api<{ inviteToken: string; slug: string }>(`/api/events/${enc(id)}/invite-link`, { method: 'POST', body: JSON.stringify({ regenerate }) });

export interface EventAnalytics {
  registrationCount: number; confirmedCount: number; pendingCount: number; waitlistCount: number; walkInCount: number;
  checkedInCount: number; completedCount: number; certificatesIssued: number; checkInRate: number;
  completionRate: number; attendanceRate: number; averageAttendanceDuration: number;
}
export const eventAnalytics = (id: string) =>
  api<{ analytics: EventAnalytics }>(`/api/events/${enc(id)}/analytics`).then((r) => r.analytics);

export interface PersonHostInvitation {
  id: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  person: { id: string; name: string; username: string; avatar: string } | null;
}
export interface EventPartnership {
  _id: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  createdAt: string;
  community: { name: string; slug: string; logo: string } | null;
}
export const personHosts = (eventId: string) =>
  api<{ invitations: PersonHostInvitation[] }>(`/api/events/${enc(eventId)}/person-hosts`).then((r) => r.invitations.map((i) => ({
    ...i,
    person: i.person ? { ...i.person, avatar: mediaUrl(i.person.avatar) } : null,
  })));
export const invitePersonHost = (eventId: string, username: string) =>
  api<{ invitation: { id: string; status: string } }>(`/api/events/${enc(eventId)}/person-hosts`, { method: 'POST', body: JSON.stringify({ username }) });
export const removePersonHost = (eventId: string, invitationId: string) =>
  api(`/api/events/${enc(eventId)}/person-hosts/${enc(invitationId)}`, { method: 'DELETE' });
export const partnerships = (eventId: string) =>
  api<{ partnerships: EventPartnership[] }>(`/api/events/${enc(eventId)}/partnerships`).then((r) => r.partnerships.map((p) => ({
    ...p,
    community: p.community ? { ...p.community, logo: mediaUrl(p.community.logo) } : null,
  })));
export const inviteCommunityPartner = (eventId: string, communitySlug: string) =>
  api(`/api/events/${enc(eventId)}/partnerships`, { method: 'POST', body: JSON.stringify({ communitySlug }) });
export const removeCommunityPartner = (eventId: string, partnershipId: string) =>
  api(`/api/events/${enc(eventId)}/partnerships/${enc(partnershipId)}`, { method: 'DELETE' });
export const respondCommunityPartnership = (partnershipId: string, accept: boolean) =>
  api(`/api/events/partnerships/${enc(partnershipId)}`, { method: 'PATCH', body: JSON.stringify({ action: accept ? 'ACCEPT' : 'DECLINE' }) });
export const respondPersonHost = (eventId: string, invitationId: string, accept: boolean) =>
  api(`/api/events/${enc(eventId)}/person-hosts/${enc(invitationId)}/respond`, { method: 'POST', body: JSON.stringify({ action: accept ? 'accept' : 'decline' }) });

export type AttendeeStatus = 'PENDING_APPROVAL' | 'CONFIRMED' | 'WAITLISTED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'COMPLETED' | 'PARTIAL_ATTENDANCE' | 'CANCELLED' | 'REJECTED' | 'NO_SHOW';
/** AttendanceRecord: one person's registration and door scans. */
export interface AttendanceRecord {
  id: string; userId: string; name: string; email: string; department: string; faculty: string; school: string; code: string; status: AttendeeStatus;
  answers: { key: string; label: string; value: string }[];
  registeredAt: string; checkInAt: string | null; checkOutAt: string | null; minutes: number; certificateEligible: boolean; certificateIssued: boolean;
  /** Registered by being put on the event team (no seat taken; "Mark here" checks them in). */
  team: boolean;
}
type RawReg = { registration: { answers?: AttendanceRecord['answers']; registrationType?: string; _id: string; userId: string; status: AttendeeStatus; passCode?: string; registeredAt?: string; createdAt?: string; checkInAt: string | null; checkOutAt: string | null; attendanceMinutes?: number; certificateEligible?: boolean; certificateIssued?: boolean }; user: { id: string; fullName: string; email: string; department: string; faculty?: string; university: string } | null };
export const registrations = (id: string) => api<{ registrations: RawReg[] }>(`/api/events/${enc(id)}/registrations`).then((r): AttendanceRecord[] => r.registrations.map(({ registration: g, user }) => ({
  id: g._id, userId: String(g.userId), name: user?.fullName ?? 'Student', email: user?.email ?? '', department: user?.department ?? '', faculty: user?.faculty ?? '', school: user?.university ?? '', code: g.passCode ?? '',
  answers: g.answers ?? [],
  status: g.status, registeredAt: g.registeredAt ?? g.createdAt ?? '', checkInAt: g.checkInAt, checkOutAt: g.checkOutAt, minutes: g.attendanceMinutes ?? 0,
  certificateEligible: Boolean(g.certificateEligible), certificateIssued: Boolean(g.certificateIssued),
  team: g.registrationType === 'TEAM',
})));

export interface LiveCounts { status: string; registrations: number; checkedIn: number; checkedOut: number; pendingArrivals: number; pendingCheckOuts: number; completed: number; earlyDepartures: number; certificateEligible: number; attendanceRate: number }
export const liveCounts = (id: string) => api<{ live: LiveCounts }>(`/api/events/${enc(id)}/attendance/live`).then((r) => r.live);

/** What a scanned QR or a typed code becomes: passes encode the bare token; older ones may hold a link ending in it. */
export const scanValue = (value: string) => (/^https?:\/\//i.test(value.trim()) ? (value.trim().split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '') : value.trim());

/**
 * Scan a pass (QR token) or a typed pass code. `offline` means the request never got an answer
 * (no connection, or the server is down): the pass may be perfectly good, so the scanner checks it
 * against the saved list and queues it instead of calling it invalid.
 */
export type ScanResult = { kind: 'ok'; name: string } | { kind: 'already'; message: string } | { kind: 'invalid'; message: string } | { kind: 'offline' };
export async function scan(eventId: string, mode: 'in' | 'out', value: string): Promise<ScanResult> {
  const v = scanValue(value);
  const body = /^[0-9a-f]{24}$/i.test(v) ? { registrationId: v, eventId } : { token: v, eventId };
  try {
    const r = await api<{ student?: string }>(`/api/attendance/${mode === 'in' ? 'checkin' : 'checkout'}`, { method: 'POST', body: JSON.stringify(body) });
    return { kind: 'ok', name: r.student || 'Student' };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) return { kind: 'offline' };
    const message = e instanceof Error ? e.message : 'Unable to scan';
    return /already/i.test(message) ? { kind: 'already', message } : { kind: 'invalid', message };
  }
}

/** The door list for working offline: names, in/out, and each pass as a salted hash (see lib/door.ts). */
export interface DoorRoster {
  event: { id: string; title: string; slug: string; status: string; timezone: string; startDate: string | null; endDate: string | null; multiDay: boolean; doorsOpen: boolean; finalized: boolean };
  role: 'HOST' | 'HELPER'; generatedAt: string; salt: string;
  entries: { id: string; name: string; t: string; c: string; in: boolean; out: boolean }[];
}
export const doorRoster = (eventId: string) => api<DoorRoster>(`/api/events/${enc(eventId)}/door`);
export type DoorScanResult = { id: string; kind: 'ok' | 'already' | 'invalid'; name: string; message: string };
export const syncScans = (eventId: string, scans: { id: string; value: string; mode: 'in' | 'out'; scannedAt: string }[]) =>
  api<{ results: DoorScanResult[] }>('/api/attendance/sync', { method: 'POST', body: JSON.stringify({ eventId, scans }) });

/** AttendanceCorrection: fixing a missing check-out (reason required, audited). */
export const correctCheckOut = (eventId: string, registrationId: string, checkOutAt: string, reason: string) =>
  api<{ completed: boolean }>(`/api/events/${enc(eventId)}/registrations/${enc(registrationId)}/correct-checkout`, { method: 'POST', body: JSON.stringify({ checkOutAt, reason }) });
export interface AttendanceCorrection { id: string; registrationId: string; kind: 'REPORT' | 'MANUAL'; reason: string; before: string | null; after: string | null; previousStatus: string; status: string; at: string }
export const corrections = (eventId: string) => api<{ corrections: { _id: string; registrationId: string; kind?: 'REPORT' | 'MANUAL'; reason?: string; beforeTimes?: { checkOutAt: string | null } | null; afterTimes?: { checkOutAt: string | null } | null; previousStatus: string; status: string; createdAt: string }[] }>(`/api/events/${enc(eventId)}/attendance-corrections`)
  .then((r): AttendanceCorrection[] => r.corrections.map((c) => ({ id: c._id, registrationId: String(c.registrationId), kind: c.kind ?? 'REPORT', reason: c.reason ?? '', before: c.beforeTimes?.checkOutAt ?? null, after: c.afterTimes?.checkOutAt ?? null, previousStatus: c.previousStatus, status: c.status, at: c.createdAt })));

export const finalize = (eventId: string) => api<{ noShows: number; partials: number }>(`/api/events/${enc(eventId)}/finalize`, { method: 'POST', body: '{}' });
export const eligibleList = (eventId: string) => api<{ eligible: { id: string; user: { fullName: string } | null }[] }>(`/api/events/${enc(eventId)}/certificate-eligible`).then((r) => r.eligible);
export const issueCertificates = (eventId: string) => api<{ issued: number; totalCertificates: number }>(`/api/events/${enc(eventId)}/issue-certificates`, { method: 'POST', body: '{}' });
export interface Ratings { average: number; count: number; distribution: Record<string, number> | number[]; comments: { rating: number; comment: string; name: string; at: string }[] }
export const eventRatings = (eventId: string) => api<{ feedback: Ratings }>(`/api/events/${enc(eventId)}/feedback`).then((r) => r.feedback);

/** AttendanceReport (external events): only verified emails match; everything else stays unresolved. */
export interface ReportRow { email: string; name?: string; minutes: number | null; day?: string; matched: boolean; reason: string }
export interface AttendanceReport { reportId: string; filename: string; appliedAt: string | null; matched: number; needsReview: number; rows: ReportRow[] }
export const previewReport = (eventId: string, filename: string, text: string) =>
  api<AttendanceReport>(`/api/events/${enc(eventId)}/external-reports/preview`, { method: 'POST', body: JSON.stringify({ kind: 'ATTENDANCE', filename, text }) });
export const applyReport = (eventId: string, reportId: string) =>
  api<{ applied: number }>(`/api/events/${enc(eventId)}/external-reports/${enc(reportId)}/apply`, { method: 'POST', body: '{}' });

/** HelperAccess: Event Helpers for one event (they can scan; nothing else). */
/** The shareable team list's secret link: read it, make it, make a new one, or switch it off. */
export const teamLink = (id: string, action: 'get' | 'create' | 'reset' | 'off') =>
  api<{ slug: string; token: string | null }>(`/api/events/${enc(id)}/team-link`, { method: 'POST', body: JSON.stringify({ action }) });
export interface TeamListRow { name: string; duty: string; note: string; reportAt: string | null }
export interface TeamList { event: { title: string; startDate: string | null; endDate: string | null; timezone: string; venue: string; communityName: string }; team: TeamListRow[] }
/** The team list behind a secret link (no sign-in needed). */
export const publicTeamList = (slug: string, key: string) => api<TeamList>(`/api/events/team-list/${enc(slug)}?k=${encodeURIComponent(key)}`);
export interface EventCaptions { whatsapp: string; x: string; instagram: string; source: 'ai' | 'template' }
/** Saves the organizer's share message ('' goes back to the default). */
export const saveShareCaption = (id: string, caption: string) =>
  api<{ shareCaption: string }>(`/api/events/${enc(id)}/share-caption`, { method: 'PUT', body: JSON.stringify({ caption }) }).then((r) => r.shareCaption);

/** Three ready-to-post captions, written from the event's own details. */
export const eventCaptions = (id: string) =>
  api<{ captions: EventCaptions }>(`/api/events/${enc(id)}/captions`, { method: 'POST', body: JSON.stringify({ origin: typeof window !== 'undefined' ? window.location.origin : '' }) }).then((r) => r.captions);

/** Ready-made duties for the event team; organizers can type their own. */
export const TEAM_DUTIES = ['Door', 'Registration desk', 'Ushering', 'Tech and sound', 'Photos', 'Logistics'] as const;
export interface Helper {
  id: string; name: string; userId: string;
  /** One of the community's Volunteers (on every door), not an event helper added for this event. */
  volunteer: boolean;
  /** Their job at this event ('' = none yet), the organizer's note, and when to arrive. */
  duty: string; note: string; reportAt: string | null;
  /** Marked as having come for their duty (by an organizer, or by scanning at the door). Only they get credit. */
  present: boolean;
  /** Multi-day events: the days (YYYY-MM-DD) they were marked as here. */
  presentDays: string[];
}
/** Multi-day events: each day's date key and which day today is (0 = none). Null for one-day events. */
export interface TeamDays { total: number; today: number; keys: string[] }
export const helpers = (eventId: string) => api<{ volunteers: { _id: string; userId: string; fullName: string; role?: string; duty?: string; dutyNote?: string; reportAt?: string | null; presentAt?: string | null; presentDays?: string[] }[]; days?: TeamDays | null }>(`/api/events/${enc(eventId)}/volunteers`)
  .then((r): { list: Helper[]; days: TeamDays | null } => ({
    days: r.days ?? null,
    list: r.volunteers.map((v) => ({ id: v._id, userId: v.userId, name: v.fullName || 'Door team', volunteer: (v.role ?? '').toLowerCase() === 'community volunteer', duty: v.duty ?? '', note: v.dutyNote ?? '', reportAt: v.reportAt ?? null, present: Boolean(v.presentAt), presentDays: v.presentDays ?? [] })),
  }));
export const addHelper = (eventId: string, userId: string) => api(`/api/events/${enc(eventId)}/volunteers`, { method: 'POST', body: JSON.stringify({ userId, role: 'Event Helper' }) });
/** Gives one duty (with an optional note and arrival time) to several team members; each gets an alert and an email. */
export const assignDuty = (eventId: string, ids: string[], duty: string, note: string, reportAt: string | null) =>
  api<{ updated: number }>(`/api/events/${enc(eventId)}/volunteers/duty`, { method: 'PATCH', body: JSON.stringify({ ids, duty, dutyNote: note, reportAt }) });
/** Marks team members as having come (or takes the mark off). Only people marked get the team stamp. */
export const markPresent = (eventId: string, ids: string[], present: boolean, day?: number) =>
  api<{ updated: number; day?: number }>(`/api/events/${enc(eventId)}/volunteers/present`, { method: 'PATCH', body: JSON.stringify({ ids, present, ...(day ? { day } : {}) }) });
/** The name printed on the student's own certificates ('' = their account name). */
export const myCertificateName = () => api<{ certificateName: string; fullName: string }>('/api/profile/me/certificate-name');
export const saveCertificateName = (certificateName: string) =>
  api<{ certificateName: string; fullName: string }>('/api/profile/me/certificate-name', { method: 'PATCH', body: JSON.stringify({ certificateName }) });
/** An organizer corrects the name on someone's certificate for this event; the link stays the same. */
export const correctCertificateName = (eventId: string, userId: string, name: string) =>
  api<{ serial: string; attendeeName: string }>(`/api/events/${enc(eventId)}/certificates/${enc(userId)}/name`, { method: 'PATCH', body: JSON.stringify({ name }) });
/** Puts every Volunteer of the community on this event's team, ready for duties. */
export const addAllVolunteers = (eventId: string) => api<{ added: number; volunteers: number }>(`/api/events/${enc(eventId)}/volunteers/community`, { method: 'POST', body: '{}' });
export interface TeamSource { id: string; title: string; startDate: string | null; count: number }
export const teamSources = (eventId: string) => api<{ events: TeamSource[] }>(`/api/events/${enc(eventId)}/volunteers/sources`).then((r) => r.events);
export const copyTeam = (eventId: string, fromEventId: string) => api<{ copied: number; skipped: number }>(`/api/events/${enc(eventId)}/volunteers/copy`, { method: 'POST', body: JSON.stringify({ fromEventId }) });
export const removeHelper = (eventId: string, helperId: string) => api(`/api/events/${enc(eventId)}/volunteers/${enc(helperId)}`, { method: 'DELETE' });

/** A CSV the organizer can open in a spreadsheet (formula-safe). */
export function downloadCsv(filename: string, rows: string[][]) {
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Students' attendance reports for this event ("Report an attendance issue"): SENT → REVIEWED. */
export interface IssueReport { id: string; registrationId: string; studentName: string; message: string; status: 'SENT' | 'REVIEWED'; response: string; createdAt: string; reviewedAt: string | null }
export const issueReports = (eventId: string) => api<{ issues: { _id: string; registrationId?: string; studentName: string; message: string; status: IssueReport['status']; response: string; createdAt: string; reviewedAt?: string | null }[] }>(`/api/events/${enc(eventId)}/attendance-issues`)
  .then((r): IssueReport[] => r.issues.map((i) => ({ id: i._id, registrationId: String(i.registrationId ?? ''), studentName: i.studentName, message: i.message, status: i.status, response: i.response, createdAt: i.createdAt, reviewedAt: i.reviewedAt ?? null })));
export const reviewIssue = (eventId: string, issueId: string, response: string) =>
  api(`/api/events/${enc(eventId)}/attendance-issues/${enc(issueId)}`, { method: 'PATCH', body: JSON.stringify({ response }) });

export const confirmNextWaitlisted = (id: string) => api(`/api/events/${enc(id)}/waitlist/promote-next`, { method: 'POST', body: '{}' });
export const approveAttendee = (eventId: string, registrationId: string) => api(`/api/events/${enc(eventId)}/registrations/${enc(registrationId)}/approve`, { method: 'POST', body: '{}' });
export const declineAttendee = (eventId: string, registrationId: string) => api(`/api/events/${enc(eventId)}/registrations/${enc(registrationId)}/reject`, { method: 'POST', body: '{}' });

/** Speakers shown on the event page. `photo` is an /uploads path from `uploadSpeakerPhoto`. */
export type SpeakerInput = { fullName: string; title?: string; organization?: string; photo?: string; speakerType?: 'GUEST' | 'WORKSHOP' | 'PANEL' | 'TRAINER' };
export const addSpeaker = (eventId: string, s: SpeakerInput) =>
  api<{ speaker: { _id: string } }>(`/api/events/${enc(eventId)}/speakers`, { method: 'POST', body: JSON.stringify(s) });
export const removeSpeaker = (eventId: string, speakerId: string) =>
  api(`/api/events/${enc(eventId)}/speakers/${enc(speakerId)}`, { method: 'DELETE' });
/** Hosts typed in by hand, shown under "Hosted by". `username` is an optional Kintriva handle. */
export type NamedHostRole = 'CHIEF_HOST' | 'HOST' | 'CO_HOST';
export const NAMED_HOST_LABEL: Record<NamedHostRole, string> = { CHIEF_HOST: 'Chief host', HOST: 'Host', CO_HOST: 'Co-host' };
export const addNamedHost = (eventId: string, h: { role: NamedHostRole; name: string; username?: string }) =>
  api<{ host: { _id: string } }>(`/api/events/${enc(eventId)}/named-hosts`, { method: 'POST', body: JSON.stringify(h) });
export const removeNamedHost = (eventId: string, hostId: string) =>
  api(`/api/events/${enc(eventId)}/named-hosts/${enc(hostId)}`, { method: 'DELETE' });

/** Sponsors shown on the event page. `logo` is an /uploads path from `uploadSpeakerPhoto`. */
export type SponsorInput = { name: string; logo?: string; website?: string; showOnCertificate?: boolean };
export const addSponsor = (eventId: string, s: SponsorInput) =>
  api<{ sponsor: { _id: string } }>(`/api/events/${enc(eventId)}/sponsors`, { method: 'POST', body: JSON.stringify(s) });
export const removeSponsor = (eventId: string, sponsorId: string) =>
  api(`/api/events/${enc(eventId)}/sponsors/${enc(sponsorId)}`, { method: 'DELETE' });
export function uploadSpeakerPhoto(file: File) {
  const form = new FormData(); form.append('speakerPhoto', file);
  return api<Record<string, string>>('/api/events/upload', { method: 'POST', body: form }).then((r) => r.speakerPhoto ?? '');
}
