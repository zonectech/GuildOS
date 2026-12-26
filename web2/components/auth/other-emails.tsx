'use client';
import { useEffect, useState } from 'react';
import { api, friendlyError } from '@/lib/api/client';
import { useToast } from '@/components/ui/toast';
import { ErrorNote, inputCls } from '@/components/auth/auth-bits';
import { Btn } from '@/components/ui/bits';

/**
 * Other emails, in Settings. Events that register on another site (Luma, Eventbrite) send an attendance
 * list matched by email, so someone who used a different address there links it here, with a code.
 */
export function OtherEmails() {
  const toast = useToast();
  const [emails, setEmails] = useState<string[] | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api<{ emails: { email: string }[] }>('/api/events/member-emails').then((r) => setEmails(r.emails.map((e) => e.email))).catch(() => setEmails([])); }, []);
  async function send() {
    setBusy(true); setError('');
    try {
      const r = await api<{ alreadyVerified?: boolean }>('/api/events/member-emails/request', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
      if (r.alreadyVerified) { toast('That email is already linked.'); setEmail(''); }
      else { setSentTo(email.trim().toLowerCase()); toast(`We sent a code to ${email.trim()}.`); }
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }
  async function verify() {
    setBusy(true); setError('');
    try {
      const r = await api<{ emails: { email: string }[] }>('/api/events/member-emails/verify', { method: 'POST', body: JSON.stringify({ email: sentTo, code: code.trim() }) });
      setEmails(r.emails.map((e) => e.email)); setSentTo(''); setEmail(''); setCode('');
      toast('Email linked.');
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email.trim());
  return (
    <section id="other-emails" className="flex scroll-mt-28 flex-col gap-3 rounded-none border-2 border-line bg-surface p-5">
      <h2 className="text-[20px] font-extrabold">Other emails</h2>
      <p className="text-[14px] text-muted">Events that take registrations on another site, like Luma or Eventbrite, send their attendance list matched by email. If you register there with a different email, link it here so your attendance and certificate reach you.</p>
      {emails?.length ? <ul className="flex flex-col gap-1 text-[14.5px]">{emails.map((e) => <li key={e}><b>{e}</b> <span className="text-muted">· linked</span></li>)}</ul> : null}
      {sentTo ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Code sent to {sentTo}</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" className={inputCls} /></label>
          <div className="flex flex-wrap gap-2"><Btn onClick={() => void verify()} disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Link email'}</Btn><Btn kind="secondary" onClick={() => { setSentTo(''); setCode(''); }}>Use another email</Btn></div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Add an email</span><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={inputCls} /></label>
          <div><Btn onClick={() => void send()} disabled={busy || !valid}>{busy ? 'Sending…' : 'Send a code'}</Btn></div>
        </div>
      )}
      <ErrorNote text={error} />
    </section>
  );
}
