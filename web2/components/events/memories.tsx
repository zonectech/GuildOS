'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, EyeOff, Eye, Flag, Plus, Trash2, X } from 'lucide-react';
import { addToAlbum, deleteMemory, eventAlbum, hideMemory, reportMemory, type Album, type Memory, type MemoryAudience } from '@/lib/api/memories';
import { mediaUrl } from '@/lib/api/client';
import { shrinkImage } from '@/lib/shrink-image';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { Sheet } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';

type Filter = 'all' | 'host' | 'mine';
const MAX_PICK = 10;

/**
 * The event's album: photos from people who were checked in, and from its organizers.
 * It shows only once it has a photo, or when the viewer can add one.
 */
export function MemoriesSection({ eventId, eventTitle, signedIn }: { eventId: string; eventTitle: string; signedIn: boolean }) {
  const toast = useToast();
  const [album, setAlbum] = useState<Album | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Memory | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(() => { eventAlbum(eventId).then(setAlbum).catch(() => setAlbum(null)); }, [eventId]);
  useEffect(() => { load(); }, [load, signedIn]);
  useEffect(() => {
    if (album && window.location.hash === '#memories') document.getElementById('memories')?.scrollIntoView({ block: 'start' });
  }, [album]);

  const loadMore = async () => {
    if (!album?.nextOffset) return;
    setMore(true);
    try {
      const next = await eventAlbum(eventId, album.nextOffset);
      setAlbum({ ...next, memories: [...album.memories, ...next.memories] });
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to load more photos'); }
    setMore(false);
  };

  const shown = useMemo(() => (album?.memories ?? []).filter((p) => filter === 'all' || (filter === 'host' ? p.fromHost : p.mine)), [album, filter]);
  if (!album || (!album.total && !album.viewer.canAdd)) return null;
  const v = album.viewer;
  const hasHost = album.memories.some((p) => p.fromHost);
  const hasMine = album.memories.some((p) => p.mine);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); toast(done); setOpen(null); load(); } catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); }
  };

  return (
    <section id="memories" aria-labelledby="memories-h" className="scroll-mt-24">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <span className="font-mono text-[13px] font-semibold uppercase tracking-[.1em] text-green-text">Memories</span>
          <h2 id="memories-h" className="text-[19px] font-extrabold">The album</h2>
        </div>
        {album.total ? <span className="text-[14px] text-muted">{album.total} photo{album.total === 1 ? '' : 's'} · {album.people} {album.people === 1 ? 'person' : 'people'}</span> : null}
      </div>

      {v.canAdd ? (
        <div className="mb-4 flex flex-col gap-3 border-2 border-line bg-deep p-4 text-cream shadow-card sm:flex-row sm:items-center">
          <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center border-2 border-night bg-coral text-night"><Camera size={20} /></span>
          <span className="min-w-0 flex-1">
            <b className="block text-[16px] leading-tight">{v.isHost && !v.attended ? 'Add photos from your event.' : 'You were there. Add your photos.'}</b>
            <span className="block text-[15px] text-sand">{v.remaining === MAX_PICK ? `Up to ${MAX_PICK} photos.` : `${v.remaining} more photo${v.remaining === 1 ? '' : 's'} allowed.`} They join the album{v.attended ? ' and your passport stamp' : ''}.</span>
          </span>
          {v.remaining > 0 ? <Btn onClick={() => setAdding(true)}><Plus size={16} />Add photos</Btn> : null}
        </div>
      ) : null}

      {album.total ? (
        <>
          {hasHost || hasMine ? (
            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Show photos">
              {([['all', 'All'], ...(hasHost ? [['host', 'From the organizer']] : []), ...(hasMine ? [['mine', 'Mine']] : [])] as [Filter, string][]).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                  className={`h-9 border-2 border-line px-3 text-[14px] font-semibold ${filter === k ? 'bg-night text-cream' : 'bg-surface text-ink hover:bg-mist'}`}>{label}</button>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {shown.map((p, i) => (
              <button key={p.id} type="button" onClick={() => setOpen(p)} aria-label={`Open photo ${i + 1}${p.caption ? `: ${p.caption}` : ''}`}
                className="relative aspect-square overflow-hidden border-2 border-line bg-mist">
                <img src={mediaUrl(p.image)} alt="" loading="lazy" decoding="async" className={`size-full object-cover ${p.hidden ? 'opacity-40' : ''}`} />
                {p.fromHost ? <span className="absolute bottom-1 left-1 bg-night px-1 font-mono text-[9.5px] font-semibold text-cream">HOST</span> : null}
                {p.hidden ? <span className="absolute inset-x-1 top-1 bg-night px-1 text-center text-[10.5px] font-semibold text-cream">Hidden</span> : null}
              </button>
            ))}
          </div>
          {album.nextOffset ? <div className="mt-3"><Btn kind="secondary" wide onClick={loadMore} disabled={more}>{more ? 'Loading…' : 'See more photos'}</Btn></div> : null}
        </>
      ) : null}

      {open ? <PhotoView key={open.id} memory={open} isHost={v.isHost} signedIn={signedIn} onClose={() => setOpen(null)}
        position={{ at: shown.findIndex((p) => p.id === open.id) + 1, of: shown.length }}
        onMove={(step) => { const i = shown.findIndex((p) => p.id === open.id); const next = shown[i + step]; if (next) setOpen(next); }}
        onDelete={() => act(() => deleteMemory(open.id), 'Photo deleted')}
        onHide={(hidden) => act(() => hideMemory(open.id, hidden), hidden ? 'Photo hidden from the album' : 'Photo is back in the album')}
        onReport={() => act(() => reportMemory(open.id), 'Thanks. The organizers will take a look.')} /> : null}

      <AddPhotosSheet open={adding} onClose={() => setAdding(false)} eventId={eventId} eventTitle={eventTitle} remaining={v.remaining}
        onAdded={(n) => { setAdding(false); toast(`${n} photo${n === 1 ? '' : 's'} added to the album`); load(); }} />
    </section>
  );
}

function PhotoView({ memory, isHost, signedIn, position, onMove, onClose, onDelete, onHide, onReport }: {
  memory: Memory; isHost: boolean; signedIn: boolean; position: { at: number; of: number }; onMove: (step: -1 | 1) => void;
  onClose: () => void; onDelete: () => void; onHide: (hidden: boolean) => void; onReport: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  // Delete asks once more: the photo and its file are gone for good.
  const [confirming, setConfirming] = useState(false);
  const touch = useRef<number | null>(null);
  const hasPrev = position.at > 1;
  const hasNext = position.at > 0 && position.at < position.of;
  useEffect(() => { close.current?.focus(); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && hasPrev) onMove(-1);
      else if (e.key === 'ArrowRight' && hasNext) onMove(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, onMove, hasPrev, hasNext]);
  const arrow = 'absolute top-1/2 z-10 grid size-12 -translate-y-1/2 place-items-center border-2 border-cream/40 bg-night/70 hover:bg-cream/10';
  return (
    <div role="dialog" aria-modal="true" aria-label={`Photo ${position.at} of ${position.of}`} className="fixed inset-0 z-[80] flex flex-col bg-night/95 text-cream" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 p-3" onClick={(e) => e.stopPropagation()}>
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar name={memory.by.name} src={memory.by.avatar} size={36} />
          <span className="min-w-0"><b className="block truncate text-[15px]">{memory.by.name}{memory.fromHost ? ' · Host' : ''}</b>{memory.audience === 'ATTENDEES' ? <small className="block text-[12px] text-sand">In the attendee album only</small> : null}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          {position.of > 1 ? <span className="font-mono text-[13.5px] text-sand">{position.at} / {position.of}</span> : null}
          <button ref={close} type="button" onClick={onClose} aria-label="Close photo" className="grid size-11 place-items-center border-2 border-cream/40 hover:bg-cream/10"><X size={20} /></button>
        </span>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-3"
        onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
        onTouchEnd={(e) => {
          const start = touch.current; touch.current = null;
          const end = e.changedTouches[0]?.clientX;
          if (start === null || end === undefined || Math.abs(end - start) < 50) return;
          if (end < start && hasNext) onMove(1); else if (end > start && hasPrev) onMove(-1);
        }}>
        <img src={mediaUrl(memory.image)} alt={memory.caption || 'Photo from the event'} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
        {hasPrev ? <button type="button" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); onMove(-1); }} className={`${arrow} left-2`}><ChevronLeft size={24} /></button> : null}
        {hasNext ? <button type="button" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); onMove(1); }} className={`${arrow} right-2`}><ChevronRight size={24} /></button> : null}
      </div>
      <div className="flex flex-col gap-3 p-4" onClick={(e) => e.stopPropagation()}>
        {memory.caption ? <p className="text-[16px]">{memory.caption}</p> : null}
        <div className="flex flex-wrap gap-2">
          {memory.mine || isHost ? (confirming ? (
            <span className="flex flex-wrap items-center gap-2" role="group" aria-label="Delete this photo?">
              <span className="text-[14px] font-semibold">Delete for good?</span>
              <button type="button" onClick={onDelete} className="inline-flex h-11 items-center gap-2 border-2 border-coral bg-coral px-3 text-[14px] font-semibold text-night"><Trash2 size={16} />Yes, delete</button>
              <button type="button" onClick={() => setConfirming(false)} className="inline-flex h-11 items-center border-2 border-cream/40 px-3 text-[14px] font-semibold hover:bg-cream/10">Keep it</button>
            </span>
          ) : <button type="button" onClick={() => setConfirming(true)} className="inline-flex h-11 items-center gap-2 border-2 border-cream/40 px-3 text-[14px] font-semibold hover:bg-cream/10"><Trash2 size={16} />Delete</button>) : null}
          {isHost ? <button type="button" onClick={() => onHide(!memory.hidden)} className="inline-flex h-11 items-center gap-2 border-2 border-cream/40 px-3 text-[14px] font-semibold hover:bg-cream/10">{memory.hidden ? <><Eye size={16} />Show in the album</> : <><EyeOff size={16} />Hide from the album</>}</button> : null}
          {signedIn && !memory.mine && !isHost ? <button type="button" onClick={onReport} className="inline-flex h-11 items-center gap-2 border-2 border-cream/40 px-3 text-[14px] font-semibold hover:bg-cream/10"><Flag size={16} />Report</button> : null}
        </div>
      </div>
    </div>
  );
}

