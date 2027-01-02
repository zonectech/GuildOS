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

const MAX_PICK = 10;
/** How long each photo stays in the viewer before the next one, like a status. */
const STORY_MS = 5000;

/** One person's photos in the album: the organizer first, then everyone in the order they first added. */
type Group = { key: string; by: Memory['by']; fromHost: boolean; photos: Memory[] };
function groupByPerson(list: Memory[]): Group[] {
  const map = new Map<string, Group>();
  for (const p of list) {
    const key = p.by.id || p.by.username || p.by.name;
    const g = map.get(key) ?? { key, by: p.by, fromHost: false, photos: [] };
    g.photos.push(p); g.fromHost = g.fromHost || p.fromHost;
    map.set(key, g);
  }
  const all = [...map.values()];
  return [...all.filter((g) => g.fromHost), ...all.filter((g) => !g.fromHost)];
}

/** Photos you've already watched, kept on this device so a circle stays pale on your next visit. */
const seenKey = (eventId: string) => `album-seen:${eventId}`;
function readSeen(eventId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(seenKey(eventId)) || '[]') as string[]); } catch { return new Set(); }
}
function writeSeen(eventId: string, seen: Set<string>) {
  try { localStorage.setItem(seenKey(eventId), JSON.stringify([...seen].slice(-500))); } catch { /* storage full or blocked: fine */ }
}

/**
 * The event's album: photos from people who were checked in, and from its organizers.
 * It shows only once it has a photo, or when the viewer can add one.
 */
export function MemoriesSection({ eventId, eventTitle, signedIn }: { eventId: string; eventTitle: string; signedIn: boolean }) {
  const toast = useToast();
  const [album, setAlbum] = useState<Album | null>(null);
  const [adding, setAdding] = useState(false);
  // The viewer: which person's photos, and which photo.
  const [open, setOpen] = useState<{ g: number; i: number } | null>(null);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  useEffect(() => { setSeen(readSeen(eventId)); }, [eventId]);
  const markSeen = useCallback((id: string) => {
    setSeen((cur) => { if (cur.has(id)) return cur; const next = new Set(cur); next.add(id); writeSeen(eventId, next); return next; });
  }, [eventId]);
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

  const groups = useMemo(() => groupByPerson(album?.memories ?? []), [album]);
  if (!album || (!album.total && !album.viewer.canAdd)) return null;
  const v = album.viewer;
  const current = open ? groups[open.g]?.photos[open.i] : undefined;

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
          {/* One circle per person: a ring split into one piece per photo, and their photo count. */}
          <div className="no-bar -mx-1 flex gap-4 overflow-x-auto px-1 pt-1 pb-2" role="list" aria-label="People who added photos">
            {groups.map((g, gi) => {
              const done = g.photos.every((p) => seen.has(p.id));
              return (
                <button key={g.key} type="button" role="listitem" onClick={() => setOpen({ g: gi, i: done ? 0 : Math.max(0, g.photos.findIndex((p) => !seen.has(p.id))) })}
                  aria-label={`${g.by.name}${g.fromHost ? ', organizer' : ''}, ${g.photos.length} photo${g.photos.length === 1 ? '' : 's'}${done ? ', seen' : ''}`}
                  className="flex w-[76px] shrink-0 flex-col items-center gap-1.5 md:w-[92px]">
                  <span className="relative size-[72px] md:size-[86px]">
                    <StoryRing count={g.photos.length} seen={done} />
                    <span className={`absolute inset-[6px] grid place-items-center overflow-hidden rounded-full ${done ? 'opacity-75' : ''}`}><Avatar name={g.by.name} src={g.by.avatar} size={74} ring={false} className="!size-full !min-h-0 !min-w-0" /></span>
                    <span className="absolute -right-0.5 -bottom-0.5 grid h-6 min-w-6 place-items-center border-2 border-paper bg-coral px-1.5 font-mono text-[12.5px] font-bold text-night">{g.photos.length}</span>
                  </span>
                  <span className="max-w-full truncate text-center text-[13px] font-semibold leading-tight">{g.by.name}</span>
                  {g.fromHost ? <span className="-mt-1 font-mono text-[10.5px] font-semibold tracking-[.06em] text-gold uppercase">Organizer</span> : null}
                </button>
              );
            })}
          </div>
          {album.nextOffset ? <div className="mt-3"><Btn kind="secondary" wide onClick={loadMore} disabled={more}>{more ? 'Loading…' : 'Load more photos'}</Btn></div> : null}
        </>
      ) : null}

      {open && current ? <StoryView key={`${open.g}`} group={groups[open.g]} index={open.i} isHost={v.isHost} signedIn={signedIn}
        onSeen={markSeen} onClose={() => setOpen(null)}
        onMove={(step) => {
          const g = groups[open.g];
          const i = open.i + step;
          if (i >= 0 && i < g.photos.length) setOpen({ g: open.g, i });
          else if (i >= g.photos.length) { if (open.g + 1 < groups.length) setOpen({ g: open.g + 1, i: 0 }); else setOpen(null); }
          else if (open.g > 0) setOpen({ g: open.g - 1, i: groups[open.g - 1].photos.length - 1 });
        }}
        onDelete={() => act(() => deleteMemory(current.id), 'Photo deleted')}
        onHide={(hidden) => act(() => hideMemory(current.id, hidden), hidden ? 'Photo hidden from the album' : 'Photo is back in the album')}
        onReport={() => act(() => reportMemory(current.id), 'Thanks. The organizers will take a look.')} /> : null}

      <AddPhotosSheet open={adding} onClose={() => setAdding(false)} eventId={eventId} eventTitle={eventTitle} remaining={v.remaining}
        onAdded={(n) => { setAdding(false); toast(`${n} photo${n === 1 ? '' : 's'} added to the album`); load(); }} />
    </section>
  );
}

