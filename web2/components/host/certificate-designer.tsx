'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ImagePlus, PenLine, QrCode, Type, X } from 'lucide-react';
import { mediaUrl } from '@/lib/api/client';
import { uploadCertificateFile, type CertificateBox, type EventDraft } from '@/lib/api/host';
import { useToast } from '@/components/ui/toast';
import { Opt } from '@/components/ui/req';

type Set = <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => void;
type Target = 'name' | 'qr' | 'signature';

const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[15.5px] outline-none transition-colors focus:border-green-text';
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Uploads one image (artwork or signature) and hands back its stored path. */
function useUpload(kind: 'certificateTemplate' | 'certificateTeamTemplate' | 'signature', onDone: (path: string) => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function pick(file: File | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('That image is over 5 MB'); return; }
    setBusy(true);
    try { onDone(await uploadCertificateFile(kind, file)); } catch (e) { toast(e instanceof Error ? e.message : 'Upload failed'); } finally { setBusy(false); }
  }
  return { busy, pick };
}

/** The certificate's design (Kintriva's or the organizer's artwork) and its one signer. */
export function CertificateDesigner({ draft, set }: { draft: EventDraft; set: Set }) {
  const custom = draft.certificateMode === 'CUSTOM';
  // External listings have no event team on Kintriva, so certificates there are for attendees only.
  const external = draft.attendanceSource === 'EXTERNAL';
  const audience = external ? 'ATTENDEES' : draft.certificateAudience;
  return (
    <div className="flex flex-col gap-4">
      {external ? null : <div className="flex flex-col gap-2">
        <b className="text-[15.5px]">Who gets a certificate</b>
        <div role="radiogroup" aria-label="Who gets a certificate" className="grid gap-2 sm:grid-cols-3">
          {([
            ['ALL', 'Everyone', 'Attendees you verify, and helpers you mark as here.'],
            ['ATTENDEES', 'Attendees only', 'Helpers still get their team stamp.'],
            ['TEAM', 'Event team only', 'Only helpers marked as here. Attendees get their stamp.'],
          ] as const).map(([v, t, sub]) => (
            <button key={v} type="button" role="radio" aria-checked={audience === v} onClick={() => set('certificateAudience', v)} className={`flex flex-col items-start gap-1.5 rounded-2xl border-2 p-4 text-left ${audience === v ? 'border-green-text bg-tint' : 'border-line bg-surface hover:bg-mist'}`}>
              <b className="text-[15px]">{t}</b><small className="text-[13px] text-muted">{sub}</small>
            </button>
          ))}
        </div>
      </div>}
      <div role="radiogroup" aria-label="Certificate design" className="grid gap-2 sm:grid-cols-2">
        {([['STANDARD', 'Kintriva design', 'Cream certificate with a seal, the signer and a QR code that opens its check page.'], ['CUSTOM', 'Upload your own', 'Your artwork. You place the name, the QR code and the signature on it.']] as const).map(([v, t, s]) => (
          <button key={v} type="button" role="radio" aria-checked={draft.certificateMode === v} onClick={() => set('certificateMode', v)} className={`flex flex-col items-start gap-1.5 rounded-2xl border-2 p-4 text-left ${draft.certificateMode === v ? 'border-green-text bg-tint' : 'border-line'}`}>
            <b className="text-[15.5px]">{t}</b><small className="text-[13px] text-muted">{s}</small>
          </button>
        ))}
      </div>
      <Signer draft={draft} set={set} />
      {custom && audience !== 'TEAM' ? <Artwork draft={draft} set={set} which="attendee" /> : null}
      {custom && audience !== 'ATTENDEES' ? <Artwork draft={draft} set={set} which="team" required={audience === 'TEAM'} /> : null}
    </div>
  );
}

