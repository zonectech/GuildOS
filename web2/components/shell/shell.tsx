'use client';
import { VerifyEmailBanner } from '@/components/auth/verify-email';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { Award, Bell, CalendarDays, CalendarPlus, ChevronDown, House, LifeBuoy, Link2, LogOut, MessageCircle, MessageSquare, Monitor, Moon, Plus, Settings, Sun, User as UserIcon, Users } from 'lucide-react';
import { useSession } from '@/lib/session';
import { recall } from '@/lib/remember';
import { myStamps, signOut } from '@/lib/api/session';
import { capCount, LiveContext, useLive } from '@/components/shell/live';
import { useTheme, type Theme } from '@/lib/theme';
import { spring } from '@/lib/motion';
import { Avatar } from '@/components/ui/avatar';
import { Btn, Odometer } from '@/components/ui/bits';
import { BRAND } from '@/lib/brand';
import { areaOf } from '@/lib/nav';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { clearAllDoors, pendingEverywhere, syncEverywhere } from '@/lib/door';
import { clearOffline } from '@/lib/offline';
import { AskFab } from '@/components/help/ask-fab';


export function Logo() {
  return (
    <Link href="/" className="inline-flex min-h-11 min-w-0 shrink items-center" aria-label={`${BRAND} home`}>
      {/* Pixel wordmark: 65 x 16 pixels, shown at whole-pixel scales (2x on phones, 3x on wider screens) so edges stay crisp. */}
      <Image src="/kintriva-wordmark.svg" alt="" width={195} height={48} className="h-8 w-auto max-w-[130px] object-contain [image-rendering:pixelated] md:h-12 md:max-w-[195px]" unoptimized loading="eager" />
    </Link>
  );
}


const CREATE = [
  { href: '/events/new', label: 'Create an event', hint: 'Registration and QR check-in', icon: CalendarPlus },
  { href: '/events/new?import=1', label: 'List an event from a link', hint: 'Already on Luma, Eventbrite or elsewhere', icon: Link2 },
  { href: '/communities/request', label: 'Start a community', hint: 'Reviewed once, then run events freely', icon: Users },
];

function useMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return { open, setOpen, box };
}

const Pop = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <m.div role="menu" initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1, transition: spring.snap }} exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
    className={`absolute z-50 border-2 border-night bg-raised p-1.5 text-ink shadow-lift ${className}`}>{children}</m.div>
);
const itemCls = 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-[15px] font-semibold text-ink transition-colors hover:bg-mist focus-visible:bg-mist';

function CreateMenu({ className = '' }: { className?: string }) {
  const { open, setOpen, box } = useMenu();
  // Open upward when there isn't room below (short screens), so no item ends up off-screen.
  const [up, setUp] = useState(false);
  const toggle = () => {
    const r = box.current?.getBoundingClientRect();
    setUp(Boolean(r && window.innerHeight - r.bottom < 300 && r.top > 300));
    setOpen(!open);
  };
  return (
    <div className={`relative ${className}`} ref={box}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={toggle} className={ctaCls}><Plus size={15} strokeWidth={2.8} />Create</button>
      <AnimatePresence>{open ? (
        <Pop className={`${up ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+14px)]'} right-0 w-[310px] text-ink`}>
          {CREATE.map(({ href, label, hint, icon: Icon }) => (
            <a key={href} href={href} role="menuitem" className={`${itemCls} items-start`}>
              <span className="grid size-9 shrink-0 place-items-center border-2 border-night bg-gold text-night"><Icon size={18} /></span>
              <span className="flex flex-col"><b>{label}</b><small className="text-[12.5px] font-medium text-muted">{hint}</small></span>
            </a>
          ))}
        </Pop>
      ) : null}</AnimatePresence>
    </div>
  );
}

function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const opts: [Theme, React.ReactNode, string][] = [['light', <Sun key="l" size={15} />, 'Light'], ['dark', <Moon key="d" size={15} />, 'Dark'], ['system', <Monitor key="s" size={15} />, 'Auto']];
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-xl bg-mist p-1">
      {opts.map(([v, icon, label]) => (
        <button key={v} type="button" role="radio" aria-checked={theme === v} aria-label={label} onClick={() => setTheme(v)}
          className={`relative flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12.5px] font-semibold ${theme === v ? 'text-ink' : 'text-muted'}`}>
          {theme === v ? <m.span layoutId="theme-pill" className="absolute inset-0 rounded-lg bg-surface shadow-card" transition={spring.snap} /> : null}
          <span className="relative flex items-center gap-1.5">{icon}{label}</span>
        </button>
      ))}
    </div>
  );
}

