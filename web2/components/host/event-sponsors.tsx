'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Handshake, ImagePlus, Trash2 } from 'lucide-react';
import { addSponsor, removeSponsor, uploadSpeakerPhoto, type SponsorInput } from '@/lib/api/host';
import { getEvent } from '@/lib/api/events';
import { getChapter, setChapterSponsorHidden } from '@/lib/api/chapter';
import type { EventDetail } from '@/lib/api/types';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

const field = 'min-w-0 rounded-2xl border-2 border-line bg-raised px-4 py-2.5 text-[15px] outline-none focus:border-green-text';
const EMPTY: SponsorInput = { name: '', website: '', showOnCertificate: false };

/** "Sponsors": the brands shown under "Sponsored by" on the event page, and on certificates if ticked. */
export function EventSponsors({ eventId, slug }: { eventId: string; slug: string }) {
  const toast = useToast();
  const [list, setList] = useState<EventDetail['sponsors'] | null>(null);
  const [chapter, setChapter] = useState<EventDetail['chapterSponsor']>(null);
  const [pendingOrg, setPendingOrg] = useState('');
  const [form, setForm] = useState<SponsorInput>(EMPTY);
  const [logo, setLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => getEvent(slug).then((d) => {
    setList(d.sponsors); setChapter(d.chapterSponsor);
    // Owners see why no organization is listed yet; anyone else's request is refused and ignored.
    if (!d.chapterSponsor) getChapter(d.event.community.id).then((c) => setPendingOrg(c.organization && (c.status === 'PENDING' || c.status === 'MORE_INFO') ? c.organization : '')).catch(() => setPendingOrg(''));
  }), [slug]);
  // A draft isn't public yet, so its page may not load: start from an empty list then.
  useEffect(() => { load().catch(() => setList([])); }, [load]);

  async function add() {
    const name = form.name.trim();
    const website = (form.website ?? '').trim();
    if (!name) { toast('Add the sponsor’s name'); return; }
    if (website && !/^https:\/\/\S+$/i.test(website)) { toast('The website needs to start with https://'); return; }
    setBusy('add');
    try {
      const path = logo ? await uploadSpeakerPhoto(logo) : '';
      await addSponsor(eventId, { name, website, logo: path, showOnCertificate: Boolean(form.showOnCertificate) });
      setForm(EMPTY); setLogo(null);
      if (fileRef.current) fileRef.current.value = '';
      await load();
      toast('Sponsor added');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to add the sponsor'); }
    finally { setBusy(''); }
  }
  async function toggleChapter(hidden: boolean) {
    setBusy('chapter');
    try { await setChapterSponsorHidden(eventId, hidden); await load(); toast(hidden ? 'Hidden on this event' : 'Shown on this event'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to change this'); }
    finally { setBusy(''); }
  }
  async function remove(id: string) {
    setBusy(id);
    try { await removeSponsor(eventId, id); await load(); toast('Removed'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to remove'); }
    finally { setBusy(''); }
  }

  return (
    <details className="group rounded-none border-2 border-line bg-surface open:p-5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 font-extrabold open:px-0 open:py-0">
        <span className="grid size-9 place-items-center rounded-full bg-tint text-green-text"><Handshake size={17} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px]">Sponsors</span><small className="block text-[12.5px] font-normal text-muted">{list?.length ?? 0} on the event page · brands and partners backing it</small></span>
        <span className="text-[14px] font-semibold text-green-text group-open:hidden">Manage</span>
      </summary>
      <div className="mt-5 flex flex-col gap-4">
        <p className="text-[14px] text-muted">{chapter || pendingOrg ? 'Your chapter’s organization is added to every event for you. You can hide it on one event, and add other sponsors.' : 'Sponsors show under “Sponsored by” on the event page with their logo. Tick the box to also put their logo on certificates.'}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={field} value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sponsor name" aria-label="Sponsor name" />
          <input className={field} value={form.website} inputMode="url" onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="Website (optional), https://…" aria-label="Sponsor website" />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-[14px] font-semibold text-green-text">
            <ImagePlus size={16} />{logo ? logo.name : 'Add a logo (optional)'}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-[14px]">
            <input type="checkbox" className="size-4 accent-[var(--green)]" checked={Boolean(form.showOnCertificate)} onChange={(e) => setForm({ ...form, showOnCertificate: e.target.checked })} />
            Show logo on certificates
          </label>
          <Btn size="sm" className="ml-auto" disabled={busy === 'add'} onClick={() => void add()}>{busy === 'add' ? 'Adding…' : 'Add sponsor'}</Btn>
        </div>
        <ul className="divide-y divide-line">
          {pendingOrg && !chapter ? <li className="py-2.5 text-[14px] text-muted">{pendingOrg} is added here by itself once a reviewer verifies your chapter.</li> : null}
          {chapter ? (
            <li className="flex items-center gap-3 py-2.5">
              {chapter.logo ? <img src={chapter.logo} alt="" className="size-9 shrink-0 rounded-full bg-cream object-contain" /> : <span className="grid size-9 shrink-0 place-items-center rounded-full bg-cream text-[13px] font-bold text-[#3D1D7D]">{chapter.name.slice(0, 1).toUpperCase()}</span>}
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{chapter.name}</span><small className="block truncate text-[13px] text-muted">{chapter.hidden ? 'Hidden on this event' : 'Added automatically · chapter organization'}</small></span>
              <button type="button" disabled={busy === 'chapter'} onClick={() => void toggleChapter(!chapter.hidden)} className="text-[14px] font-bold text-green-text hover:underline">{chapter.hidden ? 'Show on this event' : 'Hide on this event'}</button>
            </li>
          ) : null}
          {list?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              {s.logo ? <img src={s.logo} alt="" className="size-9 shrink-0 object-contain" /> : <span className="grid size-9 shrink-0 place-items-center bg-mist text-[13px] font-bold">{s.name.slice(0, 2).toUpperCase()}</span>}
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{s.name}</span><small className="block truncate text-[13px] text-muted">{['Added by you', s.website.replace(/^https:\/\//, ''), s.onCertificate ? 'on certificates' : ''].filter(Boolean).join(' · ')}</small></span>
              <button type="button" aria-label={`Remove ${s.name}`} disabled={busy === s.id} onClick={() => void remove(s.id)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-mist hover:text-ink"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
        {list?.length === 0 && !chapter && !pendingOrg ? <p className="text-[14px] text-muted">No sponsors yet.</p> : null}
      </div>
    </details>
  );
}
