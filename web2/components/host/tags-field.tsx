'use client';
import { useState } from 'react';
import { X } from 'lucide-react';

const SUGGESTED = ['Design', 'AI', 'Web development', 'Career', 'Startups', 'Data', 'Writing', 'Public speaking', 'Faith', 'Health'];
const MAX = 5;

/** Up to five short topics for an event. They show as popular tags on the Events page, so students can find it. */
export function TagsField({ value, onChange, className }: { value: string[]; onChange: (tags: string[]) => void; className: string }) {
  const [text, setText] = useState('');
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase());
  const add = (raw: string) => {
    const t = raw.replace(/^#/, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!t || has(t) || value.length >= MAX) return;
    onChange([...value, t]);
  };
  const commit = () => { for (const part of text.split(',')) add(part); setText(''); };
  return (
    <div className="flex flex-col gap-2">
      {value.length ? (
        <ul className="flex flex-wrap gap-2">
          {value.map((t) => (
            <li key={t} className="inline-flex items-center gap-1 border-2 border-line bg-mist py-1 pr-1 pl-3 text-[14px] font-semibold">
              {t}<button type="button" onClick={() => onChange(value.filter((v) => v !== t))} aria-label={`Remove ${t}`} className="grid size-6 place-items-center hover:bg-surface"><X size={14} /></button>
            </li>
          ))}
        </ul>
      ) : null}
      {value.length < MAX ? (
        <input className={className} value={text} maxLength={60} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); } }} onBlur={commit}
          placeholder="Type a topic and press Enter, e.g. Design" aria-label="Tags" />
      ) : null}
      {value.length < MAX ? (
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED.filter((t) => !has(t)).slice(0, 6).map((t) => (
            <button key={t} type="button" onClick={() => add(t)} className="border border-dashed border-line px-2.5 py-1 text-[13px] text-muted hover:border-night hover:text-ink">+ {t}</button>
          ))}
        </div>
      ) : <p className="text-[13px] text-muted">That&apos;s the most: 5 tags.</p>}
    </div>
  );
}