function AccountMenu({ up, compact }: { up?: boolean; compact?: boolean }) {
  const { user, setUser } = useSession();
  const { open, setOpen, box } = useMenu();
  const [unsynced, setUnsynced] = useState(0);
  const [syncNote, setSyncNote] = useState('');
  if (!user) return null;
  // Nothing from the door stays on the device after log-out: the saved attendee lists and any queue go.
  const finish = () => { clearAllDoors(); clearOffline(); setUnsynced(0); void signOut().catch(() => undefined).finally(() => { setUser(null); setOpen(false); }); };
  const out = () => { const n = pendingEverywhere(); setOpen(false); if (n) { setSyncNote(''); setUnsynced(n); } else finish(); };
  const syncThenOut = async () => {
    const left = await syncEverywhere();
    if (left) { setUnsynced(left); setSyncNote(`Still offline: ${left} waiting. Connect and try again, or log out anyway.`); } else finish();
  };
  return (
    <div className="relative" ref={box}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label="Your account" onClick={() => setOpen(!open)}
        className={compact ? 'flex min-h-11 items-center gap-1 rounded-full px-0.5 transition-shadow hover:shadow-[0_0_0_2px_var(--gold)]' : 'flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-mist'}>
        <Avatar name={user.fullName} src={user.avatar} size={compact ? 34 : 36} framed />
        {compact ? null : <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{user.fullName}</b><small className="block truncate text-[12px] text-muted">{user.email}</small></span>}
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>{open ? (
        <Pop className={`${up ? 'bottom-[calc(100%+8px)] left-0' : 'top-[calc(100%+8px)] right-0'} w-[270px]`}>
          <Link href="/me" role="menuitem" className={itemCls}><UserIcon size={17} className="text-muted" />Profile & stamps</Link>
          <Link href="/events/going" role="menuitem" className={itemCls}><CalendarDays size={17} className="text-muted" />My events</Link>
          <Link href="/me/certificates" role="menuitem" className={itemCls}><Award size={17} className="text-muted" />Certificates</Link>
          <Link href="/events/hosting" role="menuitem" className={itemCls}><CalendarPlus size={17} className="text-muted" />Organize</Link>
          <Link href="/me/edit" role="menuitem" className={itemCls}><Settings size={17} className="text-muted" />Settings</Link>
          <Link href="/support" role="menuitem" className={itemCls}><LifeBuoy size={17} className="text-muted" />Help</Link>
          <Link href="/feedback" role="menuitem" className={itemCls}><MessageSquare size={17} className="text-muted" />Send feedback</Link>
          <div className="px-1.5 py-2"><ThemeSwitch /></div>
          <hr className="mx-2 my-1 border-line" />
          <button type="button" role="menuitem" onClick={out} className={itemCls}><LogOut size={17} className="text-muted" />Log out</button>
        </Pop>
      ) : null}</AnimatePresence>
      <ConfirmSheet open={unsynced > 0} onClose={() => setUnsynced(0)} title="Scans haven't synced"
        body={<>{unsynced === 1 ? '1 scan hasn’t' : `${unsynced} scans haven’t`} synced yet. They are only on this device: if you log out now, they&apos;re lost and those people won&apos;t be checked in.{syncNote ? <span className="mt-2 block font-semibold">{syncNote}</span> : null}</>}
        extra={<Btn wide size="lg" onClick={() => void syncThenOut()}>Sync now, then log out</Btn>}
        confirmLabel="Log out anyway" onConfirm={finish} cancelLabel="Stay logged in" />
    </div>
  );
}

/** Your attendance record, at a glance: the stamp count on a hex sticker. Only this site has it. */
function RecordChip() {
  const { user } = useSession();
  const [record, setRecord] = useState<{ count: number; latest: string } | null>(null);
  useEffect(() => {
    if (user) recall(`stamps:${user.id}`, () => myStamps(user.username), (s) => { const att = s.filter((x) => x.role === 'ATTENDED'); setRecord({ count: att.length, latest: att[0]?.eventTitle ?? '' }); }).catch(() => undefined);
  }, [user]);
  if (!user) return null;
  const count = record?.count ?? 0;
  const label = count ? `${count} stamp${count === 1 ? '' : 's'}${record?.latest ? `, latest: ${record.latest}` : ''}` : 'No stamps yet: attend an event to earn your first';
  return (
    <Link href="/me" title={label} aria-label={`Your record: ${label}`} className="group hidden items-center gap-2 xl:inline-flex">
      <span className="relative grid size-[38px] place-items-center drop-shadow-[-2px_3px_0_rgb(16_32_29/.35)] transition-transform duration-200 group-hover:-rotate-6">
        <span aria-hidden="true" className="hex absolute inset-0 bg-night" />
        <span aria-hidden="true" className="hex absolute inset-[2px] bg-gold" />
        <span className="relative font-display text-[16px] leading-none font-extrabold text-night"><Odometer value={count} /></span>
      </span>
      <span className="font-mono text-[12px] font-semibold tracking-[.06em] text-cream uppercase group-hover:underline group-hover:underline-offset-4">Stamps</span>
    </Link>
  );
}

