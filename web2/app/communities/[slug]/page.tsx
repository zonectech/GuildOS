import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { getCommunity, memberPreview } from '@/lib/api/communities';
import { listEvents } from '@/lib/api/events';
import { isNotFound } from '@/lib/api/client';
import { communityJsonLd, jsonLd } from '@/lib/seo';
import { CommunityView, type CommunityInitial } from './view';

type Props = { params: Promise<{ slug: string }> };

/** The public copy of the community, or null if the API couldn't be reached (the browser then tries). */
async function loadCommunity(slug: string) {
  try { return await getCommunity(slug); }
  catch (e) { if (isNotFound(e)) notFound(); return null; }
}

// The link preview gets the real community name and bio. Same request as the page's (fetched once).
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const ctx = await loadCommunity(slug);
  return ctx ? { title: ctx.community.name, description: ctx.community.summary || undefined, alternates: { canonical: `/communities/${encodeURIComponent(ctx.community.slug)}` } } : { title: 'Community' };
}

export default async function CommunityPage({ params }: Props) {
  const { slug } = await params;
  // A missing community is a real 404.
  const ctx = await loadCommunity(slug);
  // An old address (from before the handle changed) moves to the current one.
  if (ctx && ctx.community.slug && ctx.community.slug !== decodeURIComponent(slug).toLowerCase()) permanentRedirect(`/communities/${ctx.community.slug}`);
  let initial: CommunityInitial | null = null;
  if (ctx) {
    const [events, faces] = await Promise.all([
      listEvents(ctx.community.id).catch(() => null),
      memberPreview(ctx.community.id).catch(() => []),
    ]);
    initial = { ctx, events, faces };
  }
  return <>{ctx ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(communityJsonLd(ctx.community)) }} /> : null}<CommunityView slug={slug} initial={initial} /></>;
}
