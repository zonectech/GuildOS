'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Notice } from '@/components/layout/page';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, friendlyError } from '@/lib/api/client';
import { safeNext } from '@/lib/next-path';
import { useSession } from '@/lib/session';
import { GOOGLE_NEXT_KEY } from '@/components/auth/google';
import { Btn } from '@/components/ui/bits';

/**
 * Where Google sends people back. The API swaps Google's code for a session (cookies), then you go
 * where you were heading: onboarding first for a new account.
 */
function Finish() {
  const params = useSearchParams();
  const router = useRouter();
  const { reload } = useSession();
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get('code');
    const state = params.get('state');
    if (params.get('error')) { setError('Google sign-in was cancelled.'); return; }
    if (!code || !state) { setError('This sign-in link is incomplete. Try again.'); return; }
    let next = '';
    try { next = sessionStorage.getItem(GOOGLE_NEXT_KEY) ?? ''; sessionStorage.removeItem(GOOGLE_NEXT_KEY); } catch { /* storage blocked */ }
    api<{ user: { profileComplete?: boolean } }>(`/api/oauth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`)
      .then(async (r) => {
        await reload();
        const target = safeNext(next);
        router.replace(r.user?.profileComplete === false ? `/onboarding${next ? `?next=${encodeURIComponent(target)}` : ''}` : target);
      })
      .catch((e) => setError(friendlyError(e)));
  }, [params, reload, router]);

  if (error) {
    return (
      <div role="alert" className="w-full"><Notice eyebrow="Google sign-in" title="Couldn’t sign you in with Google." body={error} actions={<Btn href="/login">Back to sign in</Btn>} /></div>
    );
  }
  return (
    <div className="w-full" aria-busy="true">
      <Notice eyebrow="Google sign-in" title="Signing you in…" body="One moment while we finish with Google." />
    </div>
  );
}

export default function GoogleCallbackPage() {
  return (
    <Suspense fallback={null}><Finish /></Suspense>
  );
}
