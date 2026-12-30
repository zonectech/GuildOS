/**
 * Profile (passport): your details, privacy, stamps, certificates, streaks and badges, attendance
 * issue reports, and the public view of anyone's profile. Real endpoints throughout.
 */
import { api, enc, mediaUrl } from './client';
import type { GuestVisibility, Stamp } from './types';
import { myStamps, stampsOf } from './session';

export interface Profile {
  id: string; fullName: string; email: string; username: string; avatar: string; cover: string; bio: string;
  /** One line under the name, up to 80 characters. */
  tagline: string;
  /** When they joined Kintriva (ISO date), for "On Kintriva since". */
  since: string;
  school: string; faculty: string; department: string; level: string; interests: string[]; skills: string[];
  /** Their own links (LinkedIn, GitHub, a portfolio…), shown on the profile. */
  links: string[];
  /** Privacy */
  visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED'; showSchool: boolean; showCertificates: boolean;
  /** "Public participation history": your stamps on your public profile. On by default for new accounts. */
  showHistory: boolean;
  /** Only set when the person chose to show it on their profile. */
  gender?: string;
  /** Optional, e.g. she/her; empty when not given. */
  pronouns?: string;
}
type RawProfileUser = { id: string; fullName: string; email?: string; createdAt?: string; profile?: Partial<{
  username: string; avatar: string; coverImage: string; bio: string; tagline: string; socialLinks: string[]; university: string; faculty: string; department: string; level: string; interests: string[]; skills: string[];
  profileVisibility: Profile['visibility']; showUniversity: boolean; showCertificates: boolean; showTimeline: boolean;
}> };
const toProfile = (u: RawProfileUser): Profile => {
  const p = u.profile ?? {};
  return {
    id: u.id, fullName: u.fullName, email: u.email ?? '', username: p.username ?? '', avatar: mediaUrl(p.avatar), cover: /pattern:[a-z]+$/.test(p.coverImage ?? '') ? `pattern:${(p.coverImage ?? '').split('pattern:')[1]}` : mediaUrl(p.coverImage), bio: p.bio ?? '', tagline: p.tagline ?? '', since: u.createdAt ?? '',
    school: p.university ?? '', faculty: p.faculty ?? '', department: p.department ?? '', level: p.level ?? '', interests: p.interests ?? [], skills: p.skills ?? [], links: p.socialLinks ?? [],
    visibility: p.profileVisibility ?? 'PUBLIC', showSchool: p.showUniversity !== false, showCertificates: p.showCertificates !== false, showHistory: p.showTimeline === true,
  };
};

export const myProfile = () => api<{ user: RawProfileUser }>('/api/profile').then((r) => toProfile(r.user));
export const publicProfile = (username: string) => api<{ user: RawProfileUser; gender?: string; pronouns?: string }>(`/api/profile/${enc(username)}`).then((r) => ({ ...toProfile(r.user), gender: r.gender || undefined, pronouns: r.pronouns || undefined }));

export type ProfilePatch = Partial<{ socialLinks: string[]; coverImage: string; fullName: string; username: string; bio: string; tagline: string; university: string; faculty: string; department: string; level: string; interests: string[]; skills: string[] }>;
export const updateProfile = (patch: ProfilePatch) => api<{ user: RawProfileUser }>('/api/profile', { method: 'PATCH', body: JSON.stringify(patch) }).then((r) => toProfile(r.user));
export function uploadAvatar(file: File) {
  const form = new FormData(); form.append('avatar', file);
  return api<{ user: RawProfileUser }>('/api/profile/avatar', { method: 'PATCH', body: form }).then((r) => toProfile(r.user));
}
export const updatePrivacy = (p: Partial<{ profileVisibility: Profile['visibility']; showUniversity: boolean; showCertificates: boolean; showTimeline: boolean }>) =>
  api<{ user: RawProfileUser }>('/api/profile/privacy', { method: 'PATCH', body: JSON.stringify(p) }).then((r) => toProfile(r.user));
export const guestVisibility = () => api<{ guestVisibility: GuestVisibility }>('/api/profile/me/guest-list').then((r) => r.guestVisibility);
export const setGuestVisibility = (v: GuestVisibility) => api<{ guestVisibility: GuestVisibility }>('/api/profile/me/guest-list', { method: 'PATCH', body: JSON.stringify({ guestVisibility: v }) });

/** `eventDate` is the event's own date (the same one its stamp shows); `issuedAt` is when the certificate was issued. */
export interface MyCertificate { serial: string; eventTitle: string; eventSlug: string; eventDate: string | null; communityName: string; issuedAt: string; status: string; verificationUrl: string; type?: string }
export const myCertificates = () => api<{ certificates: MyCertificate[] }>('/api/certificates/mine').then((r) => r.certificates);
export const certificatesOf = (username: string) => api<{ certificates: MyCertificate[] }>(`/api/profile/${enc(username)}/certificates`).then((r) => r.certificates);
export { myStamps, stampsOf };

