import { API_BASE_URL, api, enc, mediaUrl } from './client';
import type { Community, Event, EventDetail, Registration } from './types';

/* ── What the backend sends (only the fields we use) ── */
type RawEvent = {
  waitlistEnabled?: boolean; whatToBring?: string;
  tags?: string[];
  registrationQuestions?: EventDetail['registrationQuestions'];
  _id: string; slug: string; title: string; type: string; typeLabel?: string; status: Event['status']; mode: Event['mode'];
  shortDescription?: string; description?: string; bannerImage?: string; startDate: string | null; endDate: string | null; timezone?: string;
  venue?: string; address?: string; state?: string; communityId: string; communityName?: string; communitySlug?: string; communityUniversity?: string; communityCategory?: string; communityLogo?: string;
  registrationCount?: number; checkedInCount?: number; completedCount?: number; capacity?: number; certificateOffer?: Event['certificate'];
  cancellationReason?: string; registrationPolicy?: Event['registrationPolicy']; registrationClosed?: boolean; registrationDeadline?: string | null;
  shareCaption?: string;
  attendanceSource?: 'GUILDOS' | 'EXTERNAL'; attendanceFinalizedAt?: string | null; finalizesAt?: string | null; partnerRegistrationUrl?: string; partnerRegistrationLabel?: string; days?: unknown[];
};
type RawRegistration = { _id: string; status: Registration['status']; qrToken: string; passCode?: string; checkInAt: string | null; checkOutAt: string | null; answers?: Registration['answers']; attendanceMode?: Registration['attendanceMode'] };
type RawDetail = {
  event: RawEvent;
  community: { id: string; name: string; slug: string; logo: string; verificationStatus: string; shortDescription?: string; category?: string; university?: string; memberCount?: number; eventCount?: number } | null;
  viewerRegistration: RawRegistration | null;
  viewerCertificateSerial?: string | null;
  attendance?: { finalized: boolean; viewerAttended: boolean; finalizesAt?: string | null };
  viewerFeedback?: { rating: number; comment: string } | null;
  canManage: boolean;
  canScan?: boolean;
  viewerIsHelper?: boolean;
  viewerIsCommunityVolunteer?: boolean;
  viewerDuty?: { duty: string; note: string; reportAt: string | null } | null;
  organizer?: { id: string; name: string; username: string; avatar?: string } | null;
  personCoHosts?: { id: string; name: string; username: string; avatar?: string }[];
  namedHosts?: { id: string; role: 'CHIEF_HOST' | 'HOST' | 'CO_HOST'; name: string; username?: string; avatar?: string }[];
  viewerPersonHostInvite?: { id: string } | null;
  viewerPartnershipInvite?: { partnershipId: string; communityName: string } | null;
  certificateOffer: Event['certificate'];
  viewerBookmarked?: boolean;
  speakers?: { _id: string; fullName: string; title: string; organization: string; photo: string; speakerType?: string }[];
  sponsors?: { _id: string; name: string; logo?: string; website?: string; showOnCertificate?: boolean }[];
  chapterSponsor?: { name: string; logo?: string; hidden?: boolean } | null;
  coHosts?: { partnershipId: string; name: string; slug: string; logo: string }[];
};

function toEvent(e: RawEvent, community?: RawDetail['community']): Event {
  const host: Community = {
    id: community?.id ?? e.communityId,
    name: community?.name ?? e.communityName ?? 'Community',
    slug: community?.slug ?? e.communitySlug ?? '',
    logo: mediaUrl(community?.logo ?? e.communityLogo),
    school: community?.university ?? e.communityUniversity,
    verified: (community?.verificationStatus ?? 'VERIFIED') === 'VERIFIED',
    bio: community?.shortDescription,
    category: community?.category ?? e.communityCategory,
    memberCount: community?.memberCount,
    eventCount: community?.eventCount,
  };
  const external = e.attendanceSource === 'EXTERNAL' && e.partnerRegistrationUrl;
  return {
    // "Other" events show the organizer's own word for them.
    id: e._id, slug: e.slug, title: e.title, type: e.type === 'OTHER' && e.typeLabel ? e.typeLabel : e.type, status: e.status, mode: e.mode,
    summary: e.shortDescription ?? '', description: e.description ?? '', cover: mediaUrl(e.bannerImage),
    startDate: e.startDate, endDate: e.endDate, timezone: e.timezone || 'Africa/Lagos', venue: e.venue ?? '', directions: e.address ?? '', state: e.state ?? '',
    community: host,
    tags: e.tags ?? [], waitlistEnabled: Boolean(e.waitlistEnabled), whatToBring: e.whatToBring ?? '',
    goingCount: e.registrationCount ?? 0, checkedInCount: e.checkedInCount ?? 0, attendedCount: e.completedCount ?? 0, capacity: e.capacity ?? 0,
    certificate: e.certificateOffer ?? 'NONE', cancellationReason: e.cancellationReason ?? '',
    registrationPolicy: e.registrationPolicy ?? 'OPEN', registrationClosed: Boolean(e.registrationClosed), registrationDeadline: e.registrationDeadline ?? null,
    externalRegistration: external ? { url: e.partnerRegistrationUrl as string, label: e.partnerRegistrationLabel || 'the partner site' } : null,
    external: e.attendanceSource === 'EXTERNAL', finalized: Boolean(e.attendanceFinalizedAt), finalizesAt: e.finalizesAt ?? null,
    multiDay: (e.days ?? []).length > 1,
    shareCaption: e.shareCaption ?? '',
  };
}

