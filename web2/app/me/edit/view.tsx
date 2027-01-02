'use client';
import { ErrorState } from '@/components/ui/error-state';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { Camera, Database, GraduationCap, KeyRound, Loader2, ShieldCheck, UserRound, X } from 'lucide-react';
import type { GuestVisibility } from '@/lib/api/types';
import { GENDERS, guestVisibility, myProfile, privateDetails, setGender, setPronouns, setGuestVisibility, updatePrivacy, updateProfile, uploadAvatar, type Gender, type Profile } from '@/lib/api/profile';
import { spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';
import { Opt, Req, RequiredNote } from '@/components/ui/req';
import { Band, PageHero, Rail } from '@/components/layout/page';
import { ChangeEmail } from '@/components/auth/verify-email';
import { OtherEmails } from '@/components/auth/other-emails';
import { PasswordSettings } from '@/components/auth/password-settings';
import { YourData } from '@/components/auth/your-data';
import { myCertificateName, saveCertificateName } from '@/lib/api/host';
import { useBottomBar } from '@/lib/bottom-bar';

const field = 'w-full border-2 border-line bg-paper px-4 py-3 text-[16px] text-ink outline-none focus:border-green-text';
const LEVELS = ['100', '200', '300', '400', '500', '600', 'Postgraduate'];
/** A level that isn't on the list (ND, HND, pre-degree…): "Other" plus what they typed. */
const OTHER = '__other';

function Switch({ on, onChange, title, body }: { on: boolean; onChange: (v: boolean) => void; title: string; body: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 border-b-2 border-mist px-1 py-4 text-left last:border-b-0 hover:bg-mist/60">
      <span><b className="block text-[16px]">{title}</b><small className="text-[14px] text-muted">{body}</small></span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-green' : 'bg-line'}`}><m.span layout transition={spring.snap} className={`absolute top-1 size-5 rounded-full bg-white shadow ${on ? 'right-1' : 'left-1'}`} /></span>
    </button>
  );
}

/** Tag input: type and press Enter or comma. */
function Tags({ value, onChange, placeholder, label }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; label: string }) {
  const [draft, setDraft] = useState('');
  const add = () => { const t = draft.trim().replace(/,$/, ''); if (t && !value.includes(t) && value.length < 15) onChange([...value, t.slice(0, 40)]); setDraft(''); };
  return (
    <div className={`${field} flex flex-wrap items-center gap-1.5 py-2`}>
      {value.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-tint py-1 pr-1.5 pl-3 text-[14px] font-semibold text-green-text">{t}<button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="grid size-5 place-items-center rounded-full hover:bg-surface"><X size={12} /></button></span>)}
      <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add} placeholder={value.length ? '' : placeholder} aria-label={label} className="min-w-[120px] flex-1 bg-transparent py-1 outline-none" />
    </div>
  );
}

