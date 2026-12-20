'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { AuthCard } from '@/components/auth/auth-bits';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { safeNext } from '@/lib/next-path';
import { api } from '@/lib/api/client';
import { useSession } from '@/lib/session';
import { Btn } from '@/components/ui/bits';
import { Req } from '@/components/ui/req';
import { GoogleButton, OrDivider } from '@/components/auth/google';

/** Sign in. Same accounts and cookies as the current site, so signing in here signs you in there too. */
function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const { reload } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) });
      await reload();
      router.replace(safeNext(next));
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in'); }
    finally { setBusy(false); }
  }

  return (
    <AuthCard stamp="Welcome back" title="Sign in" lead="Pick up where you left off. Every event you attend counts." onSubmit={submit}>
      <GoogleButton next={next} />
      <OrDivider />
      <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Email<Req /></span>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 rounded-2xl border-2 border-line bg-surface px-4 text-[16px] outline-none focus:border-green-text" />
      </label>
      <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Password<Req /></span>
        <span className="relative">
          <input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 w-full rounded-2xl border-2 border-line bg-surface px-4 pr-12 text-[16px] outline-none focus:border-green-text" />
          <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-xl text-muted hover:bg-mist">{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </span>
      </label>
      {error ? <p role="alert" className="rounded-2xl bg-[color-mix(in_srgb,var(--coral)_14%,transparent)] px-4 py-3 text-[14px] font-semibold text-coral-text">{error}</p> : null}
      <Btn size="lg" wide type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Btn>
      <p className="text-center text-[14px] text-muted">
        New here? <Link href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-green-text hover:underline">Create an account</Link>
        <span className="mx-2">·</span>
        <Link href="/forgot-password" className="font-semibold text-green-text hover:underline">Forgot password</Link>
      </p>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}><LoginForm /></Suspense>
  );
}
