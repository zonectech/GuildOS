import { redirect } from 'next/navigation';
import { api, enc } from '@/lib/api/client';

type Props = { params: Promise<{ id: string }> };

/**
 * A short community link: /c/<handle> goes straight to the community, and /c/<code> (for a community
 * still on a coded address) is looked up first. The community page shows "not found" for a wrong one.
 */
export default async function ShortCommunityLink({ params }: Props) {
  const { id } = await params;
  let slug = id;
  if (/^[0-9a-f]{8}$/.test(id)) {
    try { slug = (await api<{ slug: string }>(`/api/communities/short/${enc(id)}`)).slug; } catch { /* a handle that looks like a code */ }
  }
  redirect(`/communities/${enc(slug)}`);
}
