'use client';
import { useEffect, useState } from 'react';
import { api, friendlyError } from '@/lib/api/client';
import { useToast } from '@/components/ui/toast';
import { Btn } from '@/components/ui/bits';
import { ErrorNote, PasswordField, passwordOk } from '@/components/auth/auth-bits';

/**
 * Password, in Settings. People who signed up with Google have no password they know, so they can set
 * one here and then sign in with email and password too. Everyone else can change theirs, with the
 * current one, so an open session alone can't lock them out.
 */
export function PasswordSettings() {
  const toast = useToast();
  const [has, setHas] = useState<boolean | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api<{ hasPassword: boolean }>('/api/auth/password').then((r) => setHas(r.hasPassword)).catch(() => setHas(true)); }, []);
  if (has === null) return null;
  const ok = passwordOk(next) && (!has || current.length > 0);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api<{ message: string }>('/api/auth/password', { method: 'POST', body: JSON.stringify(has ? { currentPassword: current, newPassword: next } : { newPassword: next }) });
      toast(r.message);
      setHas(true); setCurrent(''); setNext('');
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }
  return (
    <section id="password" className="flex scroll-mt-28 flex-col gap-3 rounded-none border-2 border-line bg-surface p-5">
      <h2 className="text-[20px] font-extrabold">{has ? 'Change password' : 'Set a password'}</h2>
      {!has ? <p className="text-[14px] text-muted">You signed up with Google. Set a password to also sign in with your email and password.</p> : null}
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
        {has ? <PasswordField label="Current password" autoComplete="current-password" rules={false} value={current} onChange={setCurrent} /> : null}
        <PasswordField label={has ? 'New password' : 'Password'} value={next} onChange={setNext} />
        <ErrorNote text={error} />
        <div><Btn type="submit" disabled={busy || !ok}>{busy ? 'Saving…' : has ? 'Change password' : 'Set password'}</Btn></div>
      </form>
    </section>
  );
}