function Signer({ draft, set }: { draft: EventDraft; set: Set }) {
  const signer = draft.certificateSigner;
  const put = (patch: Partial<EventDraft['certificateSigner']>) => set('certificateSigner', { ...signer, ...patch });
  const up = useUpload('signature', (image) => put({ image }));
  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-surface p-5">
      <div><b className="text-[15.5px]">Signed by</b><p className="mt-1 text-[13.5px] text-muted">One person signs every certificate for this event.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Name</span><input id="cert-signer-name" className={field} value={signer.name} maxLength={80} onChange={(e) => put({ name: e.target.value })} placeholder="e.g. Amina Bello" /></label>
        <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Title</span><input id="cert-signer-title" className={field} value={signer.title} maxLength={80} onChange={(e) => put({ title: e.target.value })} placeholder="e.g. Lead organizer" /></label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {signer.image ? (
          <span className="flex items-center gap-2 rounded-2xl border-2 border-line bg-white p-2">
            <img src={mediaUrl(signer.image)} alt="Signature" className="h-12 w-auto max-w-[180px] object-contain" />
            <button type="button" onClick={() => put({ image: '' })} aria-label="Remove the signature picture" className="grid size-9 place-items-center rounded-full hover:bg-mist"><X size={16} className="text-[#190A38]" /></button>
          </span>
        ) : null}
        <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-2xl border-2 border-line px-4 font-semibold hover:bg-mist">
          <PenLine size={17} className="text-green-text" />{up.busy ? 'Uploading…' : signer.image ? 'Change signature' : 'Add a signature picture'} <Opt />
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={up.busy} onChange={(e) => void up.pick(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <p className="text-[13px] text-muted">A PNG with a clear background looks best. With no picture, the name prints on the signature line.</p>
    </div>
  );
}

function Artwork({ draft, set, which, required = true }: { draft: EventDraft; set: Set; which: 'attendee' | 'team'; required?: boolean }) {
  const key = which === 'team' ? 'certificateTeamTemplate' : 'certificateTemplate';
  const art = draft[key];
  const up = useUpload(key, (path) => set(key, path));
  /** With both artworks on screen, the second one shares the first one's spots. */
  const shared = which === 'team' && draft.certificateAudience === 'ALL';
  const [target, setTarget] = useState<Target>('name');
  const frame = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [art]);

  const name = draft.certificateNamePlacement;
  const qr = draft.certificateQrBox;
  const sig = draft.certificateSignatureBox;
  const hasSigPicture = Boolean(draft.certificateSigner.image);
  const shorter = Math.min(size.w, size.h) || 1;

  /** Moves the chosen item so its centre sits at (px, py), both in percent. */
  function place(px: number, py: number) {
    if (target === 'name') set('certificateNamePlacement', { ...name, x: round1(clamp(px, 0, 100)), y: round1(clamp(py, 0, 100)) });
    if (target === 'qr') {
      const box: CertificateBox = qr ?? { x: 0, y: 0, size: 16 };
      const sideW = size.w ? ((box.size / 100) * shorter / size.w) * 100 : 0;
      const sideH = size.h ? ((box.size / 100) * shorter / size.h) * 100 : 0;
      set('certificateQrBox', { ...box, x: round1(clamp(px - sideW / 2, 0, 100 - sideW)), y: round1(clamp(py - sideH / 2, 0, 100 - sideH)) });
    }
    if (target === 'signature') set('certificateSignatureBox', { size: sig?.size ?? 22, x: round1(clamp(px, 0, 100)), y: round1(clamp(py, 0, 100)) });
  }
  function centre(): [number, number] {
    if (target === 'name') return [name.x, name.y];
    if (target === 'qr' && qr) {
      return [qr.x + (size.w ? ((qr.size / 100) * shorter / size.w) * 50 : 0), qr.y + (size.h ? ((qr.size / 100) * shorter / size.h) * 50 : 0)];
    }
    if (target === 'signature' && sig) return [sig.x, sig.y];
    return [50, 50];
  }
  const nudge = (dx: number, dy: number) => { const [x, y] = centre(); place(x + dx, y + dy); };
  function tap(e: React.MouseEvent<HTMLButtonElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height) return;
    place(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100);
  }

  const targets: { v: Target; label: string; icon: React.ReactNode; off?: boolean }[] = [
    { v: 'name', label: 'Name', icon: <Type size={15} /> },
    { v: 'qr', label: 'QR code', icon: <QrCode size={15} /> },
    { v: 'signature', label: 'Signature', icon: <PenLine size={15} />, off: !hasSigPicture },
  ];

  return (
    <div className="flex flex-col gap-4 rounded-2xl border-2 border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <b className="text-[15.5px]">{which === 'team' ? <>Artwork for the event team {required ? null : <Opt />}</> : draft.certificateAudience === 'ALL' ? 'Artwork for attendees' : 'Your artwork'}</b>
          <p className="mt-1 text-[13.5px] text-muted">
            {which === 'team' && !required ? 'Helpers get the Kintriva design without it, since attendee artwork would say the wrong thing. ' : ''}
            {shared ? 'Name, QR code and signature go in the same spots as on the attendee artwork. ' : ''}
            Landscape A4 works best: JPG, PNG or WebP, up to 5 MB. Leave the name area blank.
          </p>
        </div>
        <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-2xl border-2 border-line px-4 font-semibold hover:bg-mist">
          <ImagePlus size={17} className="text-green-text" />{up.busy ? 'Uploading…' : art ? 'Change artwork' : 'Upload artwork'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={up.busy} onChange={(e) => void up.pick(e.target.files?.[0] ?? null)} />
        </label>
      </div>

      {art && which === 'team' && !required ? (
        <button type="button" onClick={() => set(key, '')} className="self-start text-[14px] font-semibold underline">Remove the team artwork</button>
      ) : null}
      {art ? (
        <>
          <div role="radiogroup" aria-label="What to place" className="flex flex-wrap gap-2">
            {targets.map((t) => (
              <button key={t.v} type="button" role="radio" aria-checked={target === t.v} disabled={t.off} onClick={() => setTarget(t.v)}
                className={`inline-flex h-10 items-center gap-1.5 border-2 px-3.5 text-[14px] font-semibold disabled:opacity-45 ${target === t.v ? 'border-night bg-night text-[#F8F7F0]' : 'border-line bg-surface hover:bg-mist'}`}>{t.icon}{t.label}</button>
            ))}
          </div>
          <p className="text-[13.5px] text-muted">Tap the artwork where the {target === 'qr' ? 'QR code' : target === 'signature' ? 'signature' : 'name'} should go, or move it with the arrows.{target === 'signature' && !hasSigPicture ? ' Add a signature picture above first.' : ''}</p>

          <button ref={frame} type="button" onClick={tap} aria-label={`Artwork preview. Tap to place the ${target === 'qr' ? 'QR code' : target}`} className="relative block w-full cursor-crosshair overflow-hidden border-2 border-[#190A38] bg-white">
            <img src={mediaUrl(art)} alt="" className="block h-auto w-full select-none" draggable={false} />
            <span aria-hidden="true" className={`pointer-events-none absolute whitespace-nowrap font-semibold leading-none ${target === 'name' ? 'outline-2 outline-offset-4 outline-dashed outline-[#7B5BD6]' : ''}`}
              style={{ left: `${name.x}%`, top: `${name.y}%`, transform: `translate(${name.align === 'left' ? '0' : name.align === 'right' ? '-100%' : '-50%'}, -50%)`, fontSize: `${(name.fontSize / 100) * size.h}px`, color: name.color, fontFamily: 'Georgia, "Times New Roman", serif' }}>
              Amina Yusuf
            </span>
            {qr ? (
              <span aria-hidden="true" className={`pointer-events-none absolute grid place-items-center bg-white ${target === 'qr' ? 'outline-2 outline-offset-2 outline-dashed outline-[#7B5BD6]' : ''}`}
                style={{ left: `${qr.x}%`, top: `${qr.y}%`, width: `${(qr.size / 100) * shorter}px`, height: `${(qr.size / 100) * shorter}px` }}>
                <QrCode className="size-[80%] text-[#190A38]" strokeWidth={1.5} />
              </span>
            ) : null}
            {sig && hasSigPicture ? (
              <img aria-hidden="true" alt="" src={mediaUrl(draft.certificateSigner.image)} className={`pointer-events-none absolute h-auto ${target === 'signature' ? 'outline-2 outline-offset-2 outline-dashed outline-[#7B5BD6]' : ''}`}
                style={{ left: `${sig.x}%`, top: `${sig.y}%`, width: `${sig.size}%`, transform: 'translate(-50%, -50%)' }} />
            ) : null}
          </button>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <span className="flex gap-1" aria-label="Move">
              {([[0, -1, ArrowUp, 'up'], [0, 1, ArrowDown, 'down'], [-1, 0, ArrowLeft, 'left'], [1, 0, ArrowRight, 'right']] as const).map(([dx, dy, Icon, dir]) => (
                <button key={dir} type="button" onClick={() => nudge(dx, dy)} aria-label={`Move ${dir}`} className="grid size-11 place-items-center border-2 border-line hover:bg-mist"><Icon size={17} /></button>
              ))}
            </span>
            {target === 'name' ? (
              <>
                <label className="flex items-center gap-2 text-[14px] font-semibold">Size
                  <input id="cert-name-size" type="range" min={2} max={14} step={0.5} value={name.fontSize} onChange={(e) => set('certificateNamePlacement', { ...name, fontSize: Number(e.target.value) })} className="w-32 accent-[#7B5BD6]" />
                </label>
                <label className="flex items-center gap-2 text-[14px] font-semibold">Colour
                  <input id="cert-name-colour" type="color" value={name.color} onChange={(e) => set('certificateNamePlacement', { ...name, color: e.target.value })} className="h-11 w-14 cursor-pointer border-2 border-line bg-surface" />
                </label>
              </>
            ) : null}
            {target === 'qr' ? (
              qr ? (
                <>
                  <label className="flex items-center gap-2 text-[14px] font-semibold">Size
                    <input id="cert-qr-size" type="range" min={8} max={30} step={1} value={qr.size} onChange={(e) => set('certificateQrBox', { ...qr, size: Number(e.target.value) })} className="w-32 accent-[#7B5BD6]" />
                  </label>
                  <button type="button" onClick={() => set('certificateQrBox', null)} className="text-[14px] font-semibold underline">No QR code</button>
                </>
              ) : <span className="text-[14px] text-muted">No QR code yet. Tap the artwork to add one.</span>
            ) : null}
            {target === 'signature' && hasSigPicture ? (
              sig ? (
                <>
                  <label className="flex items-center gap-2 text-[14px] font-semibold">Width
                    <input id="cert-sig-size" type="range" min={8} max={40} step={1} value={sig.size} onChange={(e) => set('certificateSignatureBox', { ...sig, size: Number(e.target.value) })} className="w-32 accent-[#7B5BD6]" />
                  </label>
                  <button type="button" onClick={() => set('certificateSignatureBox', null)} className="text-[14px] font-semibold underline">Leave it off the artwork</button>
                </>
              ) : <span className="text-[14px] text-muted">Not on the artwork. Tap where it goes, or leave it off if your artwork already has one.</span>
            ) : null}
          </div>
          <p className="text-[13px] text-muted">The name in the preview is a sample. Long names shrink to fit.</p>
        </>
      ) : null}
    </div>
  );
}
