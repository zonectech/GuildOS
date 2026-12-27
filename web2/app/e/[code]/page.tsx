import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { api, enc } from '@/lib/api/client';
import { getEvent } from '@/lib/api/events';

type Props = { params: Promise<{ code: string }> };

/** The full slug behind a short code, or null when the code is malformed or unknown. */
async function resolveSlug(code: string): Promise<string | null> {
  if (!/^[0-9a-f]{8}$/.test(code)) return null;
  try { return (await api<{ slug: string }>(`/api/events/short/${enc(code)}`)).slug; } catch { return null; }
}

/**
 * A link-preview bot reads the short link itself and never follows the redirect, so /e/<code> has to
 * carry the event's own title and flyer — otherwise a shared short link falls back to the generic card.
 * The og:image reuses the full event page's generated preview.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const slug = await resolveSlug(code);
  if (!slug) return {};
  try {
    const { event } = await getEvent(slug);
    const image = `/events/${enc(slug)}/opengraph-image`;
    const description = event.summary || undefined;
    return {
      title: event.title,
      description,
      openGraph: { title: event.title, description, images: [image] },
      twitter: { card: 'summary_large_image', title: event.title, description, images: [image] },
    };
  } catch { return {}; }
}

/** A short event link (/e/7893d3c3): sends the visitor on to the event page. */
export default async function ShortEventLink({ params }: Props) {
  const { code } = await params;
  const slug = await resolveSlug(code);
  if (!slug) notFound();
  redirect(`/events/${enc(slug)}`);
}
