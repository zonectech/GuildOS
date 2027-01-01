import { UserModel } from '../../models/user.model';

export type NamedHostRole = 'CHIEF_HOST' | 'HOST' | 'CO_HOST';
const ORDER: Record<NamedHostRole, number> = { CHIEF_HOST: 0, HOST: 1, CO_HOST: 2 };

/** For the event page: chief host first. A handle links to the profile only while that profile is public (not private or unlisted). */
export async function publicNamedHosts(event: { namedHosts?: { _id?: unknown; role: NamedHostRole; name: string; username: string }[] }) {
  const list = [...(event.namedHosts ?? [])].sort((a, b) => ORDER[a.role] - ORDER[b.role]);
  const handles = list.map((h) => h.username).filter(Boolean);
  const users = handles.length
    ? await UserModel.find({ 'profile.username': { $in: handles }, status: 'ACTIVE', deletedAt: null }).select('profile.username profile.avatar profile.profileVisibility').lean()
    : [];
  const byHandle = new Map(users.map((u: any) => [u.profile?.username, u]));
  return list.map((h) => {
    const u: any = h.username ? byHandle.get(h.username) : null;
    const open = Boolean(u) && (u.profile?.profileVisibility ?? 'PUBLIC') === 'PUBLIC';
    return { id: String(h._id ?? ''), role: h.role, name: h.name, username: open ? h.username : '', avatar: open ? u.profile?.avatar ?? '' : '' };
  });
}
