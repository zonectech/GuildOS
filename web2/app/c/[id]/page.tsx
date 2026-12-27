import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { api, enc } from '@/lib/api/client';
import { getCommunity } from '@/lib/api/communities';

type Props = { params: Promise<{ id: string }> };

/** The full slug behind a short link: /c/<handle> is already the slug; /c/<code> is looked up. */
async function resolveSlug(id: string): Promise<string> {
  if (/^[0-9a-f]{8}$/.test(id)) {
    try { return (await api<{ slug: string }>(`/api/communities/short/${enc(id)}`)).slug; } catch { /* a handle that looks like a code */ }
  }
  return id;
}

/**
 * A link-preview bot reads the short link itself and never follows the redirect, so /c/<id> has to
 * carry the community's own name and preview — otherwise a shared short link falls back to the generic
 * card. The og:image reuses the full community page's generated preview.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const slug = await resolveSlug(id);
  try {
    const { community } = await getCommunity(slug);
    const image = `/communities/${enc(slug)}/opengraph-image`;
    const description = community.summary || undefined;
    return {
      title: community.name,
      description,
      openGraph: { title: community.name, description, images: [image] },
      twitter: { card: 'summary_large_image', title: community.name, description, images: [image] },
    };
  } catch { return {}; }
}

/**
 * A short community link: /c/<handle> goes straight to the community, and /c/<code> (for a community
 * still on a coded address) is looked up first. The community page shows "not found" for a wrong one.
 */
export default async function ShortCommunityLink({ params }: Props) {
  const { id } = await params;
  const slug = await resolveSlug(id);
  redirect(`/communities/${enc(slug)}`);
}