function AddPhotosSheet({ open, onClose, eventId, eventTitle, remaining, onAdded }: {
  open: boolean; onClose: () => void; eventId: string; eventTitle: string; remaining: number; onAdded: (n: number) => void;
}) {
  const [picked, setPicked] = useState<{ file: File; url: string }[]>([]);
  const [caption, setCaption] = useState('');
  const [audience, setAudience] = useState<MemoryAudience>('PUBLIC');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const room = Math.max(0, remaining - picked.length);

  // Preview links are freed when a photo is removed, when the sheet closes and when it unmounts.
  const urls = useRef<string[]>([]);
  useEffect(() => { urls.current = picked.map((p) => p.url); }, [picked]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => {
    if (open) return;
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    setPicked([]); setCaption(''); setAudience('PUBLIC'); setError('');
  }, [open]);

  const choose = (list: FileList | null) => {
    if (!list) return;
    const files = [...list].slice(0, room);
    if (list.length > room) setError(`You can add ${remaining} photo${remaining === 1 ? '' : 's'} to this album, so only the first ${files.length} were kept.`);
    setPicked((cur) => [...cur, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    if (input.current) input.current.value = '';
  };

  const submit = async () => {
    if (!picked.length || busy) return;
    setBusy(true); setError('');
    try {
      const blobs = await Promise.all(picked.map((p) => shrinkImage(p.file)));
      const result = await addToAlbum(eventId, blobs, caption.trim(), audience);
      onAdded(result.added);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to add the photos'); }
    setBusy(false);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Add your photos">
      <div className="flex flex-col gap-4 p-4">
        <p className="font-mono text-[12.5px] font-semibold uppercase tracking-[.08em] text-muted">{eventTitle}</p>
        <div className="grid grid-cols-4 gap-2">
          {picked.map((p, i) => (
            <span key={p.url} className="relative aspect-square overflow-hidden border-2 border-line bg-mist">
              <img src={p.url} alt="" className="size-full object-cover" />
              <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => { URL.revokeObjectURL(p.url); setPicked((cur) => cur.filter((x) => x !== p)); }}
                className="absolute right-1 top-1 grid size-7 place-items-center border-2 border-line bg-surface"><X size={14} /></button>
            </span>
          ))}
          {room > 0 ? (
            <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 border-2 border-dashed border-deep bg-mist text-[12px] font-semibold text-green-text hover:bg-tint">
              <Plus size={20} />{picked.length ? 'Add more' : 'Choose'}
              <input ref={input} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => choose(e.target.files)} />
            </label>
          ) : null}
        </div>
        <p className="text-[14px] text-muted">{picked.length} of {remaining} photo{remaining === 1 ? '' : 's'} · made smaller before upload to save data</p>

        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Caption (optional)</span>
          <textarea rows={2} maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)}
            className="resize-none border-2 border-line bg-surface px-3 py-2.5 text-[16px]" placeholder="What was happening?" />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[15px] font-semibold">Who can see them</legend>
          {([['PUBLIC', 'Everyone who views the event', 'Shown in the public album'], ['ATTENDEES', 'The attendee album only', "Left out of the public album; shown to people who were checked in. Anyone you send a photo's link to can still open it."]] as [MemoryAudience, string, string][]).map(([k, label, hint]) => (
            <label key={k} className={`flex cursor-pointer items-start gap-3 border-2 border-line p-3 ${audience === k ? 'bg-coral text-night' : 'bg-surface'}`}>
              <input type="radio" name="memory-audience" checked={audience === k} onChange={() => setAudience(k)} className="mt-0.5 size-5 accent-[#190A38]" />
              <span><b className="block text-[16px]">{label}</b><small className={`block text-[14px] ${audience === k ? 'text-night/80' : 'text-muted'}`}>{hint}</small></span>
            </label>
          ))}
        </fieldset>

        <p className="text-[14px] text-muted">Only add photos you took or have permission to share. The organizers can hide any photo. Deleting a photo removes it for good.</p>
        {error ? <p role="alert" className="text-[15px] font-semibold text-coral-text">{error}</p> : null}
        <Btn wide size="lg" onClick={submit} disabled={!picked.length || busy}>
          {busy ? 'Adding…' : picked.length ? `Add ${picked.length} photo${picked.length === 1 ? '' : 's'} to the album` : 'Choose photos first'}
        </Btn>
      </div>
    </Sheet>
  );
}
