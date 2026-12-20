'use client';

import { useEffect, useRef, useState } from 'react';
import { Notice } from '@/components/layout/page';
import { useParams, useRouter } from 'next/navigation';
import { joinByInvite } from '@/lib/api/communities';
import { useLoginGate, useSession } from '@/lib/session';
import { Btn } from '@/components/ui/bits';

export default function JoinByInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { user, loading, unreachable } = useSession();
  const gate = useLoginGate('/communities/join/' + token);
  const attempted = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (loading || attempted.current || !user) return; // signed out: useLoginGate sends you to sign in
    attempted.current = true;
    joinByInvite(token)
      .then((result) => router.replace(result.community?.slug ? '/communities/' + result.community.slug : '/communities'))
      .catch((e: Error) => setError(e.message || 'This invite link is no longer available.'));
  }, [loading, user, token, router]);

  if (!user && unreachable) return gate;
  return (
    error ? <div role="alert"><Notice eyebrow="Community invite" title="Couldn’t join this community." body={error} actions={<><Btn href="/communities">Browse communities</Btn><Btn kind="secondary" href="/events">Back to events</Btn></>} /></div>
      : <div aria-busy="true"><Notice eyebrow="Community invite" title="Joining community…" body="We’re checking your invite." /></div>
  );
}