/** The ring around a person's circle: one piece per photo, lime until you've seen them all. */
function StoryRing({ count, seen }: { count: number; seen: boolean }) {
  const r = 46; const c = 2 * Math.PI * r; const gap = count > 1 ? Math.min(6, c / count / 3) : 0; const seg = c / Math.max(count, 1);
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
      {Array.from({ length: Math.min(count, 30) }, (_, i) => (
        <circle key={i} cx="50" cy="50" r={r} fill="none" strokeWidth="5" stroke={seen ? 'color-mix(in srgb, var(--tint) 45%, transparent)' : 'var(--coral)'}
          strokeDasharray={`${seg - gap} ${c - seg + gap}`} strokeDashoffset={-i * seg} />
      ))}
    </svg>
  );
}

/**
 * One person's photos, full screen, like a status: bars on top, each photo for a few seconds, tap the
 * right side for the next and the left side to go back. At the end it moves on to the next person.
 */
function StoryView({ group, index, isHost, signedIn, onSeen, onMove, onClose, onDelete, onHide, onReport }: {
  group: Group; index: number; isHost: boolean; signedIn: boolean; onSeen: (id: string) => void; onMove: (step: -1 | 1) => void;
  onClose: () => void; onDelete: () => void; onHide: (hidden: boolean) => void; onReport: () => void;
}) {
  const memory = group.photos[index];
  const close = useRef<HTMLButtonElement>(null);
  // Delete asks once more: the photo and its file are gone for good. The clock stops while it asks.
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [held, setHeld] = useState(false);
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  const paused = confirming || held;
  useEffect(() => { close.current?.focus(); }, []);
  // Set once the current photo's time is up, so a photo moves on only once.
  const advanced = useRef(false);
  useEffect(() => { onSeen(memory.id); setProgress(0); setConfirming(false); advanced.current = false; }, [memory.id, onSeen]);
  // The clock: it fills the current bar and moves on when full, and it waits while paused.
  useEffect(() => {
    if (paused) return;
    let raf = 0; let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      setProgress((p) => {
        const next = p + dt / STORY_MS;
        if (next >= 1) {
          if (!advanced.current) { advanced.current = true; window.setTimeout(() => onMove(1), 0); }
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, memory.id, onMove]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') onMove(-1);
      else if (e.key === 'ArrowRight') onMove(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, onMove]);
  const arrow = 'absolute top-1/2 z-10 hidden size-12 -translate-y-1/2 place-items-center border-2 border-cream/40 bg-night/70 hover:bg-cream/10 md:grid';
  return (
    <div role="dialog" aria-modal="true" aria-label={`${group.by.name}: photo ${index + 1} of ${group.photos.length}`} className="fixed inset-0 z-[80] flex flex-col bg-night text-cream">
      <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
        {group.photos.map((p, i) => (
          <span key={p.id} className="h-[3px] flex-1 overflow-hidden bg-cream/30"><i className="block h-full bg-cream" style={{ width: `${i < index ? 100 : i === index ? progress * 100 : 0}%` }} /></span>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 px-3 pt-2 pb-2">
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar name={group.by.name} src={group.by.avatar} size={36} />
          <span className="min-w-0"><b className="block truncate text-[15px]">{group.by.name}{group.fromHost ? ' · Organizer' : ''}</b>
            <small className="block text-[12.5px] text-sand">Photo {index + 1} of {group.photos.length}{memory.audience === 'ATTENDEES' ? ' · attendee album only' : ''}{memory.hidden ? ' · hidden from the album' : ''}</small></span>
        </span>
        <button ref={close} type="button" onClick={onClose} aria-label="Close photos" className="grid size-11 shrink-0 place-items-center border-2 border-cream/40 hover:bg-cream/10"><X size={20} /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-3"
        onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)} onPointerLeave={() => setHeld(false)} onPointerCancel={() => setHeld(false)}
        onTouchStart={(e) => { const t = e.touches[0]; touch.current = t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null; }}
        onTouchEnd={(e) => {
          const start = touch.current; touch.current = null;
          const t = e.changedTouches[0];
          if (!start || !t) return;
          const dx = t.clientX - start.x; const dy = t.clientY - start.y;
          if (dy > 80 && Math.abs(dy) > Math.abs(dx)) { onClose(); return; }
          if (Math.abs(dx) > 50) onMove(dx < 0 ? 1 : -1);
        }}>
        <img src={mediaUrl(memory.image)} alt={memory.caption || `Photo from ${group.by.name}`} className={`max-h-full max-w-full object-contain ${memory.hidden ? 'opacity-50' : ''}`} />
        {/* Tap zones: the left side goes back, the right side goes on. */}
        <button type="button" aria-label="Previous photo" onClick={() => onMove(-1)} className="absolute inset-y-0 left-0 w-2/5 cursor-pointer" />
        <button type="button" aria-label="Next photo" onClick={() => onMove(1)} className="absolute inset-y-0 right-0 w-3/5 cursor-pointer" />
        <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => onMove(-1)} className={`${arrow} left-3`}><ChevronLeft size={24} /></button>
        <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => onMove(1)} className={`${arrow} right-3`}><ChevronRight size={24} /></button>
      </div>
      <div className="flex flex-col gap-3 p-4">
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
        <p className="text-center text-[12.5px] text-sand md:hidden">Tap the right side for the next photo, the left side to go back</p>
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
