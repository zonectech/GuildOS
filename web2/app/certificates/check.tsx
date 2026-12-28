'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BadgeCheck } from 'lucide-react';
import { Band, PageHero } from '@/components/layout/page';
import { Btn } from '@/components/ui/bits';
import { certificateIdFrom } from '@/lib/linkedin';

/** Anyone, such as an employer or a school, can type a certificate ID and see if it's real. */
export function CheckCertificate() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = certificateIdFrom(value);
    if (!id) { setError('Type the certificate ID, for example KTV-2026-7WQ4K9TB, or paste its link.'); return; }
    router.push(`/certificates/${encodeURIComponent(id)}`);
  };
  return (
    <>
      <PageHero compact width="narrow" id="check-h" eyebrow={<span className="inline-flex items-center gap-1.5"><BadgeCheck size={15} />Certificate check</span>}
        title={<>Check a <em>certificate.</em></>}
        lead="Every Kintriva certificate has its own ID and page. Type the ID to see who it was issued to, for which event, and whether it is still valid." />
      <Band width="narrow" tight inner="flex flex-col gap-5 pb-16">
        <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
          <label htmlFor="cert-id" className="text-[15px] font-semibold">Certificate ID or link</label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input id="cert-id" value={value} onChange={(e) => { setValue(e.target.value); setError(''); }} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              placeholder="KTV-2026-7WQ4K9TB" aria-invalid={Boolean(error)} aria-describedby={error ? 'cert-id-error' : 'cert-id-hint'}
              className="h-12 flex-1 border-2 border-line bg-surface px-3 font-mono text-[16px] uppercase" />
            <Btn type="submit" size="lg">Check</Btn>
          </div>
          {error ? <p id="cert-id-error" role="alert" className="text-[15px] font-semibold text-coral-text">{error}</p>
            : <p id="cert-id-hint" className="text-[14px] text-muted">Ask the person for the ID or link. It's on their LinkedIn entry, in their shared link, and on page 2 of the certificate PDF.</p>}
        </form>
      </Band>
    </>
  );
}
