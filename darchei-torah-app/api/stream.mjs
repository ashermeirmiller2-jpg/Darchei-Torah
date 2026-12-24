// Redirects audio requests to the Cloudflare Worker audio cache instead of
// proxying audio bytes through Vercel. Audio bytes flow through the
// Cloudflare chunk cache (free, unmetered), not Vercel (Fast Origin Transfer
// quota); the worker falls back to Render on error and serves 206 byte ranges
// and CORS headers directly. Do not reintroduce proxying or no-store byte
// streaming here.

export const config = { runtime: 'edge' };

const UPSTREAM = 'https://shivti-audio.ashermiller.workers.dev';
const VALID_ID = /^[-A-Za-z0-9_:]{1,180}$/;

export default async function handler(req) {
  const method = req.method;

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, Content-Type',
      },
    });
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');

  if (!id || !VALID_ID.test(id)) {
    return new Response('Invalid recording ID', { status: 400 });
  }

  const target = UPSTREAM + '/stream?id=' + encodeURIComponent(id);

  return new Response(null, {
    status: 307,
    headers: {
      Location: target,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
