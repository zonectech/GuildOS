'use client';
import { useCallback, useEffect, useState } from 'react';
import { Handshake, Trash2, UserPlus } from 'lucide-react';
import {
  inviteCommunityPartner, invitePersonHost, partnerships, personHosts,
  removeCommunityPartner, removePersonHost, type EventPartnership, type PersonHostInvitation,
} from '@/lib/api/host';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

const tone = (status: string) => status === 'ACCEPTED'
  ? 'bg-tint text-green-text'
  : status === 'PENDING'
    ? 'bg-[color-mix(in_srgb,var(--gold)_25%,var(--surface))] text-ink'
    : 'bg-mist text-muted';

export function EventTeamTools({ eventId }: { eventId: string }) {
  const toast = useToast();
  const [people, setPeople] = useState<PersonHostInvitation[] | null>(null);
  const [communities, setCommunities] = useState<EventPartnership[] | null>(null);
  const [person, setPerson] = useState('');
  const [community, setCommunity] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const [p, c] = await Promise.all([personHosts(eventId), partnerships(eventId)]);
    setPeople(p);
    setCommunities(c);
  }, [eventId]);
  useEffect(() => { load().catch((e: Error) => toast(e.message)); }, [load, toast]);

  async function invite(kind: 'person' | 'community') {
    const value = kind === 'person' ? person : community;
    if (!value.trim()) return;
    setBusy(kind);
    try {
      if (kind === 'person') {
        const username = value.trim().replace(/^.*\/(?:u|profile)\//, '').split(/[?#/]/)[0].replace(/^@/, '');
        await invitePersonHost(eventId, username);
        setPerson('');
      } else {
        const slug = value.trim().toLowerCase().replace(/^.*\/communities\//, '').split(/[?#/]/)[0];
        await inviteCommunityPartner(eventId, slug);
        setCommunity('');
      }
      await load();
      toast('Invitation sent');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to send invitation'); }
    finally { setBusy(''); }
  }
  async function remove(kind: 'person' | 'community', id: string) {
    setBusy(id);
    try {
      if (kind === 'person') await removePersonHost(eventId, id);
      else await removeCommunityPartner(eventId, id);
      await load();
      toast('Removed');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to remove'); }
    finally { setBusy(''); }
  }

  return (
    <details className="group rounded-none border-2 border-line bg-surface open:p-5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 font-extrabold open:px-0 open:py-0">
        <span className="grid size-9 place-items-center rounded-full bg-tint text-green-text"><Handshake size={17} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px]">Event collaborators</span><small className="block text-[12.5px] font-normal text-muted">{people?.length ?? 0} people · {communities?.length ?? 0} communities · roles and permissions stay explicit</small></span>
        <span className="text-[14px] font-semibold text-green-text group-open:hidden">Manage</span>
      </summary>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <div><h2 className="flex items-center gap-2 text-[16px] font-extrabold"><UserPlus size={18} />People hosting with you</h2><p className="mt-1 text-[14px] text-muted">Invite an individual for public host credit. They must accept. This gives <b>no organizer permissions</b>—add event helpers for door access.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row"><input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="@username or profile link" aria-label="Person to credit as host" className="min-w-0 flex-1 rounded-2xl border-2 border-line bg-raised px-4 py-2.5 text-[15px] outline-none focus:border-green-text" /><Btn size="sm" onClick={() => void invite('person')} disabled={busy === 'person' || !person.trim()}>{busy === 'person' ? 'Inviting…' : 'Invite person'}</Btn></div>
        <ul className="divide-y divide-line">{people?.map((i) => <li key={i.id} className="flex items-center gap-3 py-2.5"><Avatar name={i.person?.name ?? 'Unavailable profile'} src={i.person?.avatar} size={32} /><span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{i.person?.name ?? 'Profile unavailable'}</span><span className={`rounded-none px-2 py-0.5 text-[11.5px] font-semibold ${tone(i.status)}`}>{i.status.toLowerCase()}</span><button type="button" onClick={() => void remove('person', i.id)} disabled={Boolean(busy)} aria-label="Remove personal co-host" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-mist hover:text-coral-text"><Trash2 size={15} /></button></li>)}</ul>
        {people?.length === 0 ? <p className="text-[14px] text-muted">No people credited as hosts yet.</p> : null}
      </div>
      <div className="flex flex-col gap-3">
        <div><h2 className="flex items-center gap-2 text-[16px] font-extrabold"><Handshake size={18} />Co-host communities</h2><p className="mt-1 text-[14px] text-muted">Invite a verified community for shared event ownership. After senior-leader approval, its coordinators can help manage the event.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row"><input value={community} onChange={(e) => setCommunity(e.target.value)} placeholder="community-slug or page link" aria-label="Community to co-host" className="min-w-0 flex-1 rounded-2xl border-2 border-line bg-raised px-4 py-2.5 text-[15px] outline-none focus:border-green-text" /><Btn size="sm" onClick={() => void invite('community')} disabled={busy === 'community' || !community.trim()}>{busy === 'community' ? 'Inviting…' : 'Invite community'}</Btn></div>
        <ul className="divide-y divide-line">{communities?.map((p) => <li key={p._id} className="flex items-center gap-3 py-2.5"><Avatar name={p.community?.name ?? 'Unknown community'} src={p.community?.logo} size={32} /><span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{p.community?.name ?? 'Unknown community'}</span><span className={`rounded-none px-2 py-0.5 text-[11.5px] font-semibold ${tone(p.status)}`}>{p.status.toLowerCase()}</span><button type="button" onClick={() => void remove('community', p._id)} disabled={Boolean(busy)} aria-label="Remove co-host community" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-mist hover:text-coral-text"><Trash2 size={15} /></button></li>)}</ul>
        {communities?.length === 0 ? <p className="text-[14px] text-muted">No co-host communities yet.</p> : null}
      </div>
      </div>
    </details>
  );
}
