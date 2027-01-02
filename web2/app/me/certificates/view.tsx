'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { Award, BadgeCheck, Briefcase, Download, Share2 } from 'lucide-react';
import { linkedInAddUrl } from '@/lib/linkedin';
import { myCertificates, type MyCertificate } from '@/lib/api/profile';
import { API_BASE_URL, enc } from '@/lib/api/client';
import { Band, PageHero, Rail } from '@/components/layout/page';
import { SealText, Stamp } from '@/components/brand/stamp';
import { Btn } from '@/components/ui/bits';
import { ErrorState } from '@/components/ui/error-state';
import { useToast } from '@/components/ui/toast';
import { useLoginGate, useSession } from '@/lib/session';
import { fmtDate } from '@/lib/format';
import { spring } from '@/lib/motion';

const yearOf = (c: MyCertificate) => new Date(c.eventDate ?? c.issuedAt).getFullYear();

/** Every certificate you've earned, as small certificates you can open, share or download. */
export function CertificateGallery() {
  const { user } = useSession();
  const gate = useLoginGate('/me/certificates');
  const [list, setList] = useState<MyCertificate[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [year, setYear] = useState<number | 'all'>('all');
  const load = useCallback(() => { setFailed(null); myCertificates().then((l) => setList(l.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)))).catch(setFailed); }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  const years = useMemo(() => [...new Set((list ?? []).map(yearOf))].sort((a, b) => b - a), [list]);
  const shown = (list ?? []).filter((c) => year === 'all' || yearOf(c) === year);
  const verified = (list ?? []).filter((c) => c.status === 'VERIFIED').length;

  return (
    <>
      <PageHero width="medium" id="certs-h" eyebrow="You · Certificates" title={<>Your <em>certificates.</em></>}
        lead={list?.length ? `${list.length} earned${verified ? `, ${verified} verified` : ''}. Anyone can check one with its link.` : 'Certificates from events you attended, all in one place.'}
        actions={user && list?.length ? <Btn kind="secondary" href="/events">Find more events</Btn> : undefined} />
      <Rail width="medium" group="you" />
      <Band width="medium" tight inner="flex flex-col gap-6 pb-12">
        {!user ? gate : failed && list === null ? <ErrorState compact error={failed} onRetry={load} /> : list === null ? (
          <div className="grid gap-5 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-[230px]" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border-2 border-dashed border-line px-6 py-14 text-center">
            <Stamp state="empty" size={110} tilt={-6} />
            <b className="text-[16px]">No certificates yet</b>
            <p className="max-w-sm text-muted">Events marked with a certificate give you one after you check in and out, at the door or online, and the organizer confirms who attended.</p>
            <Btn href="/events">Find events with certificates</Btn>
          </div>
        ) : (
          <>
            {years.length > 1 ? (
              <div role="radiogroup" aria-label="Year" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4">
                {(['all', ...years] as const).map((y) => (
                  <button key={y} type="button" role="radio" aria-checked={year === y} onClick={() => setYear(y)}
                    className={`h-9 shrink-0 border-2 px-3.5 font-mono text-[12px] font-semibold ${year === y ? 'border-night bg-night text-[#F8F7F0]' : 'border-line bg-surface hover:bg-mist'}`}>{y === 'all' ? 'All' : y}</button>
                ))}
              </div>
            ) : null}
            <ul className="grid gap-5 sm:grid-cols-2">
              {shown.map((c, i) => (
                <m.li key={c.serial} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.soft, delay: Math.min(i, 8) * 0.04 }}>
                  <CertificateCard c={c} />
                </m.li>
              ))}
            </ul>
          </>
        )}
      </Band>
    </>
  );
}

/** A small certificate: cream paper, the event, who issued it, the date and the serial, with a seal. */
function CertificateCard({ c }: { c: MyCertificate }) {
  const toast = useToast();
  const ok = c.status === 'VERIFIED';
  async function share() {
    const url = `${window.location.origin}/certificates/${c.serial}`;
    try { if (navigator.share) await navigator.share({ url, title: c.eventTitle, text: `My certificate for ${c.eventTitle}. Certificate ID ${c.serial}.` }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* dismissed */ }
  }
  const linkedIn = linkedInAddUrl({ name: c.type === 'VOLUNTEER' ? `Volunteer, ${c.eventTitle}` : c.eventTitle, organization: c.communityName, issuedAt: c.issuedAt, serial: c.serial, url: c.verificationUrl });
  return (
    <article className="flex h-full flex-col border-2 border-night bg-[#F8F7F0] text-[#190A38] shadow-[6px_6px_0_var(--maroon)]">
      <Link href={`/certificates/${c.serial}`} className="relative flex flex-1 flex-col gap-2 overflow-hidden p-5 pr-28 hover:bg-[#F1EEE2]">
        <span className="flex items-center gap-1.5 font-mono text-[12px] font-semibold tracking-[.08em] uppercase text-[#5A4A7A]"><Award size={14} className="text-[#C4682C]" />{c.type === 'VOLUNTEER' ? 'Certificate of volunteering' : c.type === 'COMPLETION' ? 'Certificate of completion' : 'Certificate of participation'}</span>
        <b className="font-display text-[17px] leading-tight font-extrabold">{c.eventTitle}</b>
        <span className="text-[15px] text-[#4A3D66]">Issued by {c.communityName}</span>
        <span className="mt-auto pt-3 font-mono text-[13px] text-[#5A4A7A]">{fmtDate(c.eventDate ?? c.issuedAt, null, { year: true })} · {c.serial}</span>
        <span className="absolute top-4 right-3" aria-hidden="true">
          <Stamp label={c.communityName} ink={ok ? 'green' : 'ink'} state={ok ? 'stamped' : 'locked'} size={92} tilt={-10} center={<SealText>{ok ? 'VALID' : c.status}</SealText>} />
        </span>
      </Link>
      <div className="flex items-center justify-between gap-2 border-t-2 border-night px-3 py-2">
        <span className={`inline-flex items-center gap-1 px-1.5 text-[12px] font-semibold ${ok ? 'text-[#2E7D4F]' : 'text-[#8A3B2B]'}`}>{ok ? <><BadgeCheck size={14} />Verified</> : <>Not valid: {c.status.toLowerCase()}</>}</span>
        <span className="flex items-center gap-1">
          {ok ? <a href={linkedIn} target="_blank" rel="noopener noreferrer" aria-label={`Add ${c.eventTitle} certificate to LinkedIn`} className="inline-flex h-9 items-center gap-1.5 px-2 text-[12.5px] font-semibold text-[#0A66C2] hover:bg-[#E9E4F2]"><Briefcase size={15} />LinkedIn</a> : null}
          <button type="button" onClick={() => void share()} aria-label={`Share ${c.eventTitle} certificate`} className="grid size-9 place-items-center hover:bg-[#E9E4F2]"><Share2 size={16} /></button>
          <a href={`${API_BASE_URL}/api/certificates/${enc(c.serial)}/pdf`} aria-label={`Download ${c.eventTitle} certificate`} className="grid size-9 place-items-center hover:bg-[#E9E4F2]"><Download size={16} /></a>
        </span>
      </div>
    </article>
  );
}
