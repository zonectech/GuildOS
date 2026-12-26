import { UserModel } from '../models/user.model';

/** The name printed on certificates: the one the student set for certificates, else their account name. */
export function certificateNameFrom(user: { fullName: string; certificateName?: string | null }) {
  return user.certificateName?.trim() || user.fullName;
}

/** The same, for code that only has a public user (no certificateName on it). */
export async function certificateNameForId(userId: unknown, fallback: string) {
  const user = await UserModel.findById(userId).select('certificateName').lean().catch(() => null);
  return user?.certificateName?.trim() || fallback;
}

/** Letters (any script), spaces, hyphens, apostrophes and full stops, 2 to 100 characters. */
export function cleanCertificateName(raw: unknown) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  if (name.length < 2 || name.length > 100) throw new Error('Use 2 to 100 characters for the name on certificates');
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'\u2019-]*$/u.test(name)) throw new Error('Use letters, spaces, hyphens and apostrophes only');
  return name;
}
