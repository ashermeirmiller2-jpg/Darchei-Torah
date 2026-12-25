const reports = [];
const MAX_REPORTS = 250;

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    res.statusCode = 200;
    res.end(JSON.stringify({ total: reports.length, reports: reports.slice(-50).reverse() }));
    return;
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  try {
    const body = await readJsonBody(req);
    const recordingId = String(body?.recordingId || '').trim().slice(0, 120);
    const title = String(body?.title || '').trim().slice(0, 200);
    const mode = ['transcript', 'written', 'interlinear'].includes(body?.mode) ? body.mode : 'transcript';
    const lang = body?.lang === 'he' ? 'he' : 'en';
    const wrongText = String(body?.wrongText || '').trim().slice(0, 500);
    const suggestedFix = String(body?.suggestedFix || '').trim().slice(0, 500);
    const note = String(body?.note || '').trim().slice(0, 600);

    if (!recordingId || !wrongText) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'Please include what text has the mistake.' }));
      return;
    }

    const entry = {
      id: `tikkun-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: new Date().toISOString(),
      recordingId,
      title,
      mode,
      lang,
      wrongText,
      suggestedFix,
      note,
    };

    reports.push(entry);
    if (reports.length > MAX_REPORTS) reports.shift();

    // Structured log captured permanently in Vercel Runtime Logs for proofreading review.
    console.log('[mistake-report]', JSON.stringify(entry));

    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, id: entry.id }));
  } catch (err) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Unable to save report.' }));
  }
}
