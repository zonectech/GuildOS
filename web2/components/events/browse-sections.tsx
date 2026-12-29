'use client';
import { Briefcase, Cpu, GraduationCap, HandHeart, HeartPulse, Palette, Rocket, Sparkles, Trophy, Users, type LucideIcon } from 'lucide-react';
import type { Event } from '@/lib/api/types';

const ICONS: Record<string, LucideIcon> = {
  tech: Cpu, faith: HandHeart, career: Briefcase, arts: Palette, sports: Trophy, departmental: GraduationCap,
  social: Users, health: HeartPulse, entrepreneurship: Rocket,
};
/** The icon for a category; anything unlisted gets a sparkle. */
export const categoryIcon = (key: string): LucideIcon => ICONS[key] ?? Sparkles;
const NICE: Record<string, string> = { tech: 'Tech', faith: 'Faith', career: 'Career', arts: 'Arts', sports: 'Sports', departmental: 'Departmental', social: 'Social', health: 'Health', entrepreneurship: 'Entrepreneurship', other: 'Other' };

/** The topic an event belongs to: its community's category, written the same way every time. */
export function categoryOf(e: Event) {
  const raw = (e.community.category ?? '').trim().toLowerCase();
  return raw && NICE[raw] ? raw : raw ? raw : 'other';
}
export const categoryLabel = (key: string) => NICE[key] ?? key.replace(/\b\w/g, (c) => c.toUpperCase());

/** Topics with how many upcoming events each has, most first. */
export function categoryCounts(events: Event[]) {
  const m = new Map<string, number>();
  for (const e of events) { const k = categoryOf(e); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || categoryLabel(a[0]).localeCompare(categoryLabel(b[0])));
}

/** The tags organizers gave upcoming events, most used first. */
export function tagCounts(events: Event[], max = 12) {
  const m = new Map<string, { label: string; n: number }>();
  for (const e of events) for (const t of e.tags ?? []) {
    const k = t.trim().toLowerCase(); if (!k) continue;
    const cur = m.get(k); if (cur) cur.n += 1; else m.set(k, { label: t.trim(), n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, max);
}

export function CategoryTiles({ counts, onPick }: { counts: [string, number][]; onPick: (key: string) => void }) {
  return (
    <section aria-labelledby="browse-h" className="flex flex-col gap-4">
      <h2 id="browse-h" className="text-[clamp(1.25rem,2.1vw,1.6rem)] leading-[1.1] font-extrabold tracking-[-.02em]">Browse by category</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {counts.map(([key, n]) => {
          const Icon = ICONS[key] ?? Sparkles;
          return (
            <li key={key}>
              <button type="button" onClick={() => onPick(key)} className="press flex w-full items-center gap-3 border-2 border-night bg-surface p-3 text-left shadow-[4px_4px_0_var(--night)] hover:shadow-[2px_2px_0_var(--night)]">
                <span className="grid size-10 shrink-0 place-items-center bg-mist"><Icon size={20} /></span>
                <span className="min-w-0"><b className="block truncate text-[15.5px]">{categoryLabel(key)}</b><span className="text-[13.5px] text-muted">{n} {n === 1 ? 'event' : 'events'}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PopularTags({ tags, onPick }: { tags: { label: string; n: number }[]; onPick: (tag: string) => void }) {
  return (
    <section aria-labelledby="tags-h" className="flex flex-col gap-3">
      <h2 id="tags-h" className="text-[clamp(1.25rem,2.1vw,1.6rem)] leading-[1.1] font-extrabold tracking-[-.02em]">Popular tags</h2>
      <ul className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <li key={t.label}><button type="button" onClick={() => onPick(t.label)} className="inline-flex items-center gap-1.5 border-2 border-line bg-surface px-3 py-1.5 text-[14px] font-semibold hover:border-night">#{t.label}<span className="font-normal text-muted">{t.n}</span></button></li>
        ))}
      </ul>
    </section>
  );
}
