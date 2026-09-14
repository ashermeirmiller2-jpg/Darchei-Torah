import type { ListenerRecording } from '@/components/listener-provider';
import { apiUrl } from '@/lib/api';
export { apiUrl } from '@/lib/api';
const fallbackCover = require('@/assets/shiur-covers/fallback.png');

type ApiRecording = { id: string; name: string; title?: string; rabbiName?: string | null; category?: string; description?: string; streamUrl: string; coverUrl?: string | null };
export function toListenerRecording(recording: ApiRecording): ListenerRecording { return { id: recording.id, title: recording.title || recording.name, speaker: recording.rabbiName || 'Darchei Torah', category: recording.category || 'Torah', description: recording.description, source: apiUrl(recording.streamUrl), coverUrl: recording.coverUrl ? apiUrl(recording.coverUrl) : null, coverAsset: fallbackCover }; }
export async function loadListenerRecordings() { const response = await fetch(apiUrl('/api/home')); const payload = await response.json() as { recordings?: ApiRecording[]; error?: string }; if (!response.ok) throw new Error(payload.error || 'Unable to load recordings'); return (payload.recordings || []).map(toListenerRecording); }