/** Your registrations, for the check-in and check-out times on each stamp's record. */
export interface MyRegistration { id: string; status: string; checkInAt: string | null; checkOutAt: string | null; event: { id: string; title: string; slug: string; startDate: string | null; status: string } }
export const myRegistrations = () => api<{ registrations: { registration: Omit<MyRegistration, 'event'>; event: MyRegistration['event'] }[] }>('/api/users/me/registrations')
  .then((r): MyRegistration[] => r.registrations.map((x) => ({ ...x.registration, event: x.event })));

/* ── Progress: streaks and badges, worked out from your stamps ── */
export const BADGES = [
  { id: 'first', need: 1, label: 'First stamp', ink: 'green' as const },
  { id: 'five', need: 5, label: '5 stamps', ink: 'green' as const },
  { id: 'ten', need: 10, label: '10 stamps', ink: 'gold' as const },
  { id: 'twentyfive', need: 25, label: '25 stamps', ink: 'coral' as const },
];
/** Events attended this calendar month, and how many months in a row you've attended at least one. */
export function streak(stamps: Stamp[], now = new Date()) {
  const attended = stamps.filter((s) => s.role === 'ATTENDED' && s.date);
  const key = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const months = new Set(attended.map((s) => key(new Date(s.date!))));
  const thisMonth = attended.filter((s) => key(new Date(s.date!)) === key(now)).length;
  // The run counts back from this month (or last month, if nothing yet this month).
  let k = months.has(key(now)) ? key(now) : key(now) - 1;
  let run = 0;
  while (months.has(k)) { run++; k--; }
  return { thisMonth, monthsInARow: run };
}
/** "Regular" badges: 5 or more stamps from the same community. */
export function regulars(stamps: Stamp[]) {
  const by = new Map<string, { name: string; slug: string; count: number }>();
  for (const s of stamps) if (s.role === 'ATTENDED' && s.communitySlug) {
    const cur = by.get(s.communitySlug) ?? { name: s.communityName, slug: s.communitySlug, count: 0 };
    cur.count++; by.set(s.communitySlug, cur);
  }
  return [...by.values()].filter((c) => c.count >= 5);
}

/* ── Attendance issue reports ── */
export interface AttendanceIssue { id: string; status: 'SENT' | 'REVIEWED'; message: string; response: string; createdAt: string; reviewedAt: string | null; event: { title: string; slug: string } | null }
export const myIssues = () => api<{ issues: { _id: string; status: AttendanceIssue['status']; message: string; response: string; createdAt: string; reviewedAt: string | null; event: { title: string; slug: string } | null }[] }>('/api/events/attendance-issues/mine')
  .then((r): AttendanceIssue[] => r.issues.map((i) => ({ id: i._id, status: i.status, message: i.message, response: i.response, createdAt: i.createdAt, reviewedAt: i.reviewedAt, event: i.event })));
export const reportIssue = (eventId: string, message: string) => api(`/api/events/${enc(eventId)}/attendance-issues`, { method: 'POST', body: JSON.stringify({ message }) });

/** Private details: only you see these (never on your public profile or guest lists). */
export type Gender = '' | 'FEMALE' | 'MALE' | 'PREFER_NOT_TO_SAY';
export const GENDERS: [Exclude<Gender, ''>, string][] = [['FEMALE', 'Female'], ['MALE', 'Male'], ['PREFER_NOT_TO_SAY', 'Prefer not to say']];
export const privateDetails = () => api<{ gender: Gender; showGender: boolean; pronouns: string }>('/api/profile/me/private');
/** Optional pronouns, shown next to your name only if you fill them in. */
export const setPronouns = (pronouns: string) => api<{ pronouns: string }>('/api/profile/me/private', { method: 'PATCH', body: JSON.stringify({ pronouns }) });
/** Gender is hidden by default; `showGender` puts it on your public profile. */
export const setGender = (gender: Gender, showGender?: boolean) => api<{ gender: Gender; showGender: boolean }>('/api/profile/me/private', { method: 'PATCH', body: JSON.stringify({ gender, ...(showGender !== undefined ? { showGender } : {}) }) });
export const genderLabel = (g?: string) => GENDERS.find(([v]) => v === g)?.[1] ?? '';

/** Cover patterns a student can pick (stored as "pattern:<id>"); the first is the default. */
export const COVER_PATTERNS = [
  { id: 'waves', label: 'Waves' }, { id: 'dots', label: 'Dots' }, { id: 'grid', label: 'Grid' },
  { id: 'rings', label: 'Rings' }, { id: 'confetti', label: 'Confetti' }, { id: 'stripes', label: 'Stripes' },
] as const;
export type CoverPattern = (typeof COVER_PATTERNS)[number]['id'];
export const coverPatternOf = (cover: string): CoverPattern => {
  // Also reads covers saved before patterns were allowed through (stored as /uploads/pattern:<id>).
  const id = (cover.match(/pattern:([a-z]+)$/) ?? [])[1] ?? '';
  return (COVER_PATTERNS.find((p) => p.id === id)?.id ?? 'waves') as CoverPattern;
};
