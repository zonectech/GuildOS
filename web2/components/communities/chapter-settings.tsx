'use client';
import { useEffect, useRef, useState } from 'react';
import { clearChapter, getChapter, resendChapterCode, saveChapterDisplay, submitChapter, verifyChapterCode, type ChapterCheck } from '@/lib/api/chapter';
import { sendSchoolCode, uploadImages, uploadLetter, verifySchoolCode } from '@/lib/api/review';
import { Check } from 'lucide-react';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text';
const Opt = () => <span className="font-normal text-muted"> (optional)</span>;
const STATUS: Record<ChapterCheck['status'], string> = {
  NONE: '', PENDING: 'Your chapter check is with a reviewer. The organization’s name and logo show once it’s verified.',
  MORE_INFO: 'A reviewer needs more before verifying your chapter.', VERIFIED: 'Verified chapter. The organization shows on your page and your events.',
  DECLINED: 'Your chapter check wasn’t approved. Your community carries on as a club of its own.',
};

/**
 * Settings for a campus chapter, as in the approved prototype: the organization, its logo and the
 * automatic sponsor, then "Show you lead this chapter" for the reviewer. Owner only.
 */
export function ChapterSettings({ communityId, onChange }: { communityId: string; onChange?: () => void }) {
  const toast = useToast();
  const [c, setC] = useState<ChapterCheck | null>(null);
  const [org, setOrg] = useState('');
  const [busy, setBusy] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [proof, setProof] = useState<{ name: string; path: string } | null>(null);
  const [profile, setProfile] = useState('');
  const [schoolEmail, setSchoolEmail] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [schoolSent, setSchoolSent] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getChapter(communityId).then((x) => { setC(x); setOrg(x.organization); setEmail(x.programEmail); setProfile(x.profileUrl); }).catch(() => setC(null));
  }, [communityId]);
  if (!c) return null;

  const orgChanged = org.trim() !== c.organization;
  const needsProof = Boolean(org.trim()) && (orgChanged || c.status === 'NONE' || c.status === 'MORE_INFO' || c.status === 'DECLINED');
  const codeWaiting = Boolean(c.programEmail) && !c.emailVerified && (c.status === 'PENDING' || c.status === 'MORE_INFO');
  const done = (x: ChapterCheck, msg: string) => { setC(x); setOrg(x.organization); toast(msg); onChange?.(); };

  async function chooseLogo(f?: File) {
    if (!f) return;
    setBusy('logo');
    try { const wasVerified = c?.status === 'VERIFIED'; const r = await uploadImages(f, null); const x = await saveChapterDisplay(communityId, { logo: r.logo }); done(x, wasVerified && x.status === 'PENDING' ? 'Logo saved — back to a reviewer to confirm the new logo' : 'Logo saved'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to upload the logo'); }
    finally { setBusy(''); if (logoRef.current) logoRef.current.value = ''; }
  }
  async function toggleAuto(on: boolean) {
    setBusy('auto');
    try { done(await saveChapterDisplay(communityId, { autoSponsor: on }), on ? 'It shows on your events once verified' : 'Hidden from your events'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to save'); }
    finally { setBusy(''); }
  }
  async function chooseProof(f?: File) {
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) { toast('That file is over 4 MB. Use a smaller PDF or photo.'); return; }
    setBusy('file');
    try { const r = await uploadLetter(f); setProof({ name: f.name, path: r.letter }); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to upload the file'); }
    finally { setBusy(''); }
  }
  async function send() {
    if (!email.trim()) { toast('Add your program email: the address the organization gave you as a lead or ambassador'); return; }
    setBusy('send');
    try {
      const x = await submitChapter(communityId, { organization: org.trim(), programEmail: email.trim(), file: proof?.path ?? c?.file ?? '', profileUrl: profile.trim() });
      done(x, x.codeSent ? 'Sent for review. Check your program email for the code, and its spam folder.' : 'Sent for review');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to send'); }
    finally { setBusy(''); }
  }
  async function confirm() {
    setBusy('code');
    try { await verifyChapterCode(communityId, code.trim()); done(await getChapter(communityId), 'Program email confirmed'); setCode(''); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to check the code'); }
    finally { setBusy(''); }
  }
  async function resend() {
    setBusy('resend');
    try { await resendChapterCode(communityId); toast('New code sent. Check spam too.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to send the code'); }
    finally { setBusy(''); }
  }
  async function sendSchool() {
    setBusy('school');
    try { await sendSchoolCode(schoolEmail.trim()); setSchoolSent(true); toast('Code sent. Check your school inbox, and your spam folder.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to send the code'); }
    finally { setBusy(''); }
  }
  async function confirmSchool() {
    setBusy('schoolcode');
    try {
      await verifySchoolCode(schoolCode.trim());
      const x = await getChapter(communityId); setC(x); setSchoolCode(''); setSchoolSent(false);
      toast(x.schoolEmailOk ? 'School email verified' : `That email is verified, but it isn't from ${x.school}. Use your ${x.school} email.`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to check the code'); }
    finally { setBusy(''); }
  }
  async function makeOwnClub() {
    setBusy('clear');
    try { done(await clearChapter(communityId), 'Now a club of your own'); setEmail(''); setProfile(''); setProof(null); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to change this'); }
    finally { setBusy(''); }
  }

  return (
    <div className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Campus chapter of<Opt /></span>
        <input className={field} maxLength={80} value={org} onChange={(e) => setOrg(e.target.value)} placeholder="e.g. Google Developer Groups" />
        <small className="text-[13px] text-muted">Leave empty for a club of your own.</small>
      </label>
      {c.organization && !org.trim() ? <Btn size="sm" kind="secondary" className="self-start" disabled={busy === 'clear'} onClick={() => void makeOwnClub()}>{busy === 'clear' ? 'Saving…' : 'Make it a club of our own'}</Btn> : null}
      {STATUS[c.status] && !orgChanged ? <p className="text-[14px] text-muted">{STATUS[c.status]}{c.status === 'MORE_INFO' && c.reviewerNote ? <> The reviewer wrote: “{c.reviewerNote}”</> : null}</p> : null}

      {c.organization && !orgChanged ? (
        <>
          <div className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Organization logo<Opt /></span>
            <span className="flex items-center gap-3.5">
              {c.logo ? <img src={c.logo} alt="" className="size-10 shrink-0 rounded-full bg-cream object-contain" /> : null}
              <label className="cursor-pointer text-[14px] font-bold text-green-text">{busy === 'logo' ? 'Uploading…' : c.logo ? 'Change logo' : 'Add a logo'}
                <input ref={logoRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void chooseLogo(e.target.files?.[0])} />
              </label>
            </span>
            <small className="text-[13px] text-muted">Square works best. It shows beside the chapter line and on your events.</small>
          </div>
          <label className="flex items-center gap-2.5 text-[15px]">
            <input type="checkbox" className="size-4 accent-[var(--green)]" checked={c.autoSponsor} disabled={busy === 'auto'} onChange={(e) => void toggleAuto(e.target.checked)} />
            Show the organization under “Sponsored by” on our events
          </label>
        </>
      ) : null}

      {codeWaiting && !orgChanged ? (
        <div className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Code from your program email</span>
          <span className="flex flex-wrap gap-2"><input className={`${field} max-w-[180px]`} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" aria-label="Six-digit code" />
            <Btn size="sm" disabled={code.length !== 6 || busy === 'code'} onClick={() => void confirm()}>{busy === 'code' ? 'Checking…' : 'Confirm'}</Btn>
            <Btn size="sm" kind="secondary" disabled={busy === 'resend'} onClick={() => void resend()}>Send a new code</Btn></span>
          <small className="text-[13px] text-muted">We sent it to {c.programEmail}. Not there? Check spam.</small>
        </div>
      ) : null}

      {needsProof ? (
        <div className="flex flex-col gap-4 border-t-2 border-line pt-5">
          <div><b className="text-[17px]">Show you lead this chapter</b><p className="mt-1 text-[14px] text-muted">A reviewer checks this before the organization’s name and logo show on your page and events. Until then your community works as a club of its own. Only one chapter of an organization can be verified at each school.</p></div>
          {c.twin && !orgChanged ? <p className="text-[14px] font-semibold text-coral-text">{c.twin} is already the verified {c.organization} chapter at {c.school}, so this one can’t be verified too.</p> : null}
          {c.schoolEmailOk ? (
            <p className="flex items-center gap-2 text-[15px] font-semibold text-green-text"><Check size={18} />{c.schoolEmail} is verified for {c.school}.</p>
          ) : (
            <div className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Your {c.school} email</span>
              <span className="flex flex-wrap gap-2"><input className={`${field} max-w-[320px]`} type="email" value={schoolEmail} onChange={(e) => setSchoolEmail(e.target.value)} placeholder="name@school.edu.ng" aria-label="Your school email" />
                <Btn size="sm" kind="secondary" disabled={busy === 'school' || !schoolEmail.includes('@')} onClick={() => void sendSchool()}>{schoolSent ? 'Resend' : 'Send code'}</Btn></span>
              {schoolSent ? (
                <span className="flex flex-wrap gap-2"><input className={`${field} max-w-[180px]`} inputMode="numeric" maxLength={6} value={schoolCode} onChange={(e) => setSchoolCode(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" aria-label="Six-digit school email code" />
                  <Btn size="sm" disabled={schoolCode.length !== 6 || busy === 'schoolcode'} onClick={() => void confirmSchool()}>{busy === 'schoolcode' ? 'Checking…' : 'Confirm'}</Btn></span>
              ) : null}
              <small className="text-[13px] text-muted">Required for chapters: it shows you’re a student there. Gmail and Outlook don’t count. You only do this once.</small>
            </div>
          )}
          <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Your program email <span className="font-normal text-muted">(the address the organization gave you as a lead or ambassador)</span></span>
            <input className={field} inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@organization.example" />
            <small className="text-[13px] text-muted">Required. We send a 6-digit code to it. Your school email and this program email together show a reviewer it’s the real chapter.</small>
          </label>
          <div className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Your acceptance email<Opt /> <span className="font-normal text-muted">a screenshot or PDF of the email that made you lead or ambassador, if you want to add it</span></span>
            <span className="flex flex-wrap items-center gap-3.5">
              <label className="cursor-pointer text-[14px] font-bold text-green-text">{busy === 'file' ? 'Uploading…' : proof ? proof.name : c.file ? 'Replace the file' : 'Choose the file'}
                <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg" className="sr-only" onChange={(e) => void chooseProof(e.target.files?.[0])} />
              </label>
              <small className="text-[13px] text-muted">PDF, JPG or PNG, up to 4 MB</small>
            </span>
          </div>
          <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Your profile on the program’s site<Opt /></span>
            <input className={field} inputMode="url" value={profile} onChange={(e) => setProfile(e.target.value)} placeholder="https://…" />
          </label>
          <Btn className="self-start" disabled={busy === 'send' || busy === 'file' || !c.schoolEmailOk || !email.trim() || Boolean(c.twin && !orgChanged)} onClick={() => void send()}>{busy === 'send' ? 'Sending…' : 'Send for review'}</Btn>
        </div>
      ) : null}
    </div>
  );
}
