/** Platform admin tools: the numbers, communities, accounts and the record of admin decisions. Admins only. */
import { api, enc } from './client';

export interface PlatformOverview {
  labels: string[];
  series: { attendance: number[]; events: number[]; memberships: number[]; certificates: number[] };
  totals: { users: number; communities: number; events: number; certificates: number; checkIns: number; activeUsers7d: number; activeUsers30d: number };
}
export const platformOverview = () => api<{ analytics: PlatformOverview }>('/api/admin/analytics/overview?months=6').then((r) => r.analytics);

export interface AdminCommunity { id: string; name: string; slug: string; university: string; category: string; memberCount: number; eventCount: number; suspended: boolean; archiveReason: string; founderName: string; verifiedAt: string | null }
export const adminCommunities = () => api<{ communities: AdminCommunity[] }>('/api/admin/communities/all').then((r) => r.communities);
export const suspendCommunity = (id: string, reason: string) => api(`/api/admin/communities/${enc(id)}/suspend`, { method: 'PATCH', body: JSON.stringify({ reason }) });
export const restoreCommunity = (id: string) => api(`/api/admin/communities/${enc(id)}/restore`, { method: 'PATCH', body: JSON.stringify({}) });

export interface AdminUser { id: string; fullName: string; email: string; username: string; role: string; emailVerified: boolean; blocked: boolean; blockReason: string; deleted: boolean; createdAt: string }
export const adminUsers = (search: string) => api<{ users: { users: AdminUser[]; total: number } }>(`/api/admin/users?search=${encodeURIComponent(search)}`).then((r) => r.users);
export const blockUser = (id: string, reason: string) => api(`/api/admin/users/${enc(id)}/block`, { method: 'PATCH', body: JSON.stringify({ reason }) });
export const unblockUser = (id: string) => api(`/api/admin/users/${enc(id)}/unblock`, { method: 'PATCH', body: JSON.stringify({}) });

export interface AuditEntry { id: string; admin: string; action: string; targetType: string; targetId: string; note?: string; createdAt: string }
export const adminAudit = (page = 1) => api<{ entries: AuditEntry[]; total: number; page: number; pages: number }>(`/api/admin/audit?page=${page}`);

/** Support inbox: help-center questions and site feedback. */
export type SupportItem = {
  id: string; kind: 'QUESTION' | 'FEEDBACK'; topic: string; status: 'OPEN' | 'DONE'; name: string; email: string; signedIn: boolean;
  message: string; page: string; reply: string; repliedAt: string | null; createdAt: string;
};
export type SupportInbox = { items: SupportItem[]; total: number; open: number; pages: number; page: number; votes: { key: string; yes: number; no: number }[] };
export const supportInbox = (status: 'open' | 'done' | 'all', page = 1) => api<SupportInbox>(`/api/admin/support?status=${status}&page=${page}`);
export const replySupport = (id: string, message: string) => api(`/api/admin/support/${enc(id)}/reply`, { method: 'POST', body: JSON.stringify({ message }) });
export const setSupportStatus = (id: string, status: 'OPEN' | 'DONE') => api(`/api/admin/support/${enc(id)}/status`, { method: 'POST', body: JSON.stringify({ status }) });
