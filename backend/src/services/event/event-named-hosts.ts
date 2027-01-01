import mongoose from 'mongoose';
import { EventModel } from '../../models/event.model';
import { UserModel } from '../../models/user.model';
import { requireEditableEvent } from './event-core.service';

import type { NamedHostRole } from './event-named-hosts-public';
export type { NamedHostRole };
const ROLES: NamedHostRole[] = ['CHIEF_HOST', 'HOST', 'CO_HOST'];
const MAX = 12;
const cleanHandle = (v: unknown) => String(v ?? '').trim().replace(/^@/, '').toLowerCase();

/** Add a host by hand. A handle is optional; when given it must belong to a Kintriva account. */
export async function addNamedHost(eventId: string, actorId: string, input: { role?: string; name?: string; username?: string }) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) throw new Error('Event not found');
  const event = await requireEditableEvent(eventId, actorId);
  const role = (ROLES.includes(input.role as NamedHostRole) ? input.role : 'HOST') as NamedHostRole;
  const username = cleanHandle(input.username);
  let name = String(input.name ?? '').trim().slice(0, 80);
  if (username) {
    if (!/^[a-z0-9_.-]{2,40}$/.test(username)) throw new Error('That handle doesn’t look right. Leave it empty if they aren’t on Kintriva.');
    const user = await UserModel.findOne({ 'profile.username': username, status: 'ACTIVE', deletedAt: null }).select('fullName').lean();
    if (!user) throw new Error(`No one on Kintriva has the handle @${username}. Check it, or leave it empty.`);
    if (!name) name = user.fullName ?? '';
  }
  if (name.length < 2) throw new Error('Add the host’s name');
  const doc = await EventModel.findById(event._id);
  if (!doc) throw new Error('Event not found');
  if ((doc.namedHosts ?? []).length >= MAX) throw new Error(`An event can list up to ${MAX} hosts`);
  doc.namedHosts.push({ role, name, username });
  await doc.save();
  return { host: doc.namedHosts[doc.namedHosts.length - 1] };
}

export async function removeNamedHost(eventId: string, hostId: string, actorId: string) {
  if (!mongoose.Types.ObjectId.isValid(eventId) || !mongoose.Types.ObjectId.isValid(hostId)) throw new Error('Host not found');
  await requireEditableEvent(eventId, actorId);
  const res = await EventModel.updateOne({ _id: eventId }, { $pull: { namedHosts: { _id: new mongoose.Types.ObjectId(hostId) } } });
  if (!res.modifiedCount) throw new Error('Host not found');
  return { removed: true };
}

export { publicNamedHosts } from './event-named-hosts-public';
