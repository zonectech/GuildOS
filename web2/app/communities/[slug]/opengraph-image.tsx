import { getCommunity } from '@/lib/api/communities';
import { brandCard, communityCard, OG_SIZE, OG_TYPE, picture } from '@/lib/og';

export const alt = 'Community on Kintriva';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** A community's link preview, laid out like its page: cover, logo, name, purpose, school and size (all public). */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const { community: c } = await getCommunity(slug);
    const [logo, cover] = await Promise.all([picture(c.logo), picture(c.cover)]);
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    return communityCard({
      kicker: c.verified ? 'Verified community' : 'Community',
      name: c.name,
      cover,
      logo,
      summary: c.summary,
      school: c.school,
      tags: [plural(c.memberCount, 'member'), c.eventCount ? plural(c.eventCount, 'event') : '', c.category],
    });
  } catch { return brandCard(); }
}
