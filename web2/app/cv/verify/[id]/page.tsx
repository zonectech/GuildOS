import type { Metadata } from 'next';
import { Band, Notice, PageHero } from '@/components/layout/page';
import { notFound } from 'next/navigation';
import { BadgeCheck, Download } from 'lucide-react';
import { API_BASE_URL, enc, isNotFound } from '@/lib/api/client';
import { verifyCvDocument } from '@/lib/api/public';
import { fmtDate } from '@/lib/format';
import { BRAND } from '@/lib/brand';
import { Btn } from '@/components/ui/bits';
import { Stamp, SealText } from '@/components/brand/stamp';

type Props = { params: Promise<{ id: string }> };

/** The CV, or null if the API couldn't be reached. A CV that doesn't exist is a real 404. */
async function load(id: string) {
  try { return await verifyCvDocument(id); }
  catch (e) { if (isNotFound(e)) notFound(); return null; }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const cv = await load(id);
  return { title: cv ? `CV of ${cv.ownerName} · verified` : 'CV check' };
}

/**
 * Anyone holding a CV made on the previous site can check it here: the link printed on the CV
 * (/cv/verify/<id>) keeps working. It shows who it belongs to and what it was built from; the full CV
 * is the PDF.
 */
export default async function CvVerifyPage({ params }: Props) {
  const { id } = await params;
  const cv = await load(id);
  if (!cv) {
    return (
      <div role="alert"><Notice eyebrow="CV check" title="We couldn’t check this CV right now." body="This says nothing about the CV itself. Try again in a moment." /></div>
    );
  }
  const when = cv.refreshedAt ?? cv.generatedAt;
  return (
    <>
    <PageHero width="medium" id="cv-h" eyebrow={<span className="inline-flex items-center gap-1.5 text-[#F5A060]"><BadgeCheck size={15} />Verified CV</span>}
      title={<>{cv.ownerName}<em>.</em></>}
      lead={<>Built by {BRAND} from {cv.ownerName}&apos;s own records · {cv.refreshedAt ? 'updated' : 'made'} {fmtDate(when, null, { year: true })}</>}
      actions={<Btn kind="secondary" href={`${API_BASE_URL}/api/cv/verify/${enc(cv.verificationId)}/pdf`}><Download size={16} />Download the verified CV (PDF)</Btn>}
      aside={<Stamp label="CV check" ink="green" state="stamped" size={150} center={<SealText>AUTHENTIC</SealText>} />} />
    <Band width="medium" tight>
      <dl className="grid grid-cols-3 gap-px border-2 border-line bg-line">
        {[['Events attended', cv.eventCount], ['Certificates', cv.certificateCount], ['Leadership roles', cv.leadershipCount]].map(([k, v]) => (
          <div key={k as string} className="flex flex-col-reverse bg-surface p-5"><dt className="eyebrow">{k}</dt><dd className="font-display text-[clamp(1.44rem,3.61vw,2.16rem)] leading-none font-extrabold tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <p className="mt-6 max-w-xl text-[16px] text-muted">If the CV you were given says something different from this page or from the PDF above, it was changed after it was made.</p>
    </Band>
    </>
  );
}
