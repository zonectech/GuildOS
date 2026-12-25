import { getCommunity } from '@/lib/api/communities';
import { Badge, brandCard, C, initials, OG_SIZE, OG_TYPE, picture, shareCard } from '@/lib/og';

export const alt = 'Community on Kintriva';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** A community's link preview: its logo, name, school and size (all public). */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const { community: c } = await getCommunity(slug);
    const logo = await picture(c.logo);
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    return shareCard({
      kicker: c.verified ? 'Verified community' : 'Community',
      title: c.name,
      lines: [c.summary, c.school],
      tags: [plural(c.memberCount, 'member'), c.eventCount ? plural(c.eventCount, 'event') : '', c.category],
      badge: <Badge src={logo} text={initials(c.name)} bg={C.deep} />,
      stamp: 'JOIN',
    });
  } catch { return brandCard(); }
}
