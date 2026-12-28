'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Mic, Trash2 } from 'lucide-react';
import { addSpeaker, removeSpeaker, uploadSpeakerPhoto, type SpeakerInput } from '@/lib/api/host';
import { getEvent } from '@/lib/api/events';
import type { EventDetail } from '@/lib/api/types';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

const field = 'min-w-0 rounded-2xl border-2 border-line bg-raised px-4 py-2.5 text-[15px] outline-none focus:border-green-text';
const KINDS: { value: NonNullable<SpeakerInput['speakerType']>; label: string }[] = [
  { value: 'GUEST', label: 'Guest speaker' }, { value: 'WORKSHOP', label: 'Workshop lead' },
  { value: 'PANEL', label: 'Panelist' }, { value: 'TRAINER', label: 'Trainer' },
];

/** "Speakers": the people shown under Speakers on the event page. Anyone can be added; no account needed. */
export function EventSpeakers({ eventId, slug }: { eventId: string; slug: string }) {
  const toast = useToast();
  const [list, setList] = useState<EventDetail['speakers'] | null>(null);
  const [form, setForm] = useState<SpeakerInput>({ fullName: '', title: '', organization: '', speakerType: 'GUEST' });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => getEvent(slug).then((d) => setList(d.speakers)), [slug]);
  // A draft isn't public yet, so its page may not load: start from an empty list then.
  useEffect(() => { load().catch(() => setList([])); }, [load]);

  async function add() {
    if (!form.fullName.trim()) { toast('Add the speaker’s name'); return; }
    setBusy('add');
    try {
      const path = photo ? await uploadSpeakerPhoto(photo) : '';
      await addSpeaker(eventId, { ...form, fullName: form.fullName.trim(), photo: path });
      setForm({ fullName: '', title: '', organization: '', speakerType: form.speakerType });
      setPhoto(null);
      if (fileRef.current) fileRef.current.value = '';
      await load();
      toast('Speaker added');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to add the speaker'); }
    finally { setBusy(''); }
  }
  async function remove(id: string) {
    setBusy(id);
    try { await removeSpeaker(eventId, id); await load(); toast('Removed'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to remove'); }
    finally { setBusy(''); }
  }

  return (
    <details className="group rounded-none border-2 border-line bg-surface open:p-5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 font-extrabold open:px-0 open:py-0">
        <span className="grid size-9 place-items-center rounded-full bg-tint text-green-text"><Mic size={17} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px]">Speakers</span><small className="block text-[12.5px] font-normal text-muted">{list?.length ?? 0} on the event page · guests, trainers, panelists</small></span>
        <span className="text-[14px] font-semibold text-green-text group-open:hidden">Manage</span>
      </summary>
      <div className="mt-5 flex flex-col gap-4">
        <p className="text-[14px] text-muted">Speakers show on the event page with their photo, title and organization. They don’t need a Kintriva account.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={field} value={form.fullName} maxLength={80} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Full name" aria-label="Speaker name" />
          <select className={field} value={form.speakerType} onChange={(e) => setForm({ ...form, speakerType: e.target.value as SpeakerInput['speakerType'] })} aria-label="Speaker role">
            {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
          <input className={field} value={form.title} maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title, e.g. Product designer" aria-label="Speaker title" />
          <input className={field} value={form.organization} maxLength={80} onChange={(e) => setForm({ ...form, organization: e.target.value })} placeholder="Organization, e.g. Flutterwave" aria-label="Speaker organization" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-[14px] font-semibold text-green-text">
            <Camera size={16} />{photo ? photo.name : 'Add a photo (optional)'}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
          <Btn size="sm" className="ml-auto" disabled={busy === 'add'} onClick={() => void add()}>{busy === 'add' ? 'Adding…' : 'Add speaker'}</Btn>
        </div>
        <ul className="divide-y divide-line">
          {list?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={s.name} src={s.photo} size={36} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{s.name}</span><small className="block truncate text-[13px] text-muted">{[s.title, s.organization].filter(Boolean).join(' · ')}</small></span>
              <button type="button" aria-label={`Remove ${s.name}`} disabled={busy === s.id} onClick={() => void remove(s.id)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-mist hover:text-ink"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
        {list?.length === 0 ? <p className="text-[14px] text-muted">No speakers yet.</p> : null}
      </div>
    </details>
  );
}
