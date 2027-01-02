'use client';
import { useEffect, useState } from 'react';
import { Band, Notice, PageHero } from '@/components/layout/page';
import * as m from 'motion/react-m';
import { BadgeCheck, Download, Share2 } from 'lucide-react';
import { api, ApiError, API_BASE_URL, enc } from '@/lib/api/client';
import { spring } from '@/lib/motion';
import { SealText, Stamp } from '@/components/brand/stamp';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';
import { fmtDate } from '@/lib/format';
import type { Cert } from '@/lib/api/public';

/** Anyone can check a certificate here: who it was issued to, for which event, and whether it is still valid. */
export function CertificateView({ serial, initial = null }: { serial: string; initial?: Cert | null }) {
  const toast = useToast();
  const [c, setC] = useState<Cert | null>(initial);
  const [error, setError] = useState<{ missing: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The seal only drops in when the certificate was checked here; a server-rendered one is just there.
  const [arrived] = useState(() => !initial);
  useEffect(() => { if (initial && attempt === 0) return; setError(null); api<{ certificate: Cert }>(`/api/certificates/verify/${enc(serial)}`).then((r) => setC(r.certificate)).catch((e: unknown) => setError({ missing: e instanceof ApiError && e.status === 404 })); }, [serial, attempt]); // eslint-disable-line react-hooks/exhaustive-deps -- `initial` only matters on the first load
  const share = async () => { const url = window.location.href; try { if (navigator.share) await navigator.share({ url, title: c?.eventTitle, text: c ? `Certificate for ${c.eventTitle}. Certificate ID ${c.serial}.` : undefined }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* dismissed */ } };

  if (error?.missing) return <Notice eyebrow="Certificate check" title="No certificate with this number." body={<>Check the ID: <span className="font-mono">{serial}</span>. Certificates issued before the Kintriva name start with GLD, newer ones with KTV.</>} actions={<Btn kind="secondary" href="/certificates">Check another ID</Btn>} />;
  // Anything else (offline, server trouble) says nothing about the certificate itself.
  if (error) return <div role="alert"><Notice eyebrow="Certificate check" title="We couldn’t check this certificate right now." body={<>This is a connection problem, not a problem with the certificate. Serial: <span className="font-mono">{serial}</span></>} actions={<Btn onClick={() => setAttempt((n) => n + 1)}>Try again</Btn>} /></div>;
  if (!c) return <div className="mx-auto max-w-xl px-4 pt-12"><div className="shimmer h-[420px] rounded-none" /></div>;
  return (
    <>
    <PageHero width="medium" id="cert-h"
      eyebrow={c.verified ? <span className="inline-flex items-center gap-1.5 text-[#F5A060]"><BadgeCheck size={15} />Verified certificate</span> : <>Not valid: {c.status.toLowerCase()}</>}
      title={<>{c.attendeeName}<em>.</em></>}
      lead={<>{c.type === 'ATTENDANCE' ? 'Participation in' : c.type === 'VOLUNTEER' ? 'On the event team for' : `${c.type.charAt(0) + c.type.slice(1).toLowerCase()} in`} <b className="text-cream">{c.eventTitle}</b>. Issued by {c.communityName}{c.university ? ` · ${c.university}` : ''}{c.issuedAt ? ` · ${fmtDate(c.issuedAt, null, { year: true })}` : ''}.</>}
      actions={<>
        <Btn kind="secondary" href={`${API_BASE_URL}/api/certificates/${enc(c.serial)}/pdf`}><Download size={16} />Download PDF</Btn>
        <Btn kind="secondary" onClick={() => void share()}><Share2 size={16} />Share</Btn>
      </>}
      aside={<m.span className="hidden sm:block" initial={arrived ? { scale: 1.8, rotate: -30, opacity: 0 } : false} animate={{ scale: 1, rotate: -8, opacity: 1 }} transition={spring.bouncy}>
        <Stamp label={c.communityName} ink={c.verified ? 'green' : 'ink'} state={c.verified ? 'stamped' : 'locked'} size={170} center={<SealText>{String(c.verified ? 'VALID' : c.status)}</SealText>} />
      </m.span>} />
    <Band width="medium" tight>
      <CertificatePicture serial={c.serial} name={c.attendeeName} event={c.eventTitle} />
      <dl className="grid gap-px border-2 border-line bg-line sm:grid-cols-2">
        <div className="bg-surface p-5"><dt className="eyebrow">Serial</dt><dd className="mt-2 font-mono text-[15px] break-all">{c.serial}</dd></div>
        <div className="bg-surface p-5"><dt className="eyebrow">How it was earned</dt><dd className="mt-2 text-[16px] text-muted">{c.attendanceEvidence === 'ORGANIZER_IMPORT' ? 'The event ran on another website. The organizers uploaded its attendance list, Kintriva matched this person by their verified email, and the organizers finalized it.' : 'Issued only to attendees who checked in and out, at the door or online, and whose attendance the organizers finalized.'}</dd></div>
      </dl>
      <p className="mt-4 text-[15px] text-muted">This page is the proof: the design itself carries no marks. <a href="/certificates" className="font-semibold text-green-text underline underline-offset-4">Check another certificate</a> · <a href={`/support?from=${encodeURIComponent(`/certificates/${serial}`)}`} className="font-semibold text-green-text underline underline-offset-4">Need help?</a></p>
    </Band>
    </>
  );
}

/** The certificate itself, as the attendee would print it. Tapping it opens the full picture. */
function CertificatePicture({ serial, name, event }: { serial: string; name: string; event: string }) {
  const src = `${API_BASE_URL}/api/certificates/${enc(serial)}/image`;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (state === 'failed') return null;
  return (
    <a href={src} target="_blank" rel="noopener" className="relative mb-8 block" aria-label={`Open the certificate for ${name} full size`}>
      {state === 'loading' && <span className="shimmer absolute inset-0" aria-hidden />}
      <img src={src} alt={`Certificate for ${name}, ${event}`} width={1400} height={990}
        className={`block h-auto w-full transition-opacity ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        onLoad={() => setState('ready')} onError={() => setState('failed')} />
    </a>
  );
}
