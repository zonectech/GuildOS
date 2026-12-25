import { publicProfile } from '@/lib/api/profile';
import { Badge, brandCard, C, initials, OG_SIZE, OG_TYPE, picture, shareCard } from '@/lib/og';

export const alt = 'Profile on Kintriva';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/**
 * A profile's link preview. Only what the public profile shows: the photo, the name, and the school if
 * they share it. A private profile gets the plain brand card (no name, no photo).
 */
export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  try {
    const p = await publicProfile(username);
    if (p.visibility === 'PRIVATE') return brandCard();
    const photo = await picture(p.avatar);
    return shareCard({
      kicker: 'Event passport',
      title: p.fullName,
      lines: [`@${p.username}`, p.showSchool && p.school ? p.school : ''],
      tags: [p.showSchool && p.level ? `${p.level} level` : '', p.showSchool && p.department ? p.department : ''],
      badge: <Badge src={photo} text={initials(p.fullName)} bg={C.lime} fg={C.night} round />,
      stamp: 'PASSPORT',
    });
  } catch { return brandCard(); }
}
