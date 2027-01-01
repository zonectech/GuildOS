'use client';
import { useState } from 'react';
import Link from 'next/link';
import { MailWarning } from 'lucide-react';
import { api, friendlyError } from '@/lib/api/client';
import { useSession } from '@/lib/session';
import { useToast } from '@/components/ui/toast';
import { ErrorNote, inputCls, PasswordField } from '@/components/auth/auth-bits';
import { Btn } from '@/components/ui/bits';

/** "Resend link": sends the verification email again, then waits a minute before allowing another. */
export function ResendVerification({ email, className = '' }: { email: string; className?: string }) {
  const toast = useToast();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  async function send() {
    setState('sending');
    try { await api('/api/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email }) }); toast(`Sent. Check ${email} (and spam).`); setState('sent'); setTimeout(() => setState('idle'), 60_000); }
    catch (e) { toast(friendlyError(e)); setState('idle'); }
  }
  return (
    <button type="button" onClick={() => void send()} disabled={state !== 'idle'} className={`font-semibold underline underline-offset-2 disabled:no-underline disabled:opacity-70 ${className}`}>
      {state === 'sending' ? 'Sending…' : state === 'sent' ? 'Link sent' : 'Resend link'}
    </button>
  );
}

/**
 * For signed-in people who haven't confirmed their email. They can browse and register as usual;
 * certificates and starting a community wait until they verify.
 */
export function VerifyEmailBanner({ onDismiss }: { onDismiss?: () => void }) {
  const { user } = useSession();
  if (!user || user.emailVerified !== false) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 bg-[color-mix(in_srgb,var(--gold)_32%,var(--surface))] px-4 py-2.5 text-center text-[15px] font-semibold text-ink">
      <MailWarning size={16} className="shrink-0" />
      <span>Verify your email to get certificates and start a community. We sent a link to <b>{user.email}</b>.</span>
      <ResendVerification email={user.email} />
      <Link href="/me/edit#email" className="font-semibold underline underline-offset-2">Wrong email?</Link>
      {onDismiss ? <button type="button" onClick={onDismiss} className="font-semibold text-muted underline underline-offset-2">Not now</button> : null}
    </div>
  );
}

/**
 * Your email, in Settings. A typo at sign-up used to leave the account stuck unverified, so while the
 * address isn't verified yet it can be corrected here (with the password); a verified one stays as it is.
 */
export function ChangeEmail() {
  const { user, setUser } = useSession();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user) return null;
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email.trim()) && password.length > 0;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true); setError('');
    try {
      const r = await api<{ user?: { email?: string } }>('/api/auth/change-email', { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) });
      setUser({ ...user, email: r.user?.email ?? email.trim().toLowerCase() });
      setEmail(''); setPassword('');
      toast('Email changed. Check your inbox, and spam, for the new link.');
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }
  return (
    <section id="email" className="flex scroll-mt-28 flex-col gap-3 rounded-none border-2 border-line bg-surface p-5">
      <h2 className="text-[17px] font-extrabold">Email</h2>
      <p className="text-[16px]"><b>{user.email}</b> <span className="text-muted">· {user.emailVerified === false ? 'not verified yet' : 'verified'}</span></p>
      {user.emailVerified === false ? (
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
          <p className="text-[15px] text-muted">Typed it wrong? Enter the right address and your password, and we&apos;ll send a new link there.</p>
          <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">New email</span><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" className={inputCls} /></label>
          <PasswordField label="Your password" autoComplete="current-password" rules={false} value={password} onChange={setPassword} />
          <ErrorNote text={error} />
          <div><Btn type="submit" disabled={busy || !ok}>{busy ? 'Changing…' : 'Change email'}</Btn></div>
        </form>
      ) : null}
    </section>
  );
}
