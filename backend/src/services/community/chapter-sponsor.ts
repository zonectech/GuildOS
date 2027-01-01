/* Kept apart from chapter.service so event code can use it without an import cycle. */
type ChapterSource = { chapterStatus?: string; parentOrganization?: string; parentOrganizationLogo?: string; chapterAutoSponsor?: boolean } | null | undefined;
/** The automatic sponsor row for a verified chapter's event, or null. */
export function chapterSponsorFor(community: ChapterSource, event: { hideChapterSponsor?: boolean }) {
  if (!community || community.chapterStatus !== 'VERIFIED' || !community.parentOrganization || community.chapterAutoSponsor === false) return null;
  return { _id: 'chapter', name: community.parentOrganization, logo: community.parentOrganizationLogo ?? '', website: '', auto: true, hidden: Boolean(event.hideChapterSponsor) };
}
