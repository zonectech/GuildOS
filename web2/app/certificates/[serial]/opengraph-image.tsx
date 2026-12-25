import { verifyCertificate } from '@/lib/api/public';
import { Badge, brandCard, C, initials, OG_SIZE, OG_TYPE, shareCard } from '@/lib/og';

export const alt = 'Certificate on Kintriva';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** A certificate's link preview: who holds it, for which event, and whether it's valid (the page is public). */
export default async function Image({ params }: { params: Promise<{ serial: string }> }) {
  const { serial } = await params;
  try {
    const c = await verifyCertificate(serial);
    const year = c.issuedAt ? String(new Date(c.issuedAt).getFullYear()) : '';
    return shareCard({
      kicker: c.verified ? 'Verified certificate' : 'Certificate',
      title: c.attendeeName,
      lines: [c.eventTitle, `Issued by ${c.communityName}`],
      tags: [year, c.university],
      badge: <Badge text={initials(c.attendeeName)} bg={c.verified ? C.lime : C.paper} fg={C.night} round />,
      stamp: c.verified ? 'VALID' : c.status.slice(0, 9),
      muted: !c.verified,
    });
  } catch { return brandCard(); }
}
