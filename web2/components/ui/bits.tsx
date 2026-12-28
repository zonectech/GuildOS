'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { useReducedMotion } from 'motion/react';
import { press, spring } from '@/lib/motion';
import { dateTile } from '@/lib/events';

/** Calendar tile: month on top, a big day below. */
export function DateTile({ value, tz, size = 'md', className = '' }: { value: string | null; tz?: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const d = dateTile(value, tz);
  if (!d) return null;
  const s = { sm: ['w-10', 'text-[9px]', 'text-[16px]'], md: ['w-12', 'text-[10px]', 'text-[17px]'], lg: ['w-14', 'text-[11px]', 'text-[20px]'] }[size];
  return (
    <span aria-label={`${d.day} ${d.month}`} className={`inline-flex ${s[0]} shrink-0 flex-col overflow-hidden border-2 border-night bg-cream text-center text-night shadow-[3px_3px_0_#190A38] ${className}`}>
      <i className={`border-b-2 border-night bg-night py-[3px] font-mono font-semibold not-italic uppercase tracking-[.08em] text-gold ${s[1]}`}>{d.month}</i>
      <b className={`font-display font-extrabold leading-[1.15] tracking-tight tabular-nums ${s[2]} py-0.5`}>{d.day}</b>
    </span>
  );
}

/** A number whose digits roll like an odometer when it changes. */
export function Odometer({ value, className = '' }: { value: number; className?: string }) {
  const reduce = useReducedMotion();
  const digits = String(Math.max(0, Math.round(value))).split('');
  return (
    <span aria-label={String(value)} className={`inline-flex overflow-hidden tabular-nums ${className}`}>
      {digits.map((d, i) => (
        <span key={digits.length - i} aria-hidden="true" className="relative inline-block h-[1em] w-[.62em] overflow-hidden leading-none">
          <m.span className="absolute inset-x-0 top-0 flex flex-col" animate={{ y: `${-Number(d)}em` }} initial={false} transition={reduce ? { duration: 0 } : spring.soft}>
            {Array.from({ length: 10 }, (_, n) => <span key={n} className="block h-[1em] text-center leading-none">{n}</span>)}
          </m.span>
        </span>
      ))}
    </span>
  );
}

/**
 * A number that counts to its new value when it changes (on screen). It starts at the real number, so a
 * page rendered on the server never shows a made-up 0 before scripts run.
 */
export function CountUp({ to, className = '' }: { to: number; className?: string }) {
  const [n, setN] = useState(to);
  const shown = useRef(to);
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const from = shown.current;
    if (from === to) return;
    shown.current = to;
    if (reduce) { setN(to); return; }
    const el = ref.current; if (!el) { setN(to); return; }
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const step = (t: number) => { const p = Math.min(1, (t - start) / 900); setN(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [to, reduce]);
  return <span ref={ref} className={`tabular-nums ${className}`}>{n}</span>;
}

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'gold';
// Lime with an ink shadow for the main action, paper with an ink shadow for the rest.
const KIND: Record<BtnKind, string> = {
  primary: 'press border-2 border-night bg-coral text-night shadow-[5px_5px_0_var(--maroon)] hover:shadow-[3px_3px_0_var(--maroon)] dark:shadow-[5px_5px_0_#190A38] dark:hover:shadow-[3px_3px_0_#190A38]',
  secondary: 'press border-2 border-night bg-surface text-ink shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38] hover:bg-mist',
  ghost: 'text-ink underline-offset-4 hover:bg-mist hover:underline',
  gold: 'press border-2 border-night bg-gold text-night shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38]',
};
const base = 'inline-flex select-none items-center justify-center gap-2 font-mono font-semibold tracking-[.01em] whitespace-nowrap transition-[transform,box-shadow,background-color] disabled:opacity-50 disabled:pointer-events-none disabled:shadow-none';
const SIZE = { sm: 'h-9 px-3.5 text-[13px]', md: 'h-11 px-5 text-[14px]', lg: 'h-14 px-6 text-[15px]' };

/** Buttons squish on press (scale .96). */
export function Btn({ kind = 'primary', size = 'md', wide, href, className = '', children, ...rest }: {
  kind?: BtnKind; size?: keyof typeof SIZE; wide?: boolean; href?: string; className?: string; children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd' | 'style'>) {
  const cls = `${base} ${SIZE[size]} ${KIND[kind]} ${wide ? 'w-full' : ''} ${className}`;
  if (href) {
    const external = /^https?:\/\//.test(href);
    return (
      <m.span whileTap={press} transition={spring.snap} className={wide ? 'block w-full' : 'inline-block'}>
        {external ? <a href={href} className={cls}>{children}</a> : <Link href={href} className={cls}>{children}</Link>}
      </m.span>
    );
  }
  return <m.button whileTap={press} transition={spring.snap} className={cls} {...rest}>{children}</m.button>;
}

/** Placeholder card while content loads: a shimmer sweep, never a spinner. */
export function SkeletonCard() {
  return (
    <div className="overflow-hidden border-2 border-night bg-surface">
      <div className="shimmer aspect-[16/10]" />
      <div className="space-y-2.5 p-4"><div className="shimmer h-4 w-3/4 rounded" /><div className="shimmer h-3 w-1/2 rounded" /><div className="shimmer h-7 w-28 rounded-full" /></div>
    </div>
  );
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <m.button type="button" aria-pressed={on} onClick={onClick} whileTap={{ scale: 0.92 }} animate={{ scale: on ? [1, 1.08, 1] : 1 }} transition={{ duration: 0.28, ease: "easeOut" }}
      className={`h-9 shrink-0 border-2 border-night px-3.5 font-mono text-[11.5px] font-semibold transition-colors ${on ? 'bg-night text-cream shadow-[3px_3px_0_var(--maroon)]' : 'bg-surface text-ink hover:bg-mist'}`}>
      {children}
    </m.button>
  );
}
