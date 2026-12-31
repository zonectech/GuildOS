'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import * as m from 'motion/react-m';
import { MailCheck } from 'lucide-react';
import { safeNext } from '@/lib/next-path';
import { api } from '@/lib/api/client';
import { useSession } from '@/lib/session';
import { spring } from '@/lib/motion';
import { Btn } from '@/components/ui/bits';
import { GoogleButton, OrDivider } from '@/components/auth/google';
import { AuthCard, ErrorNote, inputCls, PasswordField, passwordOk } from '@/components/auth/auth-bits';
import { useToast } from '@/components/ui/toast';
import { Opt, Req } from '@/components/ui/req';

/** Create an account. Same accounts and cookies as the current site. */
function SignupForm() {
  const router = useRouter();
  const toast = useToast();
  const next = useSearchParams().get('next');
  const { user, loading, reload } = useSession();
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', password: '', university: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  // Browsers accept "name@gmail" as an email; nothing can be delivered there, so ask for the ending too.
  const [emailTouched, setEmailTouched] = useState(false);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(f.email.trim());
  const emailError = emailTouched && f.email.trim() && !emailOk ? 'Enter a full email address, like name@gmail.com' : '';
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  // Say what's still missing, rather than leaving a greyed-out button to guess at.
  const missing = [!f.firstName.trim() ? 'your first name' : '', !f.lastName.trim() ? 'your last name' : '', !emailOk ? 'a full email' : '', !passwordOk(f.password) ? 'a password that meets every rule' : ''].filter(Boolean);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ fullName: `${f.firstName.trim()} ${f.lastName.trim()}`, email: f.email.trim(), password: f.password, university: f.university.trim() }) });
      await reload();
      setSent(f.email.trim());
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to create your account'); }
    finally { setBusy(false); }
  }
  const resend = () => api('/api/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email: sent }) }).then(() => toast('Sent again')).catch((e: Error) => toast(e.message));

  useEffect(() => {
    if (!loading && user && !sent) router.replace(safeNext(next));
  }, [loading, user, sent, next, router]);

  if (sent) {
    return (
      <AuthCard stamp="Welcome" title="Check your email" lead={<>We sent a link to <b className="text-ink">{sent}</b>. You can browse and register for events now; verify your email to get certificates and to start a community.</>}>
        <m.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy} className="mx-auto grid size-14 place-items-center rounded-full bg-tint text-green-text"><MailCheck size={26} /></m.span>
        <Btn size="lg" wide onClick={() => router.replace(`/onboarding${safeNext(next, '') ? `?next=${encodeURIComponent(safeNext(next, ''))}` : ''}`)}>Set up your profile</Btn>
        <p className="text-center text-[15px] text-muted">No email? Check spam, or <button type="button" onClick={() => void resend()} className="font-semibold text-green-text hover:underline">send it again</button>. Typed it wrong? <Link href="/me/edit#email" className="font-semibold text-green-text hover:underline">Change it</Link>.</p>
      </AuthCard>
    );
  }
  if (loading || user) return <div role="status" className="px-4 py-20 text-center text-[15px] text-muted">Checking your account…</div>;

  return (
    <AuthCard stamp="Your first stamp" title="Create your account" lead="Register for events, check in with a QR pass, and collect a stamp for every event you attend." onSubmit={submit}>
      <GoogleButton next={next} />
      <OrDivider />
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">First name<Req /></span><input required autoComplete="given-name" maxLength={40} value={f.firstName} onChange={(e) => set('firstName', e.target.value)} className={inputCls} /></label>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Last name<Req /></span><input required autoComplete="family-name" maxLength={40} value={f.lastName} onChange={(e) => set('lastName', e.target.value)} className={inputCls} /></label>
      </div>
      <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Email<Req /></span><input type="email" required autoComplete="email" value={f.email} onChange={(e) => set('email', e.target.value)} onBlur={() => setEmailTouched(true)} aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? 'signup-email-error' : undefined} className={inputCls} />{emailError ? <span id="signup-email-error" role="alert" className="text-[14px] font-semibold text-red">{emailError}</span> : null}</label>
      <PasswordField required value={f.password} onChange={(v) => set('password', v)} />
      <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">School<Opt /></span><input autoComplete="organization" value={f.university} onChange={(e) => set('university', e.target.value)} placeholder="e.g. FUT Minna" className={inputCls} /></label>
      <ErrorNote text={error} />
      <Btn size="lg" wide type="submit" disabled={busy || missing.length > 0}>{busy ? 'Creating your account…' : 'Create account'}</Btn>
      {missing.length > 0 && Boolean(f.firstName || f.lastName || f.email || f.password) ? <p aria-live="polite" className="-mt-2 text-center text-[14px] text-muted">To continue, add {missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}` : missing[0]}.</p> : null}
      <p className="text-center text-[15px] text-muted">Already have an account? <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-green-text hover:underline">Sign in</Link></p>
      <p className="text-center text-[12.5px] text-muted">By creating an account you confirm you’re 16 or older and agree to the <Link href="/terms" className="font-semibold text-green-text hover:underline">terms</Link>, <Link href="/rules" className="font-semibold text-green-text hover:underline">community rules</Link> and <Link href="/privacy" className="font-semibold text-green-text hover:underline">privacy policy</Link>.</p>
    </AuthCard>
  );
}

export default function SignupPage() {
  return <Suspense fallback={null}><SignupForm /></Suspense>;
}
