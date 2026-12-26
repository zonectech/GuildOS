import { api, enc } from './client';

export type MemoryAudience = 'PUBLIC' | 'ATTENDEES';

export interface Memory {
  id: string;
  image: string;
  caption: string;
  audience: MemoryAudience;
  fromHost: boolean;
  hidden: boolean;
  mine: boolean;
  createdAt: string;
  by: { id: string; name: string; username: string; avatar: string };
}

export interface Album {
  total: number;
  people: number;
  memories: Memory[];
  nextOffset: number | null;
  viewer: { canAdd: boolean; isHost: boolean; attended: boolean; added: number; remaining: number; closedReason: string };
}

export const eventAlbum = (eventId: string, offset = 0, limit = 30) =>
  api<Album>(`/api/events/${enc(eventId)}/memories?offset=${offset}&limit=${limit}`);

export function addToAlbum(eventId: string, files: Blob[], caption: string, audience: MemoryAudience) {
  const form = new FormData();
  files.forEach((f, i) => form.append('photos', f, `photo-${i + 1}.jpg`));
  form.append('caption', caption);
  form.append('audience', audience);
  return api<{ added: number; remaining: number }>(`/api/events/${enc(eventId)}/memories`, { method: 'POST', body: form });
}

export const deleteMemory = (id: string) => api<{ deleted: boolean }>(`/api/events/memories/${enc(id)}`, { method: 'DELETE' });
export const hideMemory = (id: string, hidden: boolean) =>
  api<{ hidden: boolean }>(`/api/events/memories/${enc(id)}/hidden`, { method: 'PATCH', body: JSON.stringify({ hidden }) });
export const reportMemory = (id: string) => api<{ reported: boolean; hidden: boolean }>(`/api/events/memories/${enc(id)}/report`, { method: 'POST' });

export interface OnThisDayItem {
  eventId: string;
  title: string;
  slug: string;
  startDate: string | null;
  yearsAgo: number;
  communityName: string;
  communitySlug: string;
  photos: string[];
  photosAreMine: boolean;
  myPhotoCount: number;
  certificate: { serial: string; type: string } | null;
}

export const onThisDay = () => api<{ items: OnThisDayItem[]; enabled: boolean }>('/api/profile/me/on-this-day');
export const setOnThisDayAlerts = (enabled: boolean) =>
  api<{ enabled: boolean }>('/api/profile/me/on-this-day', { method: 'PATCH', body: JSON.stringify({ enabled }) });
