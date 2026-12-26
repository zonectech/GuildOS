'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Trash2 } from 'lucide-react';
import { API_BASE_URL, api, friendlyError } from '@/lib/api/client';
import { useSession } from '@/lib/session';
import { clearOffline } from '@/lib/offline';
import { useToast } from '@/components/ui/toast';
import { Btn } from '@/components/ui/bits';
import { Sheet } from '@/components/ui/sheet';
import { ErrorNote, PasswordField } from '@/components/auth/auth-bits';

type Check = { needsPassword: boolean; handover: { id: string; name: string }[] };

/**
 * "Your data", in Settings: a copy of everything Kintriva keeps about you, and deleting the account,
 * as the privacy policy and terms promise.
 */
export function YourData() {
  const toast = useToast();
  const router = useRouter();
  const { setUser } = useSession();
  const [downloading, setDownloading] = useState(false);
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setCheck(null); setError(''); setConfirm(''); setPassword('');
    api<Check>('/api/auth/delete-account').then(setCheck).catch((e) => setError(friendlyError(e)));
  }, [open]);

  async function download() {
    setDownloading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/profile/export`, { credentials: 'include' });
      if (!res.ok) throw new Error(res.status === 429 ? 'You’ve downloaded a copy recently. Try again later.' : 'Your data couldn’t be downloaded. Try again.');
      const blob = new Blob([JSON.stringify(await res.json(), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kintriva-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Your data is downloading');
    } catch (e) { toast(e instanceof Error ? e.message : 'Your data couldn’t be downloaded'); }
    finally { setDownloading(false); }
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/api/auth/delete-account', { method: 'POST', body: JSON.stringify({ confirm, password }) });
      clearOffline();
      setUser(null);
      router.replace('/?account=deleted');
      toast('Your account is deleted');
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }

  const blocked = Boolean(check?.handover.length);
  const ready = confirm.trim().toUpperCase() === 'DELETE' && (!check?.needsPassword || password.length > 0) && !blocked;

  return (
    <section id="data" className="flex scroll-mt-28 flex-col gap-4">
      <div className="flex flex-col gap-1"><h2 className="text-[22px] font-extrabold">Your data</h2><p className="text-[14px] text-muted">A copy of what Kintriva keeps about you, or your account gone for good.</p></div>
      <div className="flex flex-col gap-3 border-2 border-line bg-surface p-5">
        <h3 className="text-[18px] font-extrabold">Download my data</h3>
        <p className="text-[14px] text-muted">One file with your profile, events, certificates, communities, album photos and posts. You can download it up to three times an hour.</p>
        <div><Btn kind="secondary" onClick={() => void download()} disabled={downloading}><Download size={16} aria-hidden="true" />{downloading ? 'Preparing…' : 'Download my data'}</Btn></div>
      </div>
      <div className="flex flex-col gap-3 border-2 border-line bg-surface p-5">
        <h3 className="text-[18px] font-extrabold">Delete my account</h3>
        <p className="text-[14px] text-muted">Your profile, posts, photos and settings are removed and you’re signed out. Certificates already issued stay checkable by their ID. This can’t be undone.</p>
        <div><Btn kind="secondary" onClick={() => setOpen(true)}><Trash2 size={16} aria-hidden="true" />Delete my account</Btn></div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <form onSubmit={(e) => void remove(e)} className="flex flex-col gap-4 p-5">
          {check === null && !error ? <div className="shimmer h-24" /> : null}
          {blocked ? (
            <p className="border-2 border-night bg-tint p-3 text-[14px]">
              You lead {check!.handover.map((c) => c.name).join(', ')}. Make another member president, or archive the community, before you delete your account.
            </p>
          ) : check ? (
            <>
              <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[14px]">
                <li>Your profile, posts, album photos, CVs, linked emails and alerts are deleted.</li>
                <li>Your places at events that haven’t started are cancelled.</li>
                <li>Certificates already issued stay checkable by their ID, with the name printed on them.</li>
                <li>Messages you sent stay with the people you sent them to, shown as from a deleted account.</li>
              </ul>
              <label className="flex flex-col gap-1.5">
                <span className="text-[14px] font-semibold">Type DELETE to confirm</span>
                <input className="w-full border-2 border-line bg-paper px-4 py-3 text-[15.5px] text-ink outline-none focus:border-green-text" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="characters" />
              </label>
              {check.needsPassword ? <PasswordField label="Your password" autoComplete="current-password" rules={false} value={password} onChange={setPassword} /> : null}
            </>
          ) : null}
          <ErrorNote text={error} />
          <div className="flex flex-wrap gap-3">
            <Btn type="submit" disabled={busy || !ready}>{busy ? 'Deleting…' : 'Delete my account'}</Btn>
            <Btn kind="secondary" onClick={() => setOpen(false)}>Keep my account</Btn>
          </div>
        </form>
      </Sheet>
    </section>
  );
}
