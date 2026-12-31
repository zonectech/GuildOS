'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BOOKS, BUILDING_NAMES, BUILDINGS, COIN, GROUND, hue, ICON_COLOURS, OFF, PLANS, RUNNER_BODY, RUNNER_COLOURS, RUNNER_LEGS, SKY, TREE, TREE_COLOURS, type Building,
} from './pixels';
import { runnerDifficulty } from './runner-difficulty';

/** One building of the skyline: the event it stands for, and whether it is lit (you're going, or it's live). */
export type Spot = { title: string; when: string; lit: boolean; slug: string };

const V = 40; // rows of tiles in the scene
const GY = 34; // ground row

/**
 * The home hero: a campus skyline drawn in even squares. Buildings stand for the next events and light up
 * for the ones you're going to. "Press start" turns it into a small runner game (just for fun: it never
 * touches your record).
 */
export function Skyline({ spots, title, lead, actions }: { spots: Spot[]; title: React.ReactNode; lead: React.ReactNode; actions?: React.ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const startBtn = useRef<HTMLButtonElement>(null);
  const spotsRef = useRef(spots);
  const control = useRef<{ start: () => void; refresh: () => void } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [level, setLevel] = useState(1);
  const [paused, setPaused] = useState(false);
  const [levelUp, setLevelUp] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [result, setResult] = useState<{ n: number; best: boolean } | null>(null);
  const [tip, setTip] = useState(true);

  useEffect(() => { spotsRef.current = spots; control.current?.refresh(); }, [spots]);

  useEffect(() => {
    const st = stage.current, cv = canvas.current, chip = chipRef.current, txt = copy.current;
    if (!st || !cv || !chip) return;
    const g = cv.getContext('2d');
    if (!g) return;
    let bestSoFar = 0;
    const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    type B = { i: Building; x: number; w: number; h: number; a: number; lit: HTMLCanvasElement };
    let W = 0, k = 1, dpr = 1, gap = 1, base: HTMLCanvasElement | null = null, blds: B[] = [];
    let spot = 0, spotT = 0, mode: 'demo' | 'play' = 'demo', pan = 0, x0 = -12, y = 0, vy = 0, want = 0, dead = 0, sc = 0, t = 0, dist = 0, tipShown = true;
    let obs: { x: number; h: number }[] = [], pick: { x: number; y: number; p: number }[] = [], bits: { x: number; y: number; l: number; u: number; v: number; c: string }[] = [];
    let next = 0, lt = 0, seen = true, isPaused = false, raf = 0, shownLevel = 1, levelTimer = 0, focusTimer = 0, men: HTMLCanvasElement[] = [], bk: HTMLCanvasElement[] = [], coin: HTMLCanvasElement | null = null;
    const isLit = (n: number) => Boolean(spotsRef.current[n]?.lit);

    // Every drawing canvas made for the current size. Phones cap canvas memory, and canvases left for the
    // garbage collector after each resize used to pile up until new ones came out blank (the skyline faded away).
    let made: HTMLCanvasElement[] = [];
    const release = () => { made.forEach((c) => { c.width = 0; c.height = 0; }); made = []; };
    const sheet = (w: number, h: number, f: (p: (col: string, x: number, y: number) => void, q: CanvasRenderingContext2D) => void) => {
      const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; made.push(c);
      const q = c.getContext('2d') as CanvasRenderingContext2D;
      f((col, x, yy) => { q.fillStyle = col; q.fillRect(x * k, yy * k, k - gap, k - gap); }, q);
      return c;
    };
    // Sprites carry a solid backing, so the tiles behind never show through their gaps.
    const sprite = (rows: readonly string[], pal: Record<string, string>) => sheet(rows[0].length + 1, rows.length + 1, (p, q) => {
      q.fillStyle = SKY;
      rows.forEach((r, j) => [...r].forEach((c, i) => { if (pal[c]) q.fillRect(i * k, j * k, k + gap, k + gap); }));
      q.translate(gap, gap);
      rows.forEach((r, j) => [...r].forEach((c, i) => { if (pal[c]) p(pal[c], i, j); }));
    });
    const put = (c: HTMLCanvasElement | null, x: number, yy: number) => { if (c) g.drawImage(c, Math.round(x * k), Math.round(yy * k)); };

    function point(n: number, now?: boolean) {
      spot = n;
      const b = blds[n]; if (!b || !st || !chip) return;
      const s = spotsRef.current[n];
      chip.replaceChildren(s?.title || BUILDING_NAMES[b.i]);
      if (s?.when) { const w = document.createElement('span'); w.textContent = ` ${s.when}`; chip.append(w); }
      const z = k / dpr, w = chip.offsetWidth;
      const X = Math.max(12, Math.min(st.clientWidth - w - 12, (b.x + b.w / 2) * z - w / 2)), Y = (GY - b.h) * z - chip.offsetHeight - 8;
      if (now) chip.style.transition = 'none';
      chip.style.transform = `translate(${X}px,${Y}px)`;
      if (now) { void chip.offsetWidth; chip.style.transition = ''; }
    }

    function size(force?: boolean) {
      if (!st || !cv) return;
      const w = st.clientWidth;
      dpr = Math.min(devicePixelRatio || 1, 3);
      const byWidth = w < 560 ? Math.max(4, w / 78) : w < 1000 ? w / 104 : Math.min(w / 128, 13);
      // The whole hero (text and game) fits one screen: tiles shrink to the height left under the text.
      // Playing: the game fills the stage. Otherwise size the skyline by the room left below the canvas's
      // own top — which already counts the nav, the text and the gap above it — so the ground is never cut
      // off below the fold on shorter laptops (leave a small bottom margin).
      const room = mode === 'play'
        ? st.clientHeight - (txt?.offsetHeight ?? 0)
        : innerHeight - cv.getBoundingClientRect().top - 12;
      const css = room > 0 ? Math.max(3, Math.min(byWidth, room / V)) : byWidth;
      const nk = Math.max(3, Math.round(css * dpr)), nw = Math.round(w * dpr);
      // Same tile size and width: keep the drawings we have, just put the label back in place.
      if (!force && base && nk === k && nw === cv.width) { point(spot, true); draw(); return; }
      release();
      k = nk; gap = Math.max(1, Math.round(k * 0.14));
      cv.width = nw; cv.height = V * k; cv.style.height = `${(V * k) / dpr}px`; W = Math.ceil(cv.width / k);
      const tot = BUILDINGS.reduce((a, i) => a + PLANS[i][0].length, 0), sp = (W - tot) / 5;
      blds = []; let x = sp / 2;
      BUILDINGS.forEach((i, n) => {
        const p = PLANS[i], X = Math.round(x);
        blds.push({ i, x: X, w: p[0].length, h: p.length, a: isLit(n) ? 1 : 0, lit: sheet(p[0].length, p.length, (q) => p.forEach((r, j) => [...r].forEach((c, m) => { const z = hue(i, c); if (z) q(z, m, j); }))) });
        x += p[0].length + sp;
      });
      base = sheet(W, V, (q) => {
        blds.forEach((b) => {
          PLANS[b.i].forEach((r, j) => [...r].forEach((c, m) => { if (OFF[c]) q(OFF[c], b.x + m, GY - b.h + j); }));
          if (sp >= 9) { const X = Math.round(b.x + b.w + (sp - 5) / 2); if (X + 5 <= W) TREE.forEach((r, j) => [...r].forEach((c, m) => { if (c !== '.') q(TREE_COLOURS[c], X + m, GY - 6 + j); })); }
        });
        for (let n = 0; n < W; n++) { q(GROUND[0], n, GY); q(GROUND[1], n, GY + 1); }
      });
      men = RUNNER_LEGS.map((l) => sprite([...RUNNER_BODY, ...l], RUNNER_COLOURS));
      bk = BOOKS.map((r) => sprite(r, ICON_COLOURS));
      coin = sprite(COIN, ICON_COLOURS);
      point(spot, true); draw();
    }

    function draw() {
      g!.clearRect(0, 0, cv!.width, cv!.height);
      const P = W * k, o = Math.round((((pan % W) + W) % W) * k);
      for (const X of o ? [-o, P - o] : [0]) {
        if (base) g!.drawImage(base, X, 0);
        blds.forEach((b) => { if (b.a > 0.01) { g!.globalAlpha = b.a; g!.drawImage(b.lit, X + b.x * k, (GY - b.h) * k); g!.globalAlpha = 1; } });
      }
      if (mode === 'play' || dead > 0 || t) for (let x = -(dist % 8); x < W; x += 8) { g!.fillStyle = '#A58BE0'; for (let n = 0; n < 3; n++) g!.fillRect(Math.round(x * k) + n * k, (GY + 3) * k, k - gap, k - gap); }
      obs.forEach((q) => put(bk[q.h > 3 ? 1 : 0], q.x, GY - q.h));
      pick.forEach((q) => put(coin, q.x, q.y + Math.sin(t * 4 + q.p) * 0.5));
      bits.forEach((q) => { g!.globalAlpha = Math.min(1, q.l * 3.5); g!.fillStyle = q.c; g!.fillRect(Math.round(q.x * k), Math.round(q.y * k), k - gap, k - gap); });
      g!.globalAlpha = 1;
      put(men[y < 0 ? 0 : Math.floor(mode === 'play' ? dist / 3 : x0 / 2.2 + 99) % 4], x0, GY - 11 + y);
    }

    const px = () => Math.round(W * 0.13);
    const jump = () => { want = 0.13; };
    const ease = (a: number, b: number, r: number, dt: number) => a + (b - a) * (1 - Math.exp(-r * dt));
    const run = () => { if (!raf && seen && !document.hidden && !isPaused && (motion || mode === 'play')) raf = requestAnimationFrame(tick); };

    function pause() {
      if (mode !== 'play' || isPaused) return;
      isPaused = true; want = 0; setPaused(true); setAnnouncement('Campus run paused. Tap the scene or press Space to resume.');
      cancelAnimationFrame(raf); raf = 0;
    }

    function resume() {
      if (mode !== 'play' || !isPaused || !seen || document.hidden) return;
      isPaused = false; setPaused(false); setAnnouncement('Campus run resumed.'); lt = performance.now(); run();
    }

    function over() {
      const isBest = sc > bestSoFar;
      if (isBest) { bestSoFar = sc; setBest(sc); }
      mode = 'demo'; y = vy = 0; obs = []; pick = []; spotT = 0;
      isPaused = false; setPaused(false); setLevelUp(false); clearTimeout(levelTimer);
      setResult({ n: sc, best: isBest }); setPlaying(false); setAnnouncement(`Run ended with ${sc} game tickets.`);
      point(spot, true);
      if (!motion) { pan = 0; x0 = px(); draw(); }
      focusTimer = window.setTimeout(() => { if (mode === 'demo') startBtn.current?.focus({ preventScroll: true }); }, 320);
    }

    function tick(now: number) {
      raf = 0;
      if (isPaused || !seen || document.hidden) return;
      const dt = Math.max(0, Math.min((now - lt) / 1000, 0.05)); lt = now;
      if (dead > 0) { dead -= dt; if (dead <= 0) over(); run(); return; }
      t += dt;
      blds.forEach((b, n) => { const on = isLit(n), hot = n === spot && mode === 'demo'; b.a = ease(b.a, on ? (hot ? 1 : 0.85) : hot ? 0.45 : 0, 5, dt); });
      if (mode === 'play') {
        // Every stage speeds up the campus run and introduces taller, closer stacks, with a fair cap.
        const difficulty = runnerDifficulty(t, W);
        const v = difficulty.speed;
        if (difficulty.stage !== shownLevel) {
          shownLevel = difficulty.stage; setLevel(shownLevel); setLevelUp(true); setAnnouncement(`Level ${shownLevel}. The run is getting faster.`);
          clearTimeout(levelTimer); levelTimer = window.setTimeout(() => setLevelUp(false), 2500);
        }
        dist += v * dt; pan += v * 0.22 * dt; x0 = ease(x0, px(), 8, dt);
        want -= dt; if (want > 0 && y === 0) { vy = -58; want = 0; }
        if (vy || y < 0) { y += vy * dt + 80 * dt * dt; vy += 160 * dt; if (y >= 0) { y = 0; vy = 0; } }
        next -= dt;
        if (next < 0) {
          const h = Math.random() < difficulty.tallChance ? 5 : 3; obs.push({ x: W + 2, h });
          const p = Math.random() * 6;
          if (Math.random() < 0.8) pick.push({ x: W + 2, y: GY - 17, p });
          pick.push({ x: W + 2 + v * 0.6, y: GY - 7, p: p + 1 });
          next = difficulty.minGapSeconds + Math.random() * difficulty.gapVariationSeconds;
        }
        obs.forEach((q) => { q.x -= v * dt; }); pick.forEach((q) => { q.x -= v * dt; }); obs = obs.filter((q) => q.x > -8);
        pick = pick.filter((q) => {
          if (q.x < x0 + 7 && q.x + 5 > x0 && q.y < GY + y && q.y + 5 > GY - 10 + y) {
            for (let i = 0; i < 6; i++) bits.push({ x: q.x + 2, y: q.y + 2, l: 0.4, u: Math.cos(i) * 18, v: Math.sin(i) * 18, c: '#F5A060' });
            sc++; setScore(sc); return false;
          }
          return q.x > -8;
        });
        if (t > 3.5 && tipShown) { tipShown = false; setTip(false); }
        if (obs.some((q) => q.x + 1 < x0 + 6 && q.x + 4 > x0 + 2 && y > -(q.h - 0.8))) dead = 0.55;
      } else {
        const goal = Math.round(pan / W) * W; pan = Math.abs(goal - pan) < 0.02 ? goal : ease(pan, goal, 3, dt);
        x0 += 9 * dt; if (x0 > W + 4) x0 = -10;
        spotT += dt; if (spotT > 3) { spotT = 0; point((spot + 1) % 5); }
      }
      bits.forEach((q) => { q.l -= dt; q.x += q.u * dt; q.y += q.v * dt; }); bits = bits.filter((q) => q.l > 0);
      draw(); run();
    }

    control.current = {
      start() {
        clearTimeout(focusTimer); clearTimeout(levelTimer); isPaused = false; setPaused(false); setLevelUp(false);
        mode = 'play'; sc = 0; setScore(0); shownLevel = 1; setLevel(1); setResult(null); setPlaying(true); setTip(true); tipShown = true;
        setAnnouncement('Campus run started. Tap the scene or press Space or Up Arrow to jump. Press Escape to end.');
        obs = []; pick = []; bits = []; y = vy = want = dead = 0; t = 0.001; next = 0.7;
        if (x0 > W * 0.5) x0 = -10;
        lt = performance.now();
        const r = cv.getBoundingClientRect(); if (r.bottom > innerHeight) scrollBy({ top: r.bottom - innerHeight + 8 });
        run();
      },
      refresh() { if (!motion) blds.forEach((b, n) => { b.a = isLit(n) ? 1 : 0; }); point(spot, true); draw(); run(); },
    };

    const onPointer = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('button,a,input,textarea')) return;
      if (mode === 'play') { if (isPaused) resume(); else if (dead <= 0) jump(); return; }
      const r = cv.getBoundingClientRect(), X = ((e.clientX - r.left) * dpr) / k;
      if (e.clientY > r.top) { const n = blds.findIndex((b) => X >= b.x - 1 && X <= b.x + b.w + 1); if (n >= 0) { spotT = -2; point(n); if (!motion) draw(); } }
    };
    const onKey = (e: KeyboardEvent) => {
      if (mode === 'play' && e.code === 'Escape') { e.preventDefault(); over(); return; }
      if (mode === 'play' && isPaused && (e.code === 'Space' || e.code === 'ArrowUp') && !(e.target as HTMLElement | null)?.closest?.('button,a,input,textarea')) { e.preventDefault(); if (!e.repeat) resume(); return; }
      if (isPaused) return;
      if (mode === 'play' && (e.code === 'Space' || e.code === 'ArrowUp') && document.activeElement === document.body) { e.preventDefault(); if (!e.repeat) jump(); return; }
      if (mode === 'play' && (e.code === 'Space' || e.code === 'ArrowUp') && !(e.target as HTMLElement | null)?.closest?.('button,a,input,textarea')) { e.preventDefault(); if (!e.repeat) jump(); }
    };
    st.addEventListener('pointerdown', onPointer);
    addEventListener('keydown', onKey);
    const io = new IntersectionObserver((a) => { seen = a[a.length - 1].isIntersecting; if (!seen) pause(); else { lt = performance.now(); run(); } });
    io.observe(st);
    // Back from another app or tab: redraw from fresh canvases, since a phone may have cleared the old ones.
    const visibility = () => { if (document.hidden) pause(); else { size(true); lt = performance.now(); run(); } };
    document.addEventListener('visibilitychange', visibility);
    let lw = 0, lh = 0;
    const ro = new ResizeObserver(() => { if (st.clientWidth !== lw || st.clientHeight !== lh) { lw = st.clientWidth; lh = st.clientHeight; size(); } });
    // A phone can drop the page's drawings while it's in the background: draw them again when it gives them back.
    const restored = () => size(true);
    cv.addEventListener('contextrestored', restored);
    lw = st.clientWidth; lh = st.clientHeight; size(); x0 = Math.round(W * 0.2);
    if (!motion) { x0 = px(); draw(); }
    ro.observe(st);
    lt = performance.now(); run();
    return () => { cv.removeEventListener('contextrestored', restored); release(); cancelAnimationFrame(raf); clearTimeout(levelTimer); clearTimeout(focusTimer); io.disconnect(); ro.disconnect(); st.removeEventListener('pointerdown', onPointer); removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', visibility); control.current = null; };
  }, []);

  const tickets = (n: number) => `${n} ${n === 1 ? 'ticket' : 'tickets'}`;
  // Phones: until the game starts, the hero is only as tall as its text and skyline, so no empty band sits
  // between the buttons and the buildings. Starting the game gives it the full screen.
  return (
    <div ref={stage} className={`relative flex touch-manipulation flex-col justify-between overflow-hidden text-cream select-none ${playing ? 'h-[calc(100svh-var(--nav-h)-74px-env(safe-area-inset-bottom))] min-h-[460px] lg:h-[calc(100svh-var(--nav-h)-4px)] lg:min-h-[560px]' : 'gap-10 lg:gap-12'}`}>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
      <div ref={copy} className="relative shrink-0 px-[max(5vw,16px)] pt-[clamp(24px,4vw,52px)] pb-2">
        <div className={`mx-auto grid max-w-[1280px] items-end gap-x-10 gap-y-5 transition-[opacity,transform,visibility] duration-300 min-[860px]:grid-cols-[minmax(0,1fr)_auto] ${playing ? 'invisible -translate-y-2.5 opacity-0' : ''}`}>
          <div>
            <h1 className="max-w-[13em] text-[clamp(1.87rem,3.9vw,3.25rem)] leading-[1] font-extrabold tracking-[-.03em]">
              {result ? (result.best ? <>New best: <em className="not-italic">{tickets(result.n)}</em></> : <>Campus run: <em className="not-italic">{tickets(result.n)}</em></>) : title}
            </h1>
            <p className="mt-4 max-w-[46ch] text-[1.08rem] leading-[1.55] text-[#D9CFF2]">
              {result ? 'Nice run! Game tickets are just for fun. Attend real events to earn verified stamps on your profile.' : lead}
            </p>
            {result && spots[0] ? <p className="mt-2 max-w-[46ch] text-[14px] text-[#D9CFF2]">Up next: <Link href={`/events/${encodeURIComponent(spots[0].slug)}`} className="font-semibold text-cream underline underline-offset-4">{spots[0].title}</Link> · {spots[0].when}</p> : null}
          </div>
          <div className="flex flex-wrap gap-3.5 pr-1.5 pb-1.5">
            {/* The way to real events comes first; the game is the extra. */}
            {actions}
            <button ref={startBtn} type="button" onClick={(e) => { e.stopPropagation(); e.currentTarget.blur(); control.current?.start(); }}
              className="press inline-flex h-12 items-center border-2 border-night bg-cream px-5 font-mono text-[14px] font-semibold text-night shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38]">
              {result ? 'Play again' : 'Play campus run'}
            </button>
          </div>
        </div>
        {/* The game's score line, shown only while playing. */}
        {playing ? <div className="absolute inset-x-[max(5vw,16px)] top-[clamp(24px,4vw,52px)] mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 font-display text-[clamp(13px,2.16vw,20px)] leading-none font-extrabold">
          <span>Tickets {score}</span><span>Level {level} / 8 {levelUp ? <span className="text-gold">· Level up!</span> : null}</span><span>Best this visit {best}</span>
          <div className="flex basis-full flex-wrap items-center justify-between gap-3 font-mono text-[13px] font-semibold">
            <span>{tip ? 'Tap the scene or press space to jump' : 'Collect tickets · dodge book stacks'}</span>
          </div>
          <p className="basis-full font-mono text-[12px] leading-snug text-[#D9CFF2]">{paused ? 'Paused · tap the scene or press Space to resume.' : 'Game tickets are for fun; real stamps come from attending events.'}</p>
        </div> : null}
      </div>
      <div className="relative shrink-0">
        <canvas ref={canvas} className="block w-full" role="img"
          aria-label={playing ? 'Campus run: a visual timing game. Jump over book stacks and collect game tickets. The run gets faster with each level.' : `A campus skyline drawn in even squares. Each building stands for an upcoming event: ${spots.map((s) => s.title).join(', ') || 'none yet'}. Buildings light up for events you're going to.`} />
        <div ref={chipRef} aria-hidden="true" className={`pointer-events-none absolute top-0 left-0 max-w-[min(320px,80vw)] truncate border-2 border-night bg-cream px-2.5 py-1.5 font-mono text-[11.5px] leading-tight font-semibold whitespace-nowrap text-night shadow-[3px_3px_0_#190A38] transition-[transform,opacity] duration-700 ease-[cubic-bezier(.3,.8,.2,1)] [&>span]:text-red ${playing ? 'opacity-0' : ''}`} />
      </div>
    </div>
  );
}
