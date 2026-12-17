const productionApiUrl = 'https://darchei-torah.onrender.com';

export const apiBaseUrl = (process.env.EXPO_PUBLIC_API_URL || productionApiUrl).replace(/\/$/, '');

function shouldUseSameOriginProxy(path: string) {
  if (process.env.EXPO_PUBLIC_API_URL) return false;
  if (typeof window === 'undefined' || !window.location?.hostname) return false;
  const host = window.location.hostname;
  if (!host.endsWith('.vercel.app') && host !== 'shivtitorah.com' && host !== 'www.shivtitorah.com') return false;
  // Audio streaming/downloads and admin endpoints talk directly to the origin backend
  // to preserve 206 byte-range streaming and avoid 4.5MB serverless payload limits.
  if (path.startsWith('/api/admin')) return false;
  if (/^\/api\/recordings\/[^/]+(?:\/download)?(?:\?|$)/.test(path) && !path.startsWith('/api/recordings/folder/')) return false;
  return path.startsWith('/api/');
}

export const apiUrl = (path: string) => {
  if (/^https?:\/\//i.test(path)) return path;
  if (shouldUseSameOriginProxy(path)) return path;
  return `${apiBaseUrl}${path}`;
};