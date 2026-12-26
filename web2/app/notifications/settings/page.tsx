'use client';
import { ErrorState } from '@/components/ui/error-state';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as m from 'motion/react-m';
import { emailPrefs, setEmailPrefs, setRecommendationEmailPrefs } from '@/lib/api/session';
import { spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { readAlertPrefs, saveAlertPrefs, type AlertPrefs } from '@/components/shell/live';
import { useToast } from '@/components/ui/toast';
import { onThisDay, setOnThisDayAlerts } from '@/lib/api/memories';
import { Band, PageHero, Rail } from '@/components/layout/page';
import { pushState, turnPushOff, turnPushOn, type PushState } from '@/lib/push';

function Switch({ on, onChange, title, body }: { on: boolean; onChange: (v: boolean) => void; title: string; body: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 rounded-2xl border-2 border-line p-4 text-left hover:bg-mist">
      <span><b className="block text-[15px]">{title}</b><small className="text-[13px] text-muted">{body}</small></span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-green' : 'bg-line'}`}><m.span layout transition={spring.snap} className={`absolute top-1 size-5 rounded-full bg-white shadow ${on ? 'right-1' : 'left-1'}`} /></span>
    </button>
  );
}

/** Email and pop-up alert preferences (opened from the gear on Notifications). */
export default function NotificationSettings() {
  const router = useRouter();
  const toast = useToast();
  const { user, loading } = useSession();
  const [email, setEmail] = useState<boolean | null>(null);
  const [recommendations, setRecommendations] = useState(false);
  const [savingRecommendations, setSavingRecommendations] = useState(false);
  const [alerts, setAlerts] = useState<AlertPrefs | null>(null);
  const gate = useLoginGate('/notifications/settings');
  const [push, setPush] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => { if (user) pushState().then(setPush).catch(() => setPush('unsupported')); }, [user]);
  const togglePush = (v: boolean) => {
    if (pushBusy) return;
    setPushBusy(true);
    (v ? turnPushOn() : turnPushOff())
      .then((st) => { setPush(st); toast(st === 'on' ? 'Notifications are on for this device' : st === 'blocked' ? 'Your browser is blocking notifications for Kintriva' : 'Notifications are off for this device'); })
      .catch(() => toast('Unable to change notifications'))
      .finally(() => setPushBusy(false));
  };
  const [memories, setMemories] = useState<boolean | null>(null);
  useEffect(() => { if (user) onThisDay().then((r) => setMemories(r.enabled)).catch(() => undefined); }, [user]);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (user) { setFailed(null); emailPrefs().then((p) => {setEmail(p.newEventEmailEnabled);setRecommendations(p.recommendationEmailEnabled === true);}).catch(setFailed); setAlerts(readAlertPrefs()); } }, [user, attempt]);
  const setAlert = (k: keyof AlertPrefs, v: boolean) => setAlerts((a) => { const next = { ...(a ?? readAlertPrefs()), [k]: v }; saveAlertPrefs(next); return next; });
  if (!user && gate) return gate;
  if (failed && email === null) return <ErrorState error={failed} title="Your settings didn’t load" onRetry={() => setAttempt((n) => n + 1)} />;
  if (!user || email === null || !alerts) return <div className="mx-auto max-w-[640px] px-4 pt-10"><div className="shimmer h-[320px] rounded-none" /></div>;
  return (
    <>
    <PageHero compact width="medium" id="alert-settings-h" eyebrow="Inbox · Settings" title={<>Alert <em>settings.</em></>} lead="Choose what reaches your email and what reaches this device." />
    <Rail width="medium" group="inbox" />
    <Band width="medium" tight inner="flex flex-col gap-6 pb-24">
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-extrabold">Email</h2>
        <Switch on={email} onChange={(v) => { setEmail(v); void setEmailPrefs(v).then(() => toast('Email preference saved')).catch(() => { setEmail(!v); toast('Unable to save'); }); }} title="New events from my communities" body="An email when a community you're in publishes an event." />
        <Switch on={recommendations} onChange={(v) => { if(savingRecommendations) return; setSavingRecommendations(true); setRecommendations(v); void setRecommendationEmailPrefs(v).then(() => toast('Recommendation preference saved')).catch(() => {setRecommendations(!v);toast('Unable to save');}).finally(()=>setSavingRecommendations(false)); }} title="Events and communities you might like" body="Relevant picks based on your interests, skills and school. At most once every seven days, only when there are new events to discover." />
        <p className="text-[13px] text-muted">Registration confirmations, reminders, venue changes and cancellations are always emailed, because you may need them at the door.</p>
      </section>
      {memories !== null ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-[18px] font-extrabold">Memories</h2>
          <Switch on={memories} onChange={(v) => { setMemories(v); void setOnThisDayAlerts(v).then(() => toast(v ? 'On this day alerts are on' : 'On this day alerts are off')).catch(() => { setMemories(!v); toast('Unable to save'); }); }} title="On this day" body="Once a year, an alert on the day of an event you attended, with your photos and stamp from it." />
        </section>
      ) : null}
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-extrabold">Notifications when Kintriva is closed</h2>
        {push === 'on' || push === 'off' ? (
          <Switch on={push === 'on'} onChange={togglePush} title="Notify me on this device" body="Event changes, reminders, chat replies, duties, stamps and certificates, like any other app on your phone or computer." />
        ) : (
          <p className="rounded-2xl border-2 border-line p-4 text-[14px] text-muted">
            {push === null ? 'Checking this device…'
              : push === 'blocked' ? 'Your browser is blocking notifications from Kintriva. Allow them in the site settings (the icon left of the address), then come back.'
              : push === 'off-server' ? 'Notifications aren’t switched on for Kintriva yet.'
              : 'This browser can’t show notifications. On an iPhone, add Kintriva to your Home Screen first (Share, then Add to Home Screen) and open it from there.'}
          </p>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-extrabold">Pop-ups while Kintriva is open</h2>
        <Switch on={alerts.chats} onChange={(v) => setAlert('chats', v)} title="Chat replies" body="When a community replies and you're not already in that chat." />
        <Switch on={alerts.eventUpdates} onChange={(v) => setAlert('eventUpdates', v)} title="Event updates" body="Venue or time changes and cancellations for events you registered for." />
        <Switch on={alerts.stamps} onChange={(v) => setAlert('stamps', v)} title="Stamps and certificates" body="When a stamp lands on your passport or a certificate is ready." />
        <p className="text-[13px] text-muted">Everything still shows in your Inbox and Notifications; these only control the pop-ups.</p>
      </section>
    </Band>
    </>
  );
}
