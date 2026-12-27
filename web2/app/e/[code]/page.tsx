import { notFound, redirect } from 'next/navigation';
import { api, enc } from '@/lib/api/client';

type Props = { params: Promise<{ code: string }> };

/** A short event link (/e/7893d3c3): sends the visitor, or a link-preview bot, on to the event page. */
export default async function ShortEventLink({ params }: Props) {
  const { code } = await params;
  if (!/^[0-9a-f]{8}$/.test(code)) notFound();
  let slug = '';
  try { slug = (await api<{ slug: string }>(`/api/events/short/${enc(code)}`)).slug; } catch { notFound(); }
  redirect(`/events/${enc(slug)}`);
}
