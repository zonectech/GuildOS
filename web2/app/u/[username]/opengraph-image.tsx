import { certificatesOf, publicProfile, stampsOf } from '@/lib/api/profile';
import { brandCard, communityCard, OG_SIZE, OG_TYPE, picture } from '@/lib/og';

export const alt = 'Profile on Kintriva';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * A profile's link preview, laid out like the profile page: cover, round photo, name, @handle, school,
 * and how many stamps and certificates they have. Only what the public profile shows: the school only if
 * they share it, counts only for the parts they made public. A private profile gets the plain brand card.
 */
export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  try {
    const p = await publicProfile(username);
    if (p.visibility === 'PRIVATE') return brandCard();
    const [photo, cover, stamps, certs] = await Promise.all([
      picture(p.avatar),
      p.cover && !p.cover.startsWith('pattern:') ? picture(p.cover) : Promise.resolve(''),
      p.showHistory ? stampsOf(p.username).catch(() => null) : Promise.resolve(null),
      p.showCertificates ? certificatesOf(p.username).catch(() => null) : Promise.resolve(null),
    ]);
    const attended = stamps ? stamps.filter((s) => s.role === 'ATTENDED').length : null;
    return communityCard({
      kicker: 'Event passport',
      name: p.fullName,
      handle: `@${p.username}`,
      cover,
      logo: photo,
      round: true,
      school: p.showSchool ? p.school : '',
      // Counts show only once there is something to count; a 0 reads as a blank record.
      tags: [attended ? plural(attended, 'stamp') : '', certs?.length ? plural(certs.length, 'certificate') : '', p.showSchool && p.level ? `${p.level} level` : ''],
    });
  } catch { return brandCard(); }
}
