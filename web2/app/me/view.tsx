'use client';
import { ErrorState } from '@/components/ui/error-state';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, Link2, Pencil } from 'lucide-react';
import { myCertificates, myIssues, myProfile, myRegistrations, myStamps, privateDetails } from '@/lib/api/profile';
import { myMemberships } from '@/lib/api/communities';
import { useLoginGate, useSession } from '@/lib/session';
import { remember, remembered } from '@/lib/remember';
import { Passport, type PassportData } from '@/components/profile/passport';
import { Btn } from '@/components/ui/bits';
import { Band, PageHero, Rail } from '@/components/layout/page';
import { useToast } from '@/components/ui/toast';

/** Your own passport, with everything (privacy only applies to what others see). */
export function MyPassport() {
  const router = useRouter();
  const { user, loading } = useSession();
  const toast = useToast();
  // The short link people can share: kintriva.app/username opens the public profile.
  const copyProfileLink = async (username: string) => {
    const url = `${window.location.origin}/${username}`;
    try { if (navigator.share) await navigator.share({ url, title: 'My Kintriva profile' }); else { await navigator.clipboard.writeText(url); toast('Profile link copied'); } } catch { /* closed the share sheet */ }
  };
  const [data, setData] = useState<PassportData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    if (!user) return;
    const kept = remembered<PassportData>(`passport:${user.id}`);
    if (kept) setData((d) => d ?? kept);
    try {
      const [base, priv] = await Promise.all([myProfile(), privateDetails().catch(() => null)]);
      const profile = { ...base, pronouns: priv?.pronouns || undefined };
      setData((d) => ({ profile, stamps: d?.stamps ?? null, certificates: d?.certificates ?? null, communities: d?.communities ?? null, registrations: d?.registrations, issues: d?.issues }));
      const [stamps, certificates, communities, registrations, issues] = await Promise.all([
        myStamps(profile.username || undefined).catch(() => []),
        myCertificates().catch(() => []), myMemberships(user.id).catch(() => []), myRegistrations().catch(() => []), myIssues().catch(() => []),
      ]);
      const next = { profile, stamps, certificates, communities, registrations, issues };
      setData(next); remember(`passport:${user.id}`, next);
    } catch (e) { if (!kept) setError(e); }
  }, [user]);
  const gate = useLoginGate('/me');
  useEffect(() => { void load(); }, [load]);

  if (!user) return gate;
  if (error && !data) return <ErrorState error={error} title="Your passport didn’t load" onRetry={() => { setError(null); void load(); }} />;
  return (
    <>
    <PageHero width="medium" id="me-h" eyebrow="You · Passport" title={<>Your record, <em>stamp by stamp.</em></>} lead="Every event you check in to leaves a stamp here. This is what others see when you share your profile."
      actions={<>
        {data?.profile.username ? <Btn kind="secondary" href={`/u/${data.profile.username}?preview=1`}><Eye size={15} />See what others see</Btn> : null}
        {data?.profile.username ? <Btn kind="secondary" onClick={() => void copyProfileLink(data.profile.username)}><Link2 size={15} />Share profile</Btn> : null}
        <Btn kind="secondary" href="/me/edit"><Pencil size={15} />Edit profile</Btn>
      </>} />
    <Rail width="medium" group="you" />
    <Band width="medium" tight inner="flex flex-col gap-5 pb-12">
      {data ? <Passport data={data} mode="owner" onIssueSent={(stamp, message) => {
        // Show it straight away, then refresh from the server.
        setData((d) => (d ? { ...d, issues: [{ id: `new-${Date.now()}`, status: 'SENT', message, response: '', createdAt: new Date().toISOString(), reviewedAt: null, event: { title: stamp.eventTitle, slug: stamp.eventSlug } }, ...(d.issues ?? [])] } : d));
        void load();
      }} /> : <div className="shimmer h-[520px] rounded-none" />}
    </Band>
    </>
  );
}
