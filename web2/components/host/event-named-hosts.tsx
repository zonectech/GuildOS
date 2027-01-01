'use client';
import { useCallback, useEffect, useState } from 'react';
import { Crown, Trash2 } from 'lucide-react';
import { addNamedHost, removeNamedHost, NAMED_HOST_LABEL, type NamedHostRole } from '@/lib/api/host';
import { getEvent } from '@/lib/api/events';
import type { EventDetail } from '@/lib/api/types';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

const field = 'min-w-0 rounded-2xl border-2 border-line bg-raised px-4 py-2.5 text-[15px] outline-none focus:border-green-text';
const ROLES: NamedHostRole[] = ['CHIEF_HOST', 'HOST', 'CO_HOST'];

/** "Hosts": chief host, host and co-host, typed in by hand. Optional. A Kintriva handle links their profile. */
export function EventNamedHosts({ eventId, slug }: { eventId: string; slug: string }) {
  const toast = useToast();
  const [list, setList] = useState<EventDetail['namedHosts'] | null>(null);
  const [role, setRole] = useState<NamedHostRole>('CHIEF_HOST');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => getEvent(slug).then((d) => setList(d.namedHosts)), [slug]);
  useEffect(() => { load().catch(() => setList([])); }, [load]);

  async function add() {
    const username = handle.trim().replace(/^@/, '');
    if (name.trim().length < 2 && !username) { toast('Add the host’s name'); return; }
    setBusy('add');
    try {
      await addNamedHost(eventId, { role, name: name.trim(), username });
      setName(''); setHandle(''); await load(); toast(`${NAMED_HOST_LABEL[role]} added`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to add the host'); }
    finally { setBusy(''); }
  }
  async function remove(id: string) {
    setBusy(id);
    try { await removeNamedHost(eventId, id); await load(); toast('Removed'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to remove'); }
    finally { setBusy(''); }
  }

  return (
    <details className="group rounded-none border-2 border-line bg-surface open:p-5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 font-extrabold open:px-0 open:py-0">
        <span className="grid size-9 place-items-center rounded-full bg-tint text-green-text"><Crown size={17} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px]">Hosts</span><small className="block text-[12.5px] font-normal text-muted">{list?.length ?? 0} on the event page · chief host, host, co-host (optional)</small></span>
        <span className="text-[14px] font-semibold text-green-text group-open:hidden">Manage</span>
      </summary>
      <div className="mt-5 flex flex-col gap-4">
        <p className="text-[14px] text-muted">Name the people hosting, if your event has them. They show under “Hosted by” on the event page. If they’re on Kintriva, add their handle so their name links to their profile. This doesn’t give them access to manage the event.</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Host role">
          {ROLES.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r)}
              className={`border-2 px-3 py-1.5 text-[14px] font-semibold ${role === r ? 'border-green-text bg-tint text-ink' : 'border-line text-muted hover:text-ink'}`}>{NAMED_HOST_LABEL[r]}</button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Full name" aria-label="Host name" />
          <input className={field} value={handle} maxLength={41} onChange={(e) => setHandle(e.target.value)} placeholder="Kintriva handle (optional), e.g. @ada" aria-label="Kintriva handle" autoCapitalize="none" />
        </div>
        <Btn size="sm" className="self-start" disabled={busy === 'add'} onClick={() => void add()}>{busy === 'add' ? 'Adding…' : `Add ${NAMED_HOST_LABEL[role].toLowerCase()}`}</Btn>
        <ul className="divide-y divide-line">
          {list?.map((h) => (
            <li key={h.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={h.name} src={h.avatar || undefined} size={36} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{h.name}</span><small className="block truncate text-[13px] text-muted">{[NAMED_HOST_LABEL[h.role], h.username ? `@${h.username}` : 'not linked to a profile'].join(' · ')}</small></span>
              <button type="button" aria-label={`Remove ${h.name}`} disabled={busy === h.id} onClick={() => void remove(h.id)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-mist hover:text-ink"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
        {list?.length === 0 ? <p className="text-[14px] text-muted">No hosts listed. That’s fine: the community shows as the host.</p> : null}
      </div>
    </details>
  );
}
