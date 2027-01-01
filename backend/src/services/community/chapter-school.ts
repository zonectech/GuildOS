import { CommunityModel } from '../../models/community.model';
import { UserModel } from '../../models/user.model';
import { schoolEmailVerification } from '../community-access.service';
import { findInstitutionByName, institutionAcceptsEmail } from '../institution.service';

const exact = (s: string) => new RegExp(`^${s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

/**
 * A chapter lead must show they're a student at the chapter's school with a verified school email.
 * A school email they signed up with already counts, and a verified one stays verified.
 * Where the school's email domains aren't known yet, any verified school email counts and the
 * reviewer sees the address.
 */
export async function chapterLeadSchool(userId: string, university: string) {
  const user = await UserModel.findById(userId).select('email emailVerified communityAccessEmail communityAccessEmailVerified').lean();
  const proof = schoolEmailVerification(user ?? {});
  if (!proof.verified) return { email: '', ok: false };
  const institution = await findInstitutionByName(university);
  const ok = institution?.emailDomains?.length ? institutionAcceptsEmail(institution, proof.email) : true;
  return { email: proof.email, ok };
}

export const schoolEmailNeeded = (university: string) =>
  `Verify your ${university || 'school'} email first. A school email from the chapter's school shows you're a student there.`;

/** The verified chapter of the same organization at the same school, if there is one. One per school. */
export async function verifiedChapterTwin(university: string, organization: string, excludeId?: string) {
  if (!university.trim() || !organization.trim()) return null;
  return CommunityModel.findOne({
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    chapterStatus: 'VERIFIED', archivedAt: null,
    university: exact(university), parentOrganization: exact(organization),
  }).select('name slug').lean();
}

export const twinMessage = (twin: { name: string }, organization: string, university: string) =>
  `${twin.name} is already the verified ${organization} chapter at ${university}. Only one chapter per school can be verified.`;