/** The pink call to action of the top bar, with its hard maroon shadow. */
const ctaCls = 'press inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-night bg-coral px-[11px] py-2 font-mono text-[11px] font-semibold text-night shadow-[4px_4px_0_var(--maroon)] hover:shadow-[2px_2px_0_var(--maroon)] md:px-[17px] md:py-2.5 md:text-[12.5px]';

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, loading } = useSession();
  // One source for every badge (and the tab title): checked every 15 s while the tab is visible.
  const here = (href: string) => path === href || path.startsWith(`${href}/`);
  const area = areaOf(path);
  const [verifyAside, setVerifyAside] = useState(false);
  useEffect(() => { try { setVerifyAside(sessionStorage.getItem('verify-banner-aside') === '1'); } catch { /* storage blocked */ } }, []);
  const dismissVerify = () => { setVerifyAside(true); try { sessionStorage.setItem('verify-banner-aside', '1'); } catch { /* storage blocked */ } };
  const verifyBanner = Boolean(user && user.emailVerified === false && !verifyAside && !/^\/(verify-email|login|signup)/.test(path));
  const live = useLive(Boolean(user));
  const unread = live.notifications;
  const inboxCount = live.chats + live.team;
  // Top-right of the label, beside it rather than over it.
  const CountBadge = ({ n, dot }: { n: number; dot?: boolean }) => (n
    ? <m.b key={n} initial={{ scale: 0.3 }} animate={{ scale: 1 }} transition={spring.bouncy} className="absolute -top-2.5 -right-4 grid h-[17px] min-w-[17px] place-items-center border-2 border-night bg-gold px-1 font-mono text-[9.5px] leading-none text-night">{capCount(n)}</m.b>
    : dot ? <m.b key="dot" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy} aria-label="New announcements" className="absolute -top-1 -right-1.5 size-2.5 rounded-full border-2 border-night bg-red" /> : null);
  // Announcements only add a dot on Inbox; chats (and your community inbox) count.
  const InboxBadge = () => <CountBadge n={inboxCount} dot={live.announcements > 0} />;
  const Badge = () => <CountBadge n={unread} />;

  // Top-bar links, set in Martian Mono like the reference's navigation.
  // Explore first, then your own areas. Each link stays lit across its whole group.
  const links: { href: string; label: string; on: boolean; badge?: React.ReactNode }[] = [
    { href: '/events', label: 'Events', on: area === 'explore' && !here('/communities') && !here('/u') },
    { href: '/communities', label: 'Communities', on: area === 'explore' && here('/communities') },
    ...(user ? [
      { href: '/events/going', label: 'My events', on: here('/events/going') || here('/events/saved') },
      { href: '/events/hosting', label: 'Organize', on: area === 'organize' },
      { href: '/inbox', label: 'Inbox', on: area === 'inbox' && !here('/notifications'), badge: <InboxBadge /> },
    ] : []),
  ];

  return (
    <LiveContext.Provider value={live}>
    <div className="flex min-h-dvh flex-col">
      {/* The top bar: the darkest purple, ruled off in ink. */}
      <header className="sticky top-0 z-40 border-b-2 border-night bg-bar text-cream before:absolute before:inset-x-0 before:-top-[120px] before:h-[120px] before:bg-forest before:content-['']">
        <nav aria-label="Main" className="shell-w flex min-h-[var(--nav-h)] items-center justify-between gap-3 md:gap-[30px]">
          <Logo />
          <div className="hidden min-w-0 flex-1 items-center justify-end gap-5 font-mono text-[13.5px] lg:flex xl:gap-[27px]">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={l.on ? 'page' : undefined}
                className={`relative whitespace-nowrap underline-offset-[6px] hover:underline ${l.on ? 'text-coral underline decoration-2' : ''}`}>
                <span className="relative">{l.label}{l.badge}</span>
              </Link>
            ))}
          </div>
          {loading && !user ? <span className="h-10 w-24" /> : user ? (
            <div className="flex shrink-0 items-center gap-3 lg:gap-4">
              <Link href="/notifications" aria-label={unread ? `Alerts, ${unread} unread` : 'Alerts'} aria-current={here('/notifications') ? 'page' : undefined}
                className={`relative grid size-9 place-items-center hover:bg-[rgb(247_247_242/.14)] ${here('/notifications') ? 'text-coral' : ''}`}><span className="relative"><Bell size={19} /><Badge /></span></Link>
              <RecordChip />
              <CreateMenu className="hidden lg:block" />
              <AccountMenu compact />
            </div>
          ) : (
            <div className="flex shrink-0 items-center gap-4 font-mono text-[13.5px]">
              <ThemeCycle />
              <Link href="/login" className="whitespace-nowrap underline-offset-[6px] hover:underline">Sign in</Link>
              <Link href="/signup" className={ctaCls}>Sign up</Link>
            </div>
          )}
        </nav>
      </header>

      <div className="app-canvas min-w-0 flex-1">
        {/* One banner at a time, so phones keep their screen: verifying comes first, and "Not now" sets it
            aside for this visit, which lets the profile nudge show instead. */}
        {verifyBanner ? <VerifyEmailBanner onDismiss={dismissVerify} /> : null}
        {!verifyBanner && user && user.onboarded === false && !/^\/(onboarding|login|signup)/.test(path) ? (
          <Link href="/onboarding" className="flex items-center justify-center gap-3 border-b-2 border-night bg-night px-4 py-2.5 text-[15px] text-cream">
            <span className="font-mono text-[12px] font-semibold tracking-[.06em] text-gold uppercase">Next step</span>
            <span className="underline-offset-4 hover:underline">Finish setting up your profile so we can suggest the right events →</span>
          </Link>
        ) : null}
        {children}
      </div>
      <AskFab />

      {/* Phones: a tab bar on paper, ruled in ink. */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t-2 border-night bg-surface px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
        <TabLink href="/" label="Home" on={area === 'home'}><House size={21} /></TabLink>
        <TabLink href="/events" label="Events" on={area === 'explore' && !(!user && here('/communities'))}><CalendarDays size={21} /></TabLink>
        {user ? (
          <>
            {/* Create: the pink square that presses in. */}
            <Link href="/events/new" aria-label="Create"
              className="my-2 grid size-[50px] shrink-0 place-items-center self-center border-2 border-night bg-coral text-night shadow-[4px_4px_0_var(--maroon)] transition-[transform,box-shadow] duration-100 active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--maroon)]">
              <Plus size={24} strokeWidth={2.6} />
            </Link>
            <TabLink on={area === 'inbox'} href="/inbox" label="Inbox" aria={inboxCount + unread ? `Inbox, ${inboxCount + unread} unread` : 'Inbox'}><span className="relative"><MessageCircle size={21} /><CountBadge n={inboxCount + unread} dot={live.announcements > 0} /></span></TabLink>
            <TabLink on={area === 'you' || area === 'organize'} href="/me" label="You" aria="You: your events, profile and the events you organize"><Avatar name={user.fullName} src={user.avatar} size={26} ring={false} framed /></TabLink>
          </>
        ) : (
          <>
            <TabLink href="/communities" label="Communities" on={here('/communities')}><Users size={21} /></TabLink>
            <TabLink href="/login" label="Sign in" on={here('/login')}><UserIcon size={21} /></TabLink>
          </>
        )}
      </nav>
    </div>
    </LiveContext.Provider>
  );
}

