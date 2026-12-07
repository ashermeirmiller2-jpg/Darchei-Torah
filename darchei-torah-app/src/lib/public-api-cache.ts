import { apiUrl } from '@/lib/api';

type CacheEntry = { expiresAt: number; value: unknown };

const responseCache = new Map<string, CacheEntry>();
let cacheGeneration = 0;
const pendingRequests = new Map<string, Promise<unknown>>();

export function invalidatePublicCache() {
  cacheGeneration++;
  responseCache.clear();
  pendingRequests.clear();
}

export function getCachedPublicJson<T>(path: string, allowStale = false): T | undefined {
  const entry = responseCache.get(apiUrl(path));
  return entry && (allowStale || entry.expiresAt > Date.now()) ? entry.value as T : undefined;
}

function cacheResponse(path: string, value: unknown, ttlMs: number) {
  const url = apiUrl(path);
  responseCache.delete(url);
  responseCache.set(url, { value, expiresAt: Date.now() + ttlMs });
  while (responseCache.size > 100) responseCache.delete(responseCache.keys().next().value!);
}

function cacheRelatedData(path: string, value: unknown, ttlMs: number) {
  const payload = value as { rabbis?: Array<{ id: string; enabled?: boolean }> };
  if (!['/api/home', '/api/home?summary=1', '/api/rabbis'].includes(path) || !Array.isArray(payload.rabbis)) return;
  const rabbis = payload.rabbis.filter((rabbi) => rabbi.enabled !== false);
  // Reuse the complete directory and profile metadata already delivered by home.
  if (path !== '/api/rabbis') cacheResponse('/api/rabbis', { rabbis }, ttlMs);
  for (const rabbi of rabbis) cacheResponse(`/api/rabbis/${encodeURIComponent(rabbi.id)}?summary=1`, { rabbi }, ttlMs);
}

export async function fetchPublicJson<T>(path: string, ttlMs = 60_000): Promise<T> {
  const url = apiUrl(path);
  const cached = responseCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;

  const pending = pendingRequests.get(url);
  if (pending) return pending as Promise<T>;

  const generation = cacheGeneration;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const fetchResponse = async (): Promise<T> => {
    // The public API can briefly return a Render gateway failure during a
    // restart. Share a single bounded retry across callers of the same URL.
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, { signal: controller.signal });
      if (attempt === 0 && [502, 503, 504].includes(response.status) && !controller.signal.aborted) {
        void response.body?.cancel?.().catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (!controller.signal.aborted) continue;
      }
      if (!response.ok) {
        let message = 'Unable to load public data';
        try {
          const value = await response.json() as { error?: string };
          if (typeof value?.error === 'string') message = value.error;
        } catch { /* Render may return an HTML error page instead of JSON. */ }
        throw new Error(message);
      }
      return await response.json() as T;
    }
  };
  const request = fetchResponse()
    .then((value) => {
      if (generation === cacheGeneration) {
        cacheResponse(path, value, ttlMs);
        cacheRelatedData(path, value, ttlMs);
      }
      return value;
    })
    .finally(() => {
      clearTimeout(timeout);
      if (pendingRequests.get(url) === request) pendingRequests.delete(url);
    });

  pendingRequests.set(url, request);
  return request;
}
