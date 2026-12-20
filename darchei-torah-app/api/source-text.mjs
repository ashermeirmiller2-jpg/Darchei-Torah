const sourceCache = new Map();
const interlinearCache = new Map();
const translateCache = new Map();

const MAX_CACHE = 400;
const CHUNK_SIZE = 65;
const MAX_INTERLINEAR_WORDS = 260;

function cacheSet(map, key, value) {
  if (map.size >= MAX_CACHE) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, value);
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function cleanSefariaHtml(raw) {
  if (!raw) return '';
  let s = String(raw);
  // Drop embedded footnote/commentator markers like <i data-commentator="Be'er HaGolah" ...></i>
  s = s.replace(/<i\b[^>]*\bdata-commentator="[^"]*"[^>]*>[\s\S]*?<\/i>/gi, '');
  s = s.replace(/<sup\b[^>]*class="footnote-marker"[^>]*>[\s\S]*?<\/sup>/gi, '');
  s = s.replace(/<i\b[^>]*class="footnote"[^>]*>[\s\S]*?<\/i>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);
  s = s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return s;
}

function flattenTextField(val) {
  if (!val) return [];
  if (typeof val === 'string') return [val];
  if (!Array.isArray(val)) return [];
  const out = [];
  for (const item of val) {
    if (typeof item === 'string') out.push(item);
    else if (Array.isArray(item)) {
      for (const sub of flattenTextField(item)) out.push(sub);
    }
  }
  return out;
}

function sefariaUrlForRef(ref) {
  return 'https://www.sefaria.org/' + String(ref || '').trim().replace(/\s+/g, '_');
}

function sanitizeRef(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 200) return null;
  if (/[<>\\]/.test(s)) return null;
  return s;
}

async function fetchSefariaSource(ref) {
  const key = ref.toLowerCase();
  if (sourceCache.has(key)) return sourceCache.get(key);

  const apiUrl = `https://www.sefaria.org/api/texts/${encodeURIComponent(ref)}?context=0`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(apiUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ShivtiStudyReader/1.0 (+https://shivti3.vercel.app)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Sefaria returned HTTP ${res.status}`);
    }
    const data = await res.json();
    const heRaw = flattenTextField(data.he);
    const enRaw = flattenTextField(data.text);
    const maxLen = Math.max(heRaw.length, enRaw.length);

    const segments = [];
    for (let i = 0; i < maxLen; i++) {
      const he = cleanSefariaHtml(heRaw[i] || '');
      const en = cleanSefariaHtml(enRaw[i] || '');
      if (!he && !en) continue;
      segments.push({ index: segments.length, he, en });
    }

    const canonicalRef = String(data.ref || ref).trim();
    const result = {
      ref: canonicalRef,
      heRef: data.heRef ? String(data.heRef) : '',
      url: sefariaUrlForRef(canonicalRef),
      book: data.book ? String(data.book) : '',
      heTitle: data.heTitle ? String(data.heTitle) : '',
      categories: Array.isArray(data.categories) ? data.categories.map(String) : [],
      heVersionTitle: data.heVersionTitle ? String(data.heVersionTitle) : '',
      enVersionTitle: data.versionTitle ? String(data.versionTitle) : '',
      hasHebrew: segments.some((s) => Boolean(s.he)),
      hasOfficialEnglish: segments.some((s) => Boolean(s.en)),
      segmentCount: segments.length,
      segments,
    };

    cacheSet(sourceCache, key, result);
    if (canonicalRef.toLowerCase() !== key) {
      cacheSet(sourceCache, canonicalRef.toLowerCase(), result);
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiJson(system, user, maxTokens = 900) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY is not configured');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Translation service error (${res.status}): ${txt.slice(0, 120)}`);
    }
    const json = await res.json();
    const content = json.choices?.[0]?.message?.content || '{}';
    return JSON.parse(content);
  } finally {
    clearTimeout(timer);
  }
}

async function translateSegmentToEnglish(he, refLabel) {
  const system =
    'You are an accurate Torah/Talmud translator. Translate the given Hebrew/Aramaic primary source passage into clear, faithful, fluent English (ArtScroll/Sefaria tone). Return ONLY JSON: {"en":"..."}.';
  const parsed = await callOpenAiJson(system, `Source: ${refLabel}\n\nHebrew/Aramaic:\n${he.slice(0, 5000)}`, 1000);
  return String(parsed.en || '').trim();
}