function TabLink({ href, label, aria, on, children }: { href: string; label: string; aria?: string; on?: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-label={aria ?? label} aria-current={on ? 'page' : undefined}
      className={`relative flex min-w-[60px] flex-col items-center justify-center gap-1 pt-2.5 pb-2 ${on ? 'text-ink' : 'text-muted'}`}>
      {on ? <m.span layoutId="tab-bar-on" className="absolute inset-x-2 top-0 h-[4px] bg-red" transition={spring.snap} /> : null}
      {children}
      <span className={`font-mono text-[9.5px] tracking-[.04em] uppercase ${on ? 'font-semibold' : ''}`}>{label}</span>
    </Link>
  );
}

/** Signed out, the theme is one small button on the bar: light, dark, then automatic. */
function ThemeCycle() {
  const { theme, setTheme } = useTheme();
  const next: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' };
  const icon = theme === 'light' ? <Sun size={17} /> : theme === 'dark' ? <Moon size={17} /> : <Monitor size={17} />;
  return (
    <button type="button" onClick={() => setTheme(next[theme])} aria-label={`Theme: ${theme === 'system' ? 'automatic' : theme}. Change`}
      className="hidden size-9 place-items-center text-cream hover:bg-[rgb(247_247_242/.14)] sm:grid">{icon}</button>
  );
}
