const sourceCache = new Map();
const interlinearCache = new Map();
const translateCache = new Map();

const MAX_CACHE = 400;
const CHUNK_SIZE = 28;
const MAX_INTERLINEAR_WORDS = 260;

function cacheSet(map, key, value) {
  if (map.size >= MAX_CACHE) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, value);
}

function decodeHtmlEntities(str) {
  let s = String(str || '');
  // Decode twice to handle double-encoded entities like "&amp;thinsp;" from Sefaria.
  for (let pass = 0; pass < 2; pass++) {
    s = s
      .replace(/&amp;/gi, '&')
      .replace(/&(nbsp|thinsp|ensp|emsp);/gi, ' ')
      .replace(/&(zwnj|zwj|lrm|rlm|shy);/gi, '')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&hellip;/gi, '…')
      .replace(/&rsquo;/gi, '’')
      .replace(/&lsquo;/gi, '‘')
      .replace(/&rdquo;/gi, '”')
      .replace(/&ldquo;/gi, '“')
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
        const code = parseInt(h, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_, n) => {
        const code = Number(n);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      });
  }
  return s;
}

function normalizeHebrewMarks(str) {
  return String(str || '')
    // Replace rare kamatz katan (U+05C7) with standard kamatz (U+05B8) so fallback fonts never show tofu/dotted circles.
    .replace(/\u05c7/g, '\u05b8')
    // Strip cantillation marks (te'amim) that can clutter or break interlinear word tiles.
    .replace(/[\u0591-\u05af]/g, '')
    // Strip invisible BiDi / zero-width control chars.
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
}

function cleanSefariaHtml(raw) {
  if (!raw) return '';
  let s = String(raw);
  // Drop HTML comments and embedded footnote/commentator markers like <i data-commentator="Be'er HaGolah" ...></i>
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<i\b[^>]*\bdata-commentator="[^"]*"[^>]*>[\s\S]*?<\/i>/gi, '');
  s = s.replace(/<sup\b[^>]*class="footnote-marker"[^>]*>[\s\S]*?<\/sup>/gi, '');
  s = s.replace(/<i\b[^>]*class="footnote"[^>]*>[\s\S]*?<\/i>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);
  s = normalizeHebrewMarks(s);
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
    'Given numbered Hebrew/Aramaic words, return ONLY valid JSON: {"items":[{"i":1,"h":"exact word","e":"1-3 word English gloss"}, ...]}. ' +
    'CRITICAL: Echo each exact word verbatim in "h" and translate ONLY THAT SINGLE WORD (plus its attached prefixes like ש/ו/ה/ב/ל/מ) in "e". ' +
    'Never borrow the meaning of the previous or next word. Never skip or merge a word. ' +
    'For citation abbreviations like (ישעיה נה ו), translate each token strictly (e.g. (Isaiah, 55, 6)). Use spaces (not slashes) between English words (e.g. "and accepted", "in what"). For multi-word idioms like אף על פי, give literal/short gloss per word (even, though, that).';

  const chunkResults = await Promise.all(
    chunks.map(async (chunk) => {
      const lines = chunk.words.map((w, idx) => `${idx + 1}. ${w}`).join('\n');
      const user =
        `Source: ${refLabel}\n` +
        (enContext ? `Reference translation (context only — do NOT shift words to match English word order): ${enContext.slice(0, 1200)}\n` : '') +
        `\nTranslate EACH word individually:\n${lines}`;
      const parsed = await callOpenAiJson(system, user, 1400);
      const items = Array.isArray(parsed?.items) ? parsed.items : [];
      const byIndex = new Map();
      const byNormHe = new Map();
      const normHe = (s) => String(s || '').replace(/[\u0591-\u05C7"'.,;:!?()[\]]+/g, '').trim();
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        const idxNum = Number(it.i);
        const gloss = typeof it.e === 'string' ? it.e.trim() : '';
        if (Number.isInteger(idxNum) && idxNum >= 1 && idxNum <= chunk.words.length) {
          byIndex.set(idxNum, { he: String(it.h || ''), en: gloss });
        }
        const nh = normHe(it.h);
        if (nh && !byNormHe.has(nh)) byNormHe.set(nh, gloss);
      }
      return chunk.words.map((word, idx) => {
        const direct = byIndex.get(idx + 1);
        const expectedNorm = normHe(word);
        let en = '';
        if (direct && (!direct.he || normHe(direct.he) === expectedNorm)) {
          en = direct.en;
        } else if (byNormHe.has(expectedNorm)) {
          en = byNormHe.get(expectedNorm);
        } else if (direct) {
          en = direct.en;
        }
        const cleanEn = en.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
        const isPurePunct = !/[\p{L}\p{N}]/u.test(word);
        return { he: word, en: isPurePunct ? '' : cleanEn };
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
