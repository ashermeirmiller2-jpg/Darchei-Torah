import { Readable } from 'node:stream';

import { getRecordingFile, streamRecordingFile } from '@/lib/server/google-drive';

type RouteContext = {
  params: { id: string };
};

function parseRange(value: string | null, size: number) {
  if (!value?.startsWith('bytes=') || !Number.isFinite(size) || size <= 0) {
    return null;
  }

  const [startValue, endValue] = value.slice(6).split('-', 2);
  const start = startValue ? Number(startValue) : size - Number(endValue);
  const end = endValue ? Number(endValue) : size - 1;

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= size) {
    return null;
  }

  return {
    start,
    end: Math.min(end, size - 1),
  };
}

export async function GET(request: Request, context?: RouteContext) {
  const pathId = new URL(request.url).pathname.split('/').filter(Boolean).pop();
  const fileId = context?.params?.id ?? pathId;

  if (!fileId || !/^[A-Za-z0-9_-]+$/.test(fileId)) {
    return Response.json({ error: 'Invalid recording ID' }, { status: 400 });
  }

  try {
    const file = await getRecordingFile(fileId);
    const size = file.size ? Number(file.size) : null;
    const requestedRange = request.headers.get('range');
    const range = size ? parseRange(requestedRange, size) : null;

    if (requestedRange && size && !range) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` },
      });
    }

    const rangeHeader = range ? `bytes=${range.start}-${range.end}` : undefined;
    const response = await streamRecordingFile(fileId, rangeHeader);
    const body = Readable.toWeb(response.data as Readable) as ReadableStream<Uint8Array>;
    const contentLength = response.headers['content-length'] ?? (range ? range.end - range.start + 1 : size);
    const headers = new Headers({
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': `inline; filename="${encodeURIComponent(file.name!)}"`,
      'Content-Type': file.mimeType!,
    });

    if (contentLength) {
      headers.set('Content-Length', String(contentLength));
    }

    if (range) {
      headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    }

    return new Response(body, { status: range ? 206 : 200, headers });
  } catch (error) {
    console.error('Unable to stream Drive recording', error);
    return Response.json({ error: 'Unable to stream recording' }, { status: 404 });
  }
}