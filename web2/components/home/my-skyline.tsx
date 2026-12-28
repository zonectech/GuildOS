'use client';
import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { BUILDINGS, hue, SKY, tower, type Building } from './pixels';

/** What the picture is drawn from: floors per building (one per event attended), communities, certificates. */
export type SkylineRecord = { floors: { [K in Building]: number }; communities: number; certificates: number };
export const EMPTY_RECORD: SkylineRecord = { floors: { farm: 0, code: 0, mic: 0, ball: 0, book: 0 }, communities: 0, certificates: 0 };
/** A full four years, to show where it goes. */
const EXAMPLE: SkylineRecord = { floors: { farm: 6, code: 6, mic: 4, ball: 7, book: 8 }, communities: 3, certificates: 3 };

const U = 12; // one tile, in picture pixels (1080 / 90)
const FLOOR = 70;
const TREE = ['.T.', 'TTT', 'TTT', '.K.', '.K.'];
const STAR = ['..s..', '..s..', 'sssss', '.sss.', '.s.s.'];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`;

/**
 * Your own campus skyline: a square picture that starts as empty plots and grows only from what you do.
 * Attending builds floors, a community plants a tree, a certificate adds a star. It can be saved as an image.
 */
export function MySkyline({ record, name, signedIn }: { record: SkylineRecord; name: string; signedIn: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<'mine' | 'example'>(signedIn ? 'mine' : 'example');
  const cur = useRef<{ [key: string]: number }>({});
  const shown = view === 'example' ? EXAMPLE : record;
  const label = view === 'example' ? 'Final-year example' : name || 'Your name';
  const total = BUILDINGS.reduce((a, i) => a + shown.floors[i], 0);
  const line = `${plural(total, 'event', 'events')}, ${plural(shown.communities, 'community', 'communities')}, ${plural(shown.certificates, 'certificate', 'certificates')}`;

  useEffect(() => {
    const cv = ref.current; const q = cv?.getContext('2d');
    if (!cv || !q) return;
    const css = getComputedStyle(document.body);
    const display = `${css.getPropertyValue('--font-archivo').trim() || 'Arial'}, Arial, sans-serif`;
    const body = `${css.getPropertyValue('--font-inter').trim() || 'Arial'}, Arial, sans-serif`;
    const aim: { [key: string]: number } = { com: shown.communities * 5, star: shown.certificates * 5 };
    BUILDINGS.forEach((i) => { aim[i] = shown.floors[i] ? tower(i, shown.floors[i]).length : 0; });
    const X = (c: string, x: number, y: number) => { q.fillStyle = c; q.fillRect(x * U + 1, y * U + 1, U - 2, U - 2); };
    const paint = () => {
      const c = cur.current;
      q.fillStyle = SKY; q.fillRect(0, 0, 1080, 1080);
      let x = 3;
      BUILDINGS.forEach((i, n) => {
        const w = tower(i, 1)[0].length, rows = tower(i, Math.max(1, shown.floors[i])), h = Math.min(c[i] || 0, rows.length);
        if (h < 1) for (let a = 0; a < w; a++) X(a % 3 === 2 ? SKY : '#2D1566', x + a, FLOOR - 1);
        for (let j = 0; j < Math.round(h); j++) [...rows[rows.length - 1 - j]].forEach((ch, a) => { const z = hue(i, ch) || (ch === 'B' ? '#5A3BA0' : ''); if (z) X(z, x + a, FLOOR - 1 - j); });
        x += w;
        if (n < 4 && n < Math.round((c.com || 0) / 5)) TREE.forEach((r, j) => [...r].forEach((ch, a) => { if (ch !== '.') X(ch === 'T' ? '#D9CFF2' : '#7FA399', x + a + 0.5, FLOOR - 5 + j); }));
        x += 4;
      });
      for (let a = 0; a < 90; a++) { X('#7FA399', a, FLOOR); X('#2A1260', a, FLOOR + 1); }
      [[62, 24], [72, 19], [81, 25]].forEach(([a, b], n) => { if (n < Math.round((c.star || 0) / 5)) STAR.forEach((r, j) => [...r].forEach((ch, m) => { if (ch !== '.') X('#F5A060', a + m, b + j); })); });
      q.textBaseline = 'alphabetic'; q.textAlign = 'left'; q.fillStyle = '#F8F7F0';
      let z = 92; do { q.font = font(800, z, display); z -= 4; } while (q.measureText(label).width > 1000 && z > 30);
      q.fillText(label, 38, 122);
      q.font = font(500, 40, body); q.fillStyle = '#D9CFF2'; q.fillText(line, 40, 178);
      q.font = font(800, 52, display); q.fillStyle = '#F8F7F0'; q.fillText('Kintriva', 38, 1012);
      q.font = font(500, 36, body); q.fillStyle = '#D9CFF2'; q.textAlign = 'right'; q.fillText('My campus, event by event', 1040, 1008);
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { cur.current = { ...aim }; paint(); return; }
    // Grows a few tiles at a time toward the record.
    let raf = 0, lt = performance.now();
    const step = (now: number) => {
      const dt = Math.max(0, Math.min((now - lt) / 1000, 0.05)); lt = now;
      let go = false;
      for (const i in aim) { const a = cur.current[i] || 0, d = aim[i] - a, m = (8 + Math.abs(d) * 3) * dt; if (Math.abs(d) <= m) cur.current[i] = aim[i]; else { cur.current[i] = a + Math.sign(d) * m; go = true; } }
      paint();
      if (go) raf = requestAnimationFrame(step);
    };
    const start = () => { raf = requestAnimationFrame(step); };
    // Fonts first, so the name is drawn in the right face.
    if (document.fonts?.ready) void document.fonts.ready.then(start); else start();
    return () => cancelAnimationFrame(raf);
  }, [shown, label, line]);

  const save = () => ref.current?.toBlob((b) => {
    if (!b) return;
    const url = URL.createObjectURL(b), a = document.createElement('a');
    a.href = url; a.download = 'my-campus-skyline.png'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');

  return (
    <div className="grid items-center gap-x-12 gap-y-8 min-[820px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div>
        <p className="eyebrow">Your record, drawn</p>
        <h2 className="band-heading mt-3">Your own <em className="">campus skyline.</em></h2>
        <p className="mt-4 mb-6 max-w-[52ch] text-[1.08rem] leading-[1.6]">It starts as empty plots and grows only from what you do. The more you take part, the more it looks like your own story.</p>
        <dl className="mb-7 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {[['Attend an event', 'a floor goes up'], ['Join a community', 'a tree grows'], ['Earn a certificate', 'a star appears']].map(([a, b]) => (
            <div key={a} className="contents"><dt className="font-mono text-[13.5px] font-semibold">{a}</dt><dd className="m-0">{b}</dd></div>
          ))}
        </dl>
        <div role="group" aria-label="Skyline to show" className="mb-6 flex flex-wrap">
          {([['mine', signedIn ? 'Mine now' : 'Yours (empty)'], ['example', 'Final-year example']] as const).map(([v, l], n) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={`h-11 border-2 border-night px-4 font-mono text-[12px] font-semibold transition-colors ${n ? '-ml-0.5' : ''} ${view === v ? 'bg-night text-cream' : 'bg-transparent text-night hover:bg-[rgb(16_32_29/.08)]'}`}>{l}</button>
          ))}
        </div>
        {signedIn ? (
          <button type="button" onClick={save} className="press inline-flex h-11 items-center gap-2 border-2 border-night bg-cream px-5 font-mono text-[14px] font-semibold text-night shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38]">
            <Download size={16} />Save as image
          </button>
        ) : null}
      </div>
      <canvas ref={ref} width={1080} height={1080} role="img" aria-label={`Campus skyline for ${label}: ${line}`}
        className="block w-[calc(100%-6px)] max-w-[560px] justify-self-center border-2 border-night shadow-[6px_6px_0_#190A38] min-[820px]:justify-self-end" />
    </div>
  );
}
