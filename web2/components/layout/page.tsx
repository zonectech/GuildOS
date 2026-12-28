'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as m from 'motion/react-m';
import { useSession } from '@/lib/session';
import { canManage, myMemberships, type MyMembership } from '@/lib/api/communities';
import { spring } from '@/lib/motion';
import { capCount, useLiveCounts } from '@/components/shell/live';

/*
 * The site's page frame, after hacktoberfest.com: every screen opens with a deep-green hero band
 * (mono eyebrow, condensed heading, lead, actions), then a cream rail with its group's tabs,
 * then content in full-width bands ruled off in ink.
 */

const WIDTH = { wide: 'shell-w', medium: 'mx-auto w-[min(calc(100%-30px),1040px)] md:w-[min(calc(100%-40px),1040px)]', narrow: 'mx-auto w-[min(calc(100%-30px),760px)] md:w-[min(calc(100%-40px),760px)]' } as const;
export type Width = keyof typeof WIDTH;
export const widthCls = (w: Width) => WIDTH[w];

/** The hero band at the top of a page. */
export function PageHero({ eyebrow, title, lead, actions, aside, asideFirst, children, center, compact, width = 'wide', id }: {
  eyebrow?: React.ReactNode; title: React.ReactNode; lead?: React.ReactNode; actions?: React.ReactNode;
  /** Right-hand column on wide screens (stats, a logo, a status). */
  aside?: React.ReactNode;
  /** Phones: show the aside (a cover photo) above the heading, like a poster. */
  asideFirst?: boolean;
  /** Under the heading, full width (search, filters). */
  children?: React.ReactNode;
  center?: boolean; compact?: boolean; width?: Width; id?: string;
}) {
  const pad = compact ? 'pt-[clamp(28px,3.4vw,44px)] pb-[clamp(28px,3.4vw,44px)]' : 'pt-[clamp(36px,4.4vw,64px)] pb-[clamp(40px,5vw,60px)]';
  return (
    <section aria-labelledby={id ?? 'page-h'} className="on-dark border-b-2 border-night bg-deep text-cream">
      <div className={`${WIDTH[width]} ${pad} ${center ? 'flex flex-col items-center text-center' : ''}`}>
        <div className={aside ? 'grid items-end gap-x-12 gap-y-7 lg:grid-cols-[minmax(0,1fr)_auto]' : ''}>
          <div className={center ? 'flex flex-col items-center' : ''}>
            {eyebrow ? <p className="font-mono text-[.72rem] font-semibold tracking-[.08em] text-[#D9CFF2] uppercase md:text-[.78rem]">{eyebrow}</p> : null}
            <h1 id={id ?? 'page-h'} className={`${eyebrow ? 'mt-3.5' : ''} ${compact ? 'text-[clamp(1.58rem,3.18vw,2.53rem)]' : 'text-[clamp(1.87rem,4.04vw,3.25rem)]'} leading-[1] font-extrabold tracking-[-.03em] break-words [&_em]:not-italic`}>{title}</h1>
            {lead ? <div className={`mt-4 max-w-[60ch] text-[1rem] leading-[1.55] text-[#D9CFF2] ${center ? 'mx-auto' : ''}`}>{lead}</div> : null}
            {actions ? <div className={`mt-7 flex flex-wrap gap-3.5 pr-1.5 pb-1.5 ${center ? 'justify-center' : ''}`}>{actions}</div> : null}
          </div>
          {aside ? <div className={`min-w-0 ${asideFirst ? 'order-first lg:order-none' : ''}`}>{aside}</div> : null}
        </div>
        {children ? <div className="mt-8 w-full">{children}</div> : null}
      </div>
    </section>
  );
}

/** A row of hero figures: the first one big and ochre, as on the reference. */
export function HeroStats({ items }: { items: { value: React.ReactNode; label: string }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-8 gap-y-5 sm:flex sm:flex-wrap sm:gap-x-[clamp(28px,3.4vw,48px)]">
      {items.map((s, i) => (
        <li key={s.label}>
          <span className={`block font-display leading-[.9] font-extrabold tracking-[-.03em] ${i === 0 ? 'text-[2.5rem] text-gold' : 'text-[2rem]'}`}>{s.value}</span>
          <span className="mt-2 block font-mono text-[.68rem] tracking-[.08em] text-[#D9CFF2] uppercase">{s.label}</span>
        </li>
      ))}
    </ul>
  );
}

const TONE = { paper: 'bg-paper', sand: 'bg-mist', cream: 'bg-surface', gold: 'light bg-gold text-night', sky: 'light bg-sky text-night', coral: 'light bg-coral text-night', deep: 'on-dark bg-deep text-cream' } as const;

/** A full-width band of content, ruled off in ink. */
export function Band({ tone = 'paper', width = 'wide', tight, className = '', inner = '', children, id, label }: {
  tone?: keyof typeof TONE; width?: Width; tight?: boolean; className?: string; inner?: string; children: React.ReactNode; id?: string; label?: string;
}) {
  return (
    <section id={id} aria-label={label} className={`border-b-2 border-night ${TONE[tone]} ${tight ? 'py-[clamp(32px,4vw,52px)]' : 'py-[clamp(48px,6vw,88px)]'} ${className}`}>
      <div className={`${WIDTH[width]} ${inner}`}>{children}</div>
    </section>
  );
}

