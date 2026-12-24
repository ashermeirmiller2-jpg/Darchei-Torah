// Redirects audio requests directly to the upstream backend instead of proxying
// audio bytes through Vercel. Audio bytes must not flow through Vercel (Fast
// Origin Transfer quota); upstream serves 206 byte ranges and CORS headers
// directly. Do not reintroduce proxying or no-store byte streaming here.

export const config = { runtime: 'edge' };

const UPSTREAM = 'https://darchei-torah.onrender.com';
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

  const target = UPSTREAM + '/api/recordings/' + encodeURIComponent(id);

  return new Response(null, {
    status: 307,
    headers: {
      Location: target,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
