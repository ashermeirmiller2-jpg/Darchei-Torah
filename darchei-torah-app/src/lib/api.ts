const productionApiUrl = 'https://darchei-torah.onrender.com';
export const audioWorkerUrl = 'https://shivti-audio.ashermiller.workers.dev';

export const apiBaseUrl = (process.env.EXPO_PUBLIC_API_URL || productionApiUrl).replace(/\/$/, '');

function isVercelWebHost() {
  if (process.env.EXPO_PUBLIC_API_URL) return false;
  if (typeof window === 'undefined' || !window.location?.hostname) return false;
  const host = window.location.hostname;
  return host.endsWith('.vercel.app') || host === 'shivtitorah.com' || host === 'www.shivtitorah.com';
}

function shouldUseSameOriginProxy(path: string) {
  if (!isVercelWebHost()) return false;
  // Admin endpoints talk directly to the origin backend.
  if (path.startsWith('/api/admin')) return false;
  if (/^\/api\/recordings\/[^/]+(?:\/download)?(?:\?|$)/.test(path) && !path.startsWith('/api/recordings/folder/')) return false;
  return path.startsWith('/api/');
}

const LOCAL_RABBI_PHOTO_IDS = new Set([
  '1eC461XJ7SLfBh3-9l7fBr6eJO1BCUVrw',
  '1RUdVkhTp-0rd7zLckCoOPJ9zRGM3HkER',
  '1jZ1I_CLH9XoHTYWpRNY-vDWntPsDgFWt',
  '1QxBBOurQdTPUZH2YeW9bbypf2rP_06vc',
  '1AtA-Pol_lcI_rObUeB1u-dYYgSW4fiwh',
  'torahanytime-rabbi-657',
  '1pXvygqjWTD8hY-9FB7U_ojfYpEPsJ9NG',
  '1eNV9MeCyZWejPiBR07dxbnqhHea6fsT7',
  '1TpJt2G7KeTjLnJelL2LFIcH-h3BOl24E',
  'torahanytime-rabbi-414',
  '1DPfXYcmfPh8G6MlJw1WStFaucMaCiwrf',
  '1vuGEc3G2kGxEUaWeZyhBXQAHiEKlqDYo',
]);

const EXTERNAL_RABBI_PHOTO_MAP: Record<string, string> = {
  'https://files.torahanytime.com/flash/speakers/r-yitzchak-breitowitz_photo_5041f0c04f4364ff2876a9ec5d383a6a':
    '/rabbi-photos/torahanytime-rabbi-414.webp',
};

export const fastPhotoUrl = (path?: string | null): string | null => {
  if (!path) return null;
  if (typeof window === 'undefined') return path;
  const directMapped = EXTERNAL_RABBI_PHOTO_MAP[path];
  if (directMapped) return directMapped;
  const rabbiPhotoMatch = /^\/api\/rabbis\/([^/?]+)\/photo(?:\?.*)?$/.exec(path);
  if (rabbiPhotoMatch) {
    const id = decodeURIComponent(rabbiPhotoMatch[1]);
    if (LOCAL_RABBI_PHOTO_IDS.has(id)) return `/rabbi-photos/${id}.webp`;
  }
  return null;
};

export const apiUrl = (path: string) => {
  const localPhoto = fastPhotoUrl(path);
  if (localPhoto) return localPhoto;
  if (/^https?:\/\//i.test(path)) return path;
  if (isVercelWebHost()) {
    const streamMatch = /^\/api\/recordings\/([^/?]+)$/.exec(path);
    if (streamMatch && streamMatch[1] !== 'folder') {
      // Go straight to Cloudflare Worker audio cache (free, unmetered) — skips
      // the Vercel 307 redirect hop and keeps all audio bytes off Vercel.
      return `${audioWorkerUrl}/stream?id=${encodeURIComponent(decodeURIComponent(streamMatch[1]))}`;
    }
  }
  if (shouldUseSameOriginProxy(path)) return path;
  return `${apiBaseUrl}${path}`;
};