/** A band's heading: mono eyebrow, condensed title, optional lead and action on the right. */
export function BandHead({ eyebrow, title, lead, action, small }: { eyebrow?: string; title: React.ReactNode; lead?: React.ReactNode; action?: React.ReactNode; small?: boolean }) {
  return (
    <div className="mb-8 flex flex-col items-start gap-5 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow text-red dark:text-gold">{eyebrow}</p> : null}
        <h2 className={`${eyebrow ? 'mt-3' : ''} ${small ? 'text-[clamp(1.3rem,2.16vw,1.73rem)]' : 'text-[clamp(1.44rem,2.6vw,2.16rem)]'} leading-[1] font-extrabold tracking-[-.03em]`}>{title}</h2>
        {lead ? <div className="mt-3 max-w-[60ch] text-[1.02rem] leading-[1.55] text-muted">{lead}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/* ── Groups and their rails ─────────────────────────────────────── */

export type Group = 'explore' | 'you' | 'organize' | 'inbox';
/** count: unread items, shown as a small badge so you can tell which tab the Inbox badge means. */
type Tab = { href: string; label: string; count?: number };

/** Communities the signed-in person leads, shared by the bar and the Organize rail. */
let ledCache: { userId: string; list: MyMembership[] } | null = null;
export function useLedCommunities() {
  const { user } = useSession();
  const [led, setLed] = useState<MyMembership[]>(() => (user && ledCache?.userId === user.id ? ledCache.list : []));
  useEffect(() => {
    if (!user) return;
    myMemberships(user.id).then((ms) => { const list = ms.filter((x) => canManage(x.role)); ledCache = { userId: user.id, list }; setLed(list); }).catch(() => undefined);
  }, [user]);
  return user ? led : [];
}

function useTabs(group: Group): Tab[] {
  const { user } = useSession();
  const led = useLedCommunities();
  const live = useLiveCounts();
  if (group === 'explore') return [{ href: '/events', label: 'Events' }, { href: '/communities', label: 'Communities' }];
  if (group === 'you') return user ? [{ href: '/events/going', label: 'Going' }, { href: '/events/saved', label: 'Saved' }, { href: '/me', label: 'Profile & stamps' }, { href: '/me/certificates', label: 'Certificates' }, { href: '/me/edit', label: 'Settings' }] : [];
  if (group === 'inbox') return user ? [{ href: '/inbox', label: 'Messages', count: live.chats }, ...(led.length ? [{ href: '/inbox/team', label: 'Community inbox', count: live.team }] : []), { href: '/notifications', label: 'Alerts', count: live.notifications }, { href: '/notifications/settings', label: 'Alert settings' }] : [];
  return user ? [
    { href: '/events/hosting', label: 'Your events' },
    ...led.map((c) => ({ href: `/communities/${c.slug}/manage`, label: c.name })),
    { href: '/communities/request', label: 'Start a community' },
    { href: '/communities/request/status', label: 'Requests' },
    ...(user.role === 'ADMIN' ? [{ href: '/review', label: 'Review' }, { href: '/admin', label: 'Admin' }] : []),
  ] : [];
}

/** Which tab is current: the longest href that the path starts with. */
const current = (tabs: Tab[], path: string) => tabs.map((t) => t.href).filter((h) => path === h || path.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];

/** The cream rail under a hero: the group's tabs, mono, with a red bar under the current one. */
export function Rail({ group, aside, active, width = 'wide' }: { group: Group; aside?: React.ReactNode; active?: string; width?: Width }) {
  const path = usePathname();
  const tabs = useTabs(group);
  const on = active ?? current(tabs, path);
  if (!tabs.length && !aside) return null;
  return (
    <div className="light border-b-2 border-night bg-cream text-night">
      <div className={`${WIDTH[width]} flex min-h-[56px] items-center justify-between gap-4`}>
        <nav aria-label={{ explore: 'Explore', you: 'You', organize: 'Organize', inbox: 'Inbox' }[group]} className="no-bar -mb-0.5 flex min-w-0 gap-6 overflow-x-auto">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={on === t.href ? 'page' : undefined}
              className={`relative shrink-0 py-4 font-mono text-[12.5px] whitespace-nowrap transition-colors ${on === t.href ? 'font-semibold text-night' : 'text-[#5B4F78] hover:text-night hover:underline hover:underline-offset-[6px]'}`}>
              {t.label}
              {t.count ? <span aria-label={`, ${t.count} unread`} className="ml-1.5 inline-grid min-w-[18px] place-items-center bg-gold px-1 text-[11px] leading-[18px] font-semibold text-night">{capCount(t.count)}</span> : null}
              {on === t.href ? <m.span layoutId={`rail-${group}`} className="absolute inset-x-0 bottom-0 h-[4px] bg-red" transition={spring.snap} /> : null}
            </Link>
          ))}
        </nav>
        {aside ? <div className="hidden shrink-0 sm:block">{aside}</div> : null}
      </div>
    </div>
  );
}

/** A message in place of a page (no access, not found, nothing yet): a hero, and a paper band with actions. */
export function Notice({ eyebrow, title, body, actions }: { eyebrow?: string; title: React.ReactNode; body?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <>
      <PageHero compact eyebrow={eyebrow} title={title} width="narrow" />
      <Band width="narrow" tight>
        {body ? <div className="text-[1rem] leading-[1.6] text-muted">{body}</div> : null}
        {actions ? <div className="mt-6 flex flex-wrap gap-3.5">{actions}</div> : null}
      </Band>
    </>
  );
}
