import { api, enc, mediaUrl } from './client';

export type ChapterStatus = 'NONE' | 'PENDING' | 'MORE_INFO' | 'VERIFIED' | 'DECLINED';
export type ChapterCheck = {
  status: ChapterStatus; organization: string; logo: string; autoSponsor: boolean;
  programEmail: string; emailVerified: boolean; file: string; profileUrl: string; reviewerNote: string;
  /** The lead's verified school email for the chapter's school, and the verified chapter of the same organization there, if any. */
  school: string; schoolEmail: string; schoolEmailOk: boolean; twin: string;
};
type RawCheck = Omit<ChapterCheck, 'logo'> & { logo: string };
const toCheck = (c: RawCheck): ChapterCheck => ({ ...c, logo: mediaUrl(c.logo) });

/** Owner only: the chapter check as it stands. */
export const getChapter = (communityId: string) => api<{ chapter: RawCheck }>(`/api/communities/${enc(communityId)}/chapter`).then((r) => toCheck(r.chapter));
export const submitChapter = (communityId: string, input: { organization: string; programEmail?: string; file?: string; profileUrl?: string }) =>
  api<{ chapter: RawCheck & { codeSent?: boolean } }>(`/api/communities/${enc(communityId)}/chapter`, { method: 'POST', body: JSON.stringify(input) }).then((r) => ({ ...toCheck(r.chapter), codeSent: Boolean(r.chapter.codeSent) }));
export const resendChapterCode = (communityId: string) => api<{ sent: boolean }>(`/api/communities/${enc(communityId)}/chapter/code`, { method: 'POST', body: '{}' });
export const verifyChapterCode = (communityId: string, code: string) => api<{ verified: boolean }>(`/api/communities/${enc(communityId)}/chapter/verify`, { method: 'POST', body: JSON.stringify({ code }) });
export const saveChapterDisplay = (communityId: string, input: { logo?: string; autoSponsor?: boolean }) =>
  api<{ chapter: RawCheck }>(`/api/communities/${enc(communityId)}/chapter`, { method: 'PATCH', body: JSON.stringify(input) }).then((r) => toCheck(r.chapter));
export const clearChapter = (communityId: string) => api<{ chapter: RawCheck }>(`/api/communities/${enc(communityId)}/chapter`, { method: 'DELETE' }).then((r) => toCheck(r.chapter));

/** Organizer: hide or show the verified chapter's organization on one event. */
export const setChapterSponsorHidden = (eventId: string, hidden: boolean) => api<{ hidden: boolean }>(`/api/events/${enc(eventId)}/chapter-sponsor`, { method: 'PATCH', body: JSON.stringify({ hidden }) });

/* ── Admin ── */
export type PendingChapter = {
  id: string; name: string; slug: string; logo: string; school: string; organization: string; organizationLogo: string; lead: string;
  schoolEmail: string; schoolEmailOk: boolean; twin: string;
  proof: { programEmail: string; emailVerified: boolean; file: string; profileUrl: string; submittedAt: string | null };
};
export const pendingChapters = () => api<{ chapters: PendingChapter[] }>('/api/admin/communities/chapters/pending')
  .then((r) => r.chapters.map((c) => ({ ...c, logo: mediaUrl(c.logo), organizationLogo: mediaUrl(c.organizationLogo), proof: { ...c.proof, file: c.proof.file ? mediaUrl(c.proof.file) : '' } })));
export const decideChapter = (communityId: string, decision: 'VERIFY' | 'MORE' | 'DECLINE', note = '') =>
  api<{ status: ChapterStatus }>(`/api/admin/communities/${enc(communityId)}/chapter`, { method: 'PATCH', body: JSON.stringify({ decision, note }) });