async function generateInterlinearPairs(he, enContext, refLabel) {
  const allTokens = String(he || '')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (!allTokens.length) {
    return { pairs: [], truncated: false };
  }

  const truncated = allTokens.length > MAX_INTERLINEAR_WORDS;
  const tokens = truncated ? allTokens.slice(0, MAX_INTERLINEAR_WORDS) : allTokens;

  const chunks = [];
  for (let i = 0; i < tokens.length; i += CHUNK_SIZE) {
    chunks.push({ offset: i, words: tokens.slice(i, i + CHUNK_SIZE) });
  }

  const system =
    'You produce ArtScroll-style word-by-word interlinear English glosses for Hebrew/Aramaic Torah texts. ' +
    'For each numbered line "N: WORD", return its concise 1-3 word English meaning in context (including prefixes like that/and/the/in/to/from when attached) in a JSON object {"1":"...","2":"...",...} using the exact string numbers as keys. ' +
    'Never skip, merge, or shift a number. Keep punctuation markers or lone symbols as "". For Talmudic/Rabbinic abbreviations (e.g. ת"ר, ר"ל, אע"פ), give the clear English phrase.';

  const chunkResults = await Promise.all(
    chunks.map(async (chunk) => {
      const lines = chunk.words.map((w, idx) => `${idx + 1}: ${w}`).join('\n');
      const user =
        `Source: ${refLabel}\n` +
        (enContext ? `English context (for accuracy only): ${enContext.slice(0, 1200)}\n` : '') +
        `\nWords:\n${lines}`;
      const glossMap = await callOpenAiJson(system, user, 1200);
      return chunk.words.map((word, idx) => {
        const rawGloss = glossMap?.[String(idx + 1)];
        return {
          he: word,
          en: typeof rawGloss === 'string' ? rawGloss.trim() : '',
        };
      });
    })
  );

  return { pairs: chunkResults.flat(), truncated };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const url = new URL(req.url || '/', 'http://localhost');
  const rawRef = url.searchParams.get('ref') || '';
  const mode = url.searchParams.get('mode') || 'text';
  const segParam = url.searchParams.get('seg');

  const ref = sanitizeRef(rawRef);
  if (!ref) {
    res.status(400).json({ error: 'Missing or invalid ref parameter' });
    return;
  }

  try {
    const source = await fetchSefariaSource(ref);

    if (!source.segmentCount) {
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      res.status(404).json({
        error: 'Sefaria did not return text for this exact citation.',
        ref: source.ref,
        heRef: source.heRef,
        url: source.url,
      });
      return;
    }

    if (mode === 'text') {
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      res.status(200).json(source);
      return;
    }

    const segIndex = Number.isInteger(Number(segParam)) ? Number(segParam) : 0;
    const segment = source.segments[segIndex];
    if (!segment) {
      res.status(404).json({ error: 'Segment not found' });
      return;
    }

    if (mode === 'translate') {
      const cacheKey = `${source.ref.toLowerCase()}:${segIndex}`;
      if (segment.en) {
        res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
        res.status(200).json({ ref: source.ref, seg: segIndex, en: segment.en, enSource: 'sefaria' });
        return;
      }
      if (translateCache.has(cacheKey)) {
        res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
        res.status(200).json(translateCache.get(cacheKey));
        return;
      }
      const en = await translateSegmentToEnglish(segment.he, source.ref);
      const payload = { ref: source.ref, seg: segIndex, en, enSource: 'ai' };
      cacheSet(translateCache, cacheKey, payload);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      res.status(200).json(payload);
      return;
    }

    if (mode === 'interlinear') {
      const cacheKey = `${source.ref.toLowerCase()}:${segIndex}`;
      if (interlinearCache.has(cacheKey)) {
        res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
        res.status(200).json(interlinearCache.get(cacheKey));
        return;
      }

      if (!segment.he) {
        res.status(200).json({
          ref: source.ref,
          seg: segIndex,
          pairs: [],
          fullEn: segment.en,
          fullEnSource: segment.en ? 'sefaria' : 'none',
          aiGenerated: false,
          truncated: false,
        });
        return;
      }

      const [pairsResult, aiEn] = await Promise.all([
        generateInterlinearPairs(segment.he, segment.en, source.ref),
        segment.en ? Promise.resolve(segment.en) : translateSegmentToEnglish(segment.he, source.ref).catch(() => ''),
      ]);

      const payload = {
        ref: source.ref,
        seg: segIndex,
        pairs: pairsResult.pairs,
        fullEn: segment.en || aiEn,
        fullEnSource: segment.en ? 'sefaria' : aiEn ? 'ai' : 'none',
        aiGenerated: true,
        truncated: pairsResult.truncated,
      };
      cacheSet(interlinearCache, cacheKey, payload);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      res.status(200).json(payload);
      return;
    }

    res.status(400).json({ error: 'Invalid mode parameter' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load source';
    res.status(502).json({ error: message, ref, url: sefariaUrlForRef(ref) });
  }
}