const toRegistration = (r: RawRegistration | null): Registration | null =>
  r ? { id: r._id, status: r.status, qrToken: r.qrToken, passCode: r.passCode, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, answers: r.answers ?? [], attendanceMode: r.attendanceMode ?? null } : null;

/* ── Real endpoints ── */
/** All public events, or one community's (including events it co-hosted). */
export async function listEvents(communityId?: string): Promise<Event[]> {
  const r = await api<{ events: RawEvent[] }>(communityId ? `/api/events?communityId=${enc(communityId)}&includeCoHosted=true` : '/api/events');
  return r.events.map((e) => toEvent(e));
}

/** How each speaker type reads on the event page. */
const SPEAKER_ROLES: Record<string, string> = { GUEST: 'Guest speaker', WORKSHOP: 'Workshop lead', PANEL: 'Panelist', TRAINER: 'Trainer' };

export async function getEvent(slug: string): Promise<EventDetail> {
  const r = await api<RawDetail>(`/api/events/${enc(slug)}`);
  return {
    event: { ...toEvent(r.event, r.community), finalized: Boolean(r.attendance?.finalized ?? r.event.attendanceFinalizedAt), finalizesAt: r.attendance?.finalizesAt ?? null, certificate: r.certificateOffer ?? r.event.certificateOffer ?? 'NONE' },
    registrationQuestions: r.event.registrationQuestions ?? [],
    viewerRegistration: toRegistration(r.viewerRegistration),
    viewerCertificateSerial: r.viewerCertificateSerial ?? null,
    viewerAttended: Boolean(r.attendance?.viewerAttended),
    viewerRating: r.viewerFeedback ?? null,
    canManage: r.canManage,
    canScan: Boolean(r.canScan),
    viewerIsHelper: Boolean(r.viewerIsHelper),
    viewerIsCommunityVolunteer: Boolean(r.viewerIsCommunityVolunteer),
    viewerDuty: r.viewerDuty ?? null,
    organizer: r.organizer ? { ...r.organizer, avatar: mediaUrl(r.organizer.avatar) } : null,
    personCoHosts: (r.personCoHosts ?? []).map((p) => ({ ...p, avatar: mediaUrl(p.avatar) })),
    namedHosts: (r.namedHosts ?? []).map((h) => ({ id: h.id, role: h.role, name: h.name, username: h.username ?? '', avatar: mediaUrl(h.avatar) })),
    viewerPersonHostInvite: r.viewerPersonHostInvite ?? null,
    viewerPartnershipInvite: r.viewerPartnershipInvite ?? null,
    saved: Boolean(r.viewerBookmarked),
    speakers: (r.speakers ?? []).map((s) => ({ id: s._id, name: s.fullName, title: s.title, organization: s.organization, photo: mediaUrl(s.photo), role: SPEAKER_ROLES[s.speakerType ?? ''] ?? '' })),
    chapterSponsor: r.chapterSponsor ? { name: r.chapterSponsor.name, logo: mediaUrl(r.chapterSponsor.logo), hidden: Boolean(r.chapterSponsor.hidden) } : null,
    sponsors: (r.sponsors ?? []).map((s) => ({ id: s._id, name: s.name, logo: mediaUrl(s.logo), website: /^https:\/\//i.test(s.website ?? '') ? s.website ?? '' : '', onCertificate: Boolean(s.showOnCertificate) })),
    coHosts: (r.coHosts ?? []).map((c) => ({ id: c.partnershipId, name: c.name, slug: c.slug, logo: mediaUrl(c.logo), verified: true })),
    contacts: ((r.event as RawEvent & { contacts?: EventDetail['contacts'] }).contacts ?? []),
  };
}

/** Every event the signed-in person can run, drafts included (across their communities and co-hosts). */
/** One of the viewer's upcoming jobs on an event team. */
export interface MyDuty {
  event: { id: string; slug: string; title: string; startDate: string | null; endDate: string | null; venue: string; timezone: string };
  duty: string; note: string; reportAt: string | null; volunteer: boolean;
}
export const myDuties = () => api<{ duties: MyDuty[] }>('/api/events/duties/mine').then((r) => r.duties);

export async function hostedEvents(): Promise<Event[]> {
  const r = await api<{ events: RawEvent[] }>('/api/events/hosting');
  return r.events.map((e) => toEvent(e));
}

export async function calendarFeedUrl(): Promise<string> {
  const r = await api<{ path: string }>('/api/events/calendar-feed');
  return `${API_BASE_URL}${r.path}`;
}

export async function register(eventId: string, answers: Record<string, string> = {}, inviteToken?: string, attendanceMode?: 'ONLINE' | 'PHYSICAL'): Promise<Registration> {
  const r = await api<{ registration: RawRegistration }>(`/api/events/${enc(eventId)}/register`, { method: 'POST', body: JSON.stringify({ answers, ...(inviteToken ? { inviteToken } : {}), ...(attendanceMode ? { attendanceMode } : {}) }) });
  return toRegistration(r.registration) as Registration;
}
/** Online attendees check themselves in when they join; the meeting link comes back with it. */
export async function selfCheckIn(eventId: string): Promise<{ registration: Registration; meetingLink: string }> {
  const r = await api<{ registration: RawRegistration; meetingLink?: string }>(`/api/events/${enc(eventId)}/attendance/self-check-in`, { method: 'POST', body: '{}' });
  return { registration: toRegistration(r.registration) as Registration, meetingLink: r.meetingLink ?? '' };
}
/** Online attendees check themselves out after the end time, so the event counts. */
export async function selfCheckOut(eventId: string): Promise<Registration> {
  const r = await api<{ registration: RawRegistration }>(`/api/events/${enc(eventId)}/attendance/self-check-out`, { method: 'POST', body: '{}' });
  return toRegistration(r.registration) as Registration;
}
export const cancelPlace = (eventId: string) => api(`/api/events/${enc(eventId)}/register`, { method: 'DELETE' });
export async function updateRegistrationAnswers(eventId: string, answers: Record<string, string>): Promise<Registration> {
  const r = await api<{ registration: RawRegistration }>(`/api/events/${enc(eventId)}/register/answers`, { method: 'PATCH', body: JSON.stringify({ answers }) });
  return toRegistration(r.registration) as Registration;
}
export const partnerOpened = (eventId: string) => api(`/api/events/${enc(eventId)}/partner-opened`, { method: 'POST', body: '{}' });
export const toggleSaved = (eventId: string) => api<{ bookmarked: boolean }>(`/api/events/${enc(eventId)}/bookmark`, { method: 'POST' });
export const rateEvent = (eventId: string, rating: number, comment = '') =>
  api<{ feedback: { rating: number; comment: string } }>(`/api/events/${enc(eventId)}/feedback`, { method: 'POST', body: JSON.stringify({ rating, comment }) });

/* ── Your lists ── */
type RawGoing = { registration: { id: string; status: string; qrToken?: string; passCode?: string; checkInAt: string | null; checkOutAt: string | null; attended?: boolean; attendanceMode?: 'ONLINE' | 'PHYSICAL' | null }; event: Omit<RawEvent, '_id'> & { id: string } };
/** Events you registered for, with how it went (registered, checked in, attended, missed). */
/** One of your registrations: the event, where you stand, and your pass (for showing it offline). */
export type GoingRow = { event: Event; status: string; checkInAt: string | null; attended: boolean; pass: { qrToken: string; passCode: string } | null };
export async function goingEvents(): Promise<GoingRow[]> {
  const r = await api<{ registrations: RawGoing[] }>('/api/users/me/registrations');
  return r.registrations.filter((x) => !['CANCELLED', 'REJECTED'].includes(x.registration.status))
    .map((x) => ({ event: toEvent({ ...x.event, _id: x.event.id } as RawEvent), status: x.registration.status, checkInAt: x.registration.checkInAt, attended: Boolean(x.registration.attended), pass: x.registration.qrToken && !joinsOnline(x) ? { qrToken: x.registration.qrToken, passCode: x.registration.passCode ?? '' } : null }));
}
/** Online attendees join from the event page, so they have no door pass to show. */
function joinsOnline(x: RawGoing) {
  return x.event.mode === 'VIRTUAL' || (x.event.mode === 'HYBRID' && x.registration.attendanceMode === 'ONLINE');
}
/** Events you saved for later. */
export async function savedEvents(): Promise<Event[]> {
  const r = await api<{ events: RawEvent[] }>('/api/events/bookmarks/mine');
  return r.events.map((e) => toEvent(e));
}