export function EditProfile() {
  const router = useRouter();
  const toast = useToast();
  const { user, loading, setUser } = useSession();
  const [p, setP] = useState<Profile | null>(null);
  // First and last name, kept together as one name: first name, then last name.
  const [names, setNames] = useState<[string, string] | null>(null);
  useEffect(() => { if (p && !names) { const parts = p.fullName.trim().split(/\s+/).filter(Boolean); setNames([parts[0] ?? '', parts.slice(1).join(' ')]); } }, [p, names]);
  // The username saved on the account. It can change once every 30 days; profile links use it, certificates don't.
  const [savedUsername, setSavedUsername] = useState<string | null>(null);
  // null until loaded: never save a default over the student's real choice.
  const [guests, setGuests] = useState<GuestVisibility | null>(null);
  // null until loaded, like the guest list choice: never save a blank over a real answer.
  const [gender, setGenderValue] = useState<Gender | null>(null);
  const [showGender, setShowGender] = useState(false);
  const [pronouns, setPronounsValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // An instant local preview of a just-picked profile photo, shown while it uploads.
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const gate = useLoginGate('/me/edit');
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // Focus the typed-level box only when the person picks Other here, not when a saved level opens the page.
  const pickedOtherLevel = useRef(false);
  // The save bar shows once something changes, so it doesn't cover the page for people who only look.
  const [touched, setTouched] = useState(false);
  useBottomBar(touched || busy);
  // The name printed on certificates, when it differs from the account name (null until loaded).
  const [certName, setCertNameValue] = useState<string | null>(null);
  useEffect(() => { if (user) myCertificateName().then((r) => setCertNameValue((cur) => cur ?? r.certificateName)).catch(() => undefined); }, [user]);
  useEffect(() => { if (user) { setFailed(null); myProfile().then((x) => { setSavedUsername((cur) => cur ?? x.username); setP((cur) => cur ?? x); }).catch(setFailed); privateDetails().then((d) => { setGenderValue((cur) => cur ?? d.gender); setShowGender((cur) => cur || d.showGender); setPronounsValue((cur) => cur ?? d.pronouns); }).catch(() => undefined); guestVisibility().then((v) => setGuests((cur) => cur ?? v)).catch(() => setTimeout(() => void guestVisibility().then(setGuests).catch(() => undefined), 3000)); } }, [user?.id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return gate ?? <div className="mx-auto max-w-2xl px-4 pt-10"><div className="shimmer h-[520px] rounded-none" /></div>;
  if (!p && failed) return <ErrorState error={failed} title="Your profile didn’t load" onRetry={() => setAttempt((n) => n + 1)} />;
  if (!p) return <div className="mx-auto max-w-2xl px-4 pt-10"><div className="shimmer h-[520px] rounded-none" /></div>;
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => { setTouched(true); setP((x) => (x ? { ...x, [k]: v } : x)); };
  const setName = (i: 0 | 1, v: string) => { const next: [string, string] = i === 0 ? [v, names?.[1] ?? ''] : [names?.[0] ?? '', v]; setNames(next); set('fullName', `${next[0].trim()} ${next[1].trim()}`.trim()); };

  async function photo(f: File | null) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('That photo is over 5 MB'); return; }
    // Show the picked photo at once from the local file, so there's instant feedback while it uploads
    // (on a slow connection the upload can take a few seconds). Swap to the saved copy when it lands.
    const localUrl = URL.createObjectURL(f);
    setPhotoPreview(localUrl);
    setPhotoBusy(true);
    try {
      const next = await uploadAvatar(f);
      setP((x) => (x ? { ...x, avatar: next.avatar } : x));
      if (user) setUser({ ...user, avatar: next.avatar });
      toast('Photo updated');
    }
    catch (e) { toast(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setPhotoBusy(false); setPhotoPreview(null); URL.revokeObjectURL(localUrl); }
  }
  async function save() {
    if (!p) return;
    setBusy(true);
    try {
      await updateProfile({ fullName: p.fullName.trim(), username: p.username.trim(), bio: p.bio.trim(), university: p.school.trim(), department: p.department.trim(), level: p.level.trim(), interests: p.interests, skills: p.skills, socialLinks: p.links.map((l) => l.trim()).filter(Boolean) });
      await updatePrivacy({ profileVisibility: p.visibility, showUniversity: p.showSchool, showCertificates: p.showCertificates, showTimeline: p.showHistory });
      if (guests) await setGuestVisibility(guests);
      if (pronouns !== null) await setPronouns(pronouns.trim());
      if (certName !== null) await saveCertificateName(certName.trim());
      if (gender !== null) await setGender(gender, showGender && gender !== 'PREFER_NOT_TO_SAY' && gender !== '');
      if (user) setUser({ ...user, fullName: p.fullName.trim(), username: p.username.trim(), school: p.school.trim(), department: p.department.trim() || undefined, level: p.level || undefined, guestListVisibility: guests ?? user.guestListVisibility });
      toast('Profile saved');
      router.push('/me');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to save'); }
    finally { setBusy(false); }
  }

  const sections = [
    { id: 'profile', label: 'Profile', icon: UserRound },
    { id: 'school', label: 'School and interests', icon: GraduationCap },
    { id: 'account', label: 'Email and password', icon: KeyRound },
    { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
    { id: 'data', label: 'Your data', icon: Database },
  ] as const;
  const label = 'text-[15px] font-semibold';
  const card = 'box flex scroll-mt-28 flex-col gap-5 p-5 sm:p-6';
  const head = (title: string, body: string) => <div className="flex flex-col gap-1 border-b-2 border-mist pb-4"><h2 className="text-[18px] font-extrabold">{title}</h2><p className="text-[15px] text-muted">{body}</p></div>;
  const canSave = !busy && Boolean(names?.[0].trim() && names?.[1].trim()) && !(p.username.length < 3 && (p.username.length > 0 || Boolean(savedUsername)));

  return (
    <>
    <PageHero compact width="medium" id="edit-h" eyebrow="You · Settings" title={<>Your <em>settings.</em></>} lead="Your profile, your account, and who can see what." />
    <Rail width="medium" group="you" />
    <Band width="medium" tight inner="grid gap-8 pb-40 lg:grid-cols-[220px_minmax(0,1fr)] lg:pb-28">
      {/* Section links: a sticky list on wide screens, a row of chips on phones. */}
      <nav aria-label="Settings sections" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 lg:sticky lg:top-[calc(var(--nav-h)+24px)] lg:mx-0 lg:flex-col lg:self-start lg:overflow-visible lg:px-0">
        {sections.map(({ id, label: l, icon: Icon }) => (
          <a key={id} href={`#${id}`} className="inline-flex h-10 shrink-0 items-center gap-2 border-2 border-night bg-surface px-3 font-mono text-[12.5px] font-semibold text-ink hover:bg-tint lg:h-11 lg:w-full lg:text-[13px]"><Icon size={16} />{l}</a>
        ))}
      </nav>

      <div className="flex min-w-0 flex-col gap-8">
        <RequiredNote />

        <section id="profile" className={card}>
          {head('Profile', 'How you show up on your passport and on guest lists.')}
          {/* A live look at the top of your passport, with the photo you pick. */}
          <div className="overflow-hidden border-2 border-night">
            <div className="flex items-center gap-4 bg-surface p-4">
              <label className="relative shrink-0 cursor-pointer rounded-full bg-surface p-1" aria-busy={photoBusy}>
                {photoPreview
                  // A plain img, not the Avatar's next/image, because a local blob URL can't be optimized.
                  ? <span className={`block ${photoBusy ? 'opacity-70' : ''}`} style={{ width: 84, height: 84 }}><img src={photoPreview} alt="" width={84} height={84} className="size-full rounded-full object-cover shadow-[0_0_0_2px_var(--paper)]" /></span>
                  : <Avatar name={p.fullName} src={p.avatar} size={84} />}
                {photoBusy ? <span className="absolute inset-1 grid place-items-center rounded-full bg-ink/35 text-paper"><Loader2 size={22} className="animate-spin" /></span> : null}
                <span className="absolute right-0 bottom-0 grid size-8 place-items-center rounded-full border-2 border-surface bg-ink text-paper"><Camera size={15} /></span>
                <span className="sr-only">Change photo</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void photo(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </label>
              <div className="min-w-0 pb-1"><b className="block truncate text-[16px]">{p.fullName || 'Your name'}{pronouns ? <span className="ml-1.5 text-[14px] font-normal text-muted">({pronouns})</span> : null}</b><span className="block truncate text-[14px] text-muted">{p.username ? `@${p.username}` : 'Pick a username'}</span></div>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5"><span className={label}>First name<Req /></span><input className={field} autoComplete="given-name" value={names?.[0] ?? ''} maxLength={40} onChange={(e) => setName(0, e.target.value)} /></label>
            <label className="flex flex-col gap-1.5"><span className={label}>Last name<Req /></span><input className={field} autoComplete="family-name" value={names?.[1] ?? ''} maxLength={40} onChange={(e) => setName(1, e.target.value)} /></label>
            <label className="flex flex-col gap-1.5"><span className={label}>Username<Req /></span><input className={field} value={p.username} maxLength={30} autoCapitalize="none" spellCheck={false} onChange={(e) => set('username', e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} /><span className="text-[12.5px] text-muted">{savedUsername && p.username !== savedUsername ? 'Links to your old profile address stop working. Certificates keep working. You can change it once every 30 days.' : '3 to 30 small letters, numbers or _. You can change it once every 30 days.'}</span></label>
            {certName !== null ? <label className="flex flex-col gap-1.5 sm:col-span-2"><span className={label}>Name on certificates<Opt /></span><input className={field} value={certName} maxLength={100} onChange={(e) => { setTouched(true); setCertNameValue(e.target.value); }} placeholder={p.fullName} /><span className="text-[12.5px] text-muted">Your full name as it should appear on certificates, for example on school records. Leave it empty to use your name above.</span></label> : null}
            <label className="flex flex-col gap-1.5"><span className={label}>Pronouns<Opt /></span><input className={field} value={pronouns ?? ''} maxLength={30} onChange={(e) => { setTouched(true); setPronounsValue(e.target.value); }} placeholder="e.g. she/her, he/him, they/them" /><span className="text-[12.5px] text-muted">Shown next to your name</span></label>
            {gender !== null ? (
              <div className="flex flex-col gap-1.5"><span className={label}>Gender<Opt /></span>
                <div role="radiogroup" aria-label="Gender" className="flex flex-wrap gap-2">{GENDERS.map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={gender === v} onClick={() => { setTouched(true); setGenderValue(v); }} className={`h-11 border-2 px-3.5 text-[15px] font-semibold ${gender === v ? 'border-night bg-night text-[#F8F7F0]' : 'border-line hover:bg-mist'}`}>{l}</button>
                ))}</div>
                <span className="text-[12.5px] text-muted">Hidden unless you choose to show it, under Privacy</span>
              </div>
            ) : null}
          </div>
          <label className="flex flex-col gap-1.5"><span className={label}>Bio<Opt /></span><textarea className={`${field} min-h-[110px]`} maxLength={300} value={p.bio} onChange={(e) => set('bio', e.target.value)} placeholder="Tell people a little about yourself, your interests, or what you do." /><span className="text-[12.5px] text-muted">Shown on your profile · {p.bio.length}/300</span></label>
        </section>

        <section id="school" className={card}>
          {head('School and interests', 'Helps us suggest events and clubs near you.')}
          <label className="flex flex-col gap-1.5"><span className={label}>School<Opt /></span><input className={field} value={p.school} onChange={(e) => set('school', e.target.value)} placeholder="e.g. FUT Minna" /></label>
          <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
            <label className="flex flex-col gap-1.5"><span className={label}>Department<Opt /></span><input className={field} value={p.department} onChange={(e) => set('department', e.target.value)} placeholder="e.g. Computer Science" /></label>
            <label className="flex flex-col gap-1.5"><span className={label}>Level<Opt /></span><select className={field} value={p.level && !LEVELS.includes(p.level) ? OTHER : p.level} onChange={(e) => { pickedOtherLevel.current = e.target.value === OTHER; set('level', e.target.value === OTHER ? ' ' : e.target.value); }}><option value="">Choose</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}<option value={OTHER}>Other…</option></select>
              {p.level && !LEVELS.includes(p.level) ? <input autoFocus={pickedOtherLevel.current} className={`${field} mt-2`} value={p.level.trimStart()} maxLength={30} onChange={(e) => set('level', e.target.value || ' ')} placeholder="Type your level, e.g. HND 1" aria-label="Your level" /> : null}</label>
          </div>
          <div className="flex flex-col gap-1.5"><span className={label}>Interests<Opt /></span><Tags value={p.interests} onChange={(v) => set('interests', v)} placeholder="AI, Design, Debate…" label="Add an interest" /><span className="text-[12.5px] text-muted">Press Enter after each one</span></div>
          <div className="flex flex-col gap-1.5"><span className={label}>Skills<Opt /></span><Tags value={p.skills} onChange={(v) => set('skills', v)} placeholder="Python, Public speaking…" label="Add a skill" /></div>
          <div className="flex flex-col gap-2">
            <span className={label}>Links<Opt /></span>
            <span className="-mt-1 text-[13px] text-muted">LinkedIn, GitHub, X, Instagram or your portfolio. They show on your profile.</span>
            {p.links.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <input className={field} type="url" inputMode="url" value={l} maxLength={300} onChange={(e) => set('links', p.links.map((x, j) => (j === i ? e.target.value : x)))} placeholder="https://linkedin.com/in/your-name" aria-label={`Link ${i + 1}`} />
                <button type="button" onClick={() => set('links', p.links.filter((_, j) => j !== i))} className="shrink-0 px-2 py-2 text-[14px] font-semibold text-muted hover:text-ink" aria-label={`Remove link ${i + 1}`}>Remove</button>
              </div>
            ))}
            {p.links.length < 5 ? <button type="button" onClick={() => set('links', [...p.links, ''])} className="w-fit text-[14.5px] font-semibold text-green-text hover:underline">+ Add a link</button> : null}
          </div>
        </section>

        <section id="account" className="flex scroll-mt-28 flex-col gap-4">
          <div className="flex flex-col gap-1"><h2 className="text-[18px] font-extrabold">Email and password</h2><p className="text-[15px] text-muted">These save on their own, separately from the rest of this page.</p></div>
          <ChangeEmail />
          <OtherEmails />
          <PasswordSettings />
        </section>

        <section id="privacy" className={card}>
          {head('Privacy', 'Who can see you and what you’ve done.')}
          <div className="flex flex-col gap-2"><span className={label}>On event guest lists</span>
            {guests === null ? <div className="shimmer h-[74px]" /> : <div role="radiogroup" aria-label="On event guest lists" className="grid gap-2 sm:grid-cols-3">
              {([['VISIBLE', 'Show me', 'Name and photo, for everyone signed in'], ['DEPARTMENT_ONLY', 'Department only', 'Only students in my department see me'], ['HIDDEN', 'Hide me', 'Counted, never named']] as const).map(([v, t, s]) => (
                <button key={v} type="button" role="radio" aria-checked={guests === v} onClick={() => { setTouched(true); setGuests(v); }} className={`flex flex-col items-start gap-1 border-2 p-3 text-left ${guests === v ? 'border-night bg-tint' : 'border-line hover:bg-mist'}`}><b className="text-[15px]">{t}</b><small className="text-[12.5px] text-muted">{s}</small></button>
              ))}
            </div>}
          </div>
          <div className="flex flex-col">
            <span className={label}>On your profile</span>
            {gender && gender !== 'PREFER_NOT_TO_SAY' ? <Switch on={showGender} onChange={(v) => { setTouched(true); setShowGender(v); }} title="Show my gender" body="Off by default. Never shown on guest lists." /> : null}
            <Switch on={p.showSchool} onChange={(v) => set('showSchool', v)} title="Show my school" body="Your school on your public profile." />
            <Switch on={p.showHistory} onChange={(v) => set('showHistory', v)} title="Show my stamps" body="Your participation history, on your public profile. On by default, so people see the events you went to." />
            <Switch on={p.showCertificates} onChange={(v) => set('showCertificates', v)} title="Show certificates" body="Let people see and verify your certificates." />
            <Switch on={p.visibility === 'PRIVATE'} onChange={(v) => set('visibility', v ? 'PRIVATE' : 'PUBLIC')} title="Private profile" body="Nobody else can open your profile. You still appear on guest lists by the choice above." />
          </div>
        </section>

        <YourData />
      </div>

      {/* One save for profile, school and privacy; email and password save on their own. */}
      {touched || busy ? <div className="glass fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 border-t-2 border-night lg:bottom-0">
        <div className="mx-auto flex w-[min(calc(100%-30px),1040px)] items-center justify-end gap-3 py-3 md:w-[min(calc(100%-40px),1040px)]">
          <Link href="/me" className="inline-flex h-11 items-center px-3 font-semibold text-ink underline-offset-4 hover:underline">Cancel</Link>
          <Btn onClick={() => void save()} disabled={!canSave}>{busy ? 'Saving…' : 'Save changes'}</Btn>
        </div>
      </div> : null}
    </Band>
    </>
  );
}
