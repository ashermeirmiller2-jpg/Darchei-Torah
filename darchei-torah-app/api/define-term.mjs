const termCache = new Map();
const MAX_CACHE = 500;

const BUILTIN_GLOSSARY = {
  kasha: { term: 'קושיא (kasha)', meaning: 'A strong difficulty, contradiction, or question raised against a Torah text or opinion.', literal: 'Difficulty / hardness', lang: 'Aramaic' },
  'קושיא': { term: 'קושיא (kasha)', meaning: 'A strong difficulty, contradiction, or question raised against a Torah text or opinion.', literal: 'Difficulty / hardness', lang: 'Aramaic' },
  'קשיא': { term: 'קשיא (kasha)', meaning: 'A strong difficulty, contradiction, or question raised against a Torah text or opinion.', literal: 'Difficulty / hardness', lang: 'Aramaic' },
  teretz: { term: 'תירוץ (teretz)', meaning: 'An answer or resolution to a Torah difficulty (kasha).', literal: 'Straightening / resolving', lang: 'Aramaic' },
  'תירוץ': { term: 'תירוץ (teretz)', meaning: 'An answer or resolution to a Torah difficulty (kasha).', literal: 'Straightening / resolving', lang: 'Aramaic' },
  sugya: { term: 'סוגיא (sugya)', meaning: 'A self-contained Talmudic topic, discussion, or logical unit spanning one or more pages.', literal: 'Walking / path of discussion', lang: 'Aramaic' },
  'סוגיא': { term: 'סוגיא (sugya)', meaning: 'A self-contained Talmudic topic, discussion, or logical unit spanning one or more pages.', literal: 'Walking / path of discussion', lang: 'Aramaic' },
  sevara: { term: 'סברא (sevara)', meaning: 'A logical principle or reasoned argument derived through sound Torah intuition rather than directly from a verse.', literal: 'Reason / logical thought', lang: 'Aramaic' },
  'סברא': { term: 'סברא (sevara)', meaning: 'A logical principle or reasoned argument derived through sound Torah intuition rather than directly from a verse.', literal: 'Reason / logical thought', lang: 'Aramaic' },
  pshat: { term: 'פשט (pshat)', meaning: 'The straightforward, plain meaning or explanation of a verse or Gemara passage.', literal: 'Simple / stretched out', lang: 'Hebrew/Aramaic' },
  'פשט': { term: 'פשט (pshat)', meaning: 'The straightforward, plain meaning or explanation of a verse or Gemara passage.', literal: 'Simple / stretched out', lang: 'Hebrew/Aramaic' },
  lomdus: { term: 'למדנות (lomdus)', meaning: 'Deep analytical, conceptual Torah reasoning — often identifying underlying legal mechanisms and fine distinctions.', literal: 'Scholarship / depth', lang: 'Yeshivish' },
  'nafka mina': { term: 'נפקא מינה (nafka mina)', meaning: 'The practical legal or conceptual difference that emerges between two opinions or explanations.', literal: 'What goes out from it', lang: 'Aramaic' },
  migo: { term: 'מיגו (migo)', meaning: 'A Talmudic principle believing someone’s claim because they could have made an even stronger, more advantageous claim instead.', literal: 'Since / because', lang: 'Aramaic' },
  'מיגו': { term: 'מיגו (migo)', meaning: 'A Talmudic principle believing someone’s claim because they could have made an even stronger, more advantageous claim instead.', literal: 'Since / because', lang: 'Aramaic' },
  menalan: { term: 'מנלן (mena lan)', meaning: 'A common Gemara question asking: "From where do we know this?" (i.e., what is the Biblical or legal source?).', literal: 'From where to us?', lang: 'Aramaic' },
  'מנלן': { term: 'מנלן (mena lan)', meaning: 'A common Gemara question asking: "From where do we know this?" (i.e., what is the Biblical or legal source?).', literal: 'From where to us?', lang: 'Aramaic' },
  chazaka: { term: 'חזקה (chazaka)', meaning: 'A legal presumption (either maintaining the status quo until proven otherwise, or relying on consistent human behavior).', literal: 'Holding / strength', lang: 'Hebrew/Aramaic' },
  'חזקה': { term: 'חזקה (chazaka)', meaning: 'A legal presumption (either maintaining the status quo until proven otherwise, or relying on consistent human behavior).', literal: 'Holding / strength', lang: 'Hebrew/Aramaic' },
  machlokes: { term: 'מחלוקת (machlokes)', meaning: 'A dispute or disagreement between Torah authorities (e.g., Tannaim, Amoraim, Rishonim).', literal: 'Division', lang: 'Hebrew' },
  'מחלוקת': { term: 'מחלוקת (machlokes)', meaning: 'A dispute or disagreement between Torah authorities (e.g., Tannaim, Amoraim, Rishonim).', literal: 'Division', lang: 'Hebrew' },
  maskana: { term: 'מסקנא (maskana)', meaning: 'The final conclusion of a Talmudic discussion after all questions and back-and-forth are resolved.', literal: 'What rises / comes up', lang: 'Aramaic' },
  kinyan: { term: 'קניין (kinyan)', meaning: 'A formal halachic act of acquisition or legal transaction (e.g., transferring ownership or effecting kiddushin).', literal: 'Acquisition', lang: 'Hebrew' },
  'קניין': { term: 'קניין (kinyan)', meaning: 'A formal halachic act of acquisition or legal transaction (e.g., transferring ownership or effecting kiddushin).', literal: 'Acquisition', lang: 'Hebrew' },
  'קנין': { term: 'קניין (kinyan)', meaning: 'A formal halachic act of acquisition or legal transaction (e.g., transferring ownership or effecting kiddushin).', literal: 'Acquisition', lang: 'Hebrew' },
  fregt: { term: 'פרעגט (fregt)', meaning: 'Yiddish/Yeshivish for "asks" — typically introducing a question posed by a commentator (e.g., "Fregt Rashi").', literal: 'Asks', lang: 'Yiddish/Yeshivish' },
  zagt: { term: 'זאגט (zagt)', meaning: 'Yiddish/Yeshivish for "says" — introducing an answer or statement (e.g., "Zagt der Rambam").', literal: 'Says', lang: 'Yiddish/Yeshivish' },
  ganze: { term: 'גאנצע (ganze)', meaning: 'Yiddish/Yeshivish for "whole" or "entire" (e.g., "a ganze sugya" = a full, major topic).', literal: 'Whole / entire', lang: 'Yiddish/Yeshivish' },
  bitachon: { term: 'ביטחון (bitachon)', meaning: 'Active trust and reliance on Hashem — living with calm confidence that He guides everything for the best.', literal: 'Trust / security', lang: 'Hebrew' },
  emunah: { term: 'אמונה (emunah)', meaning: 'Deep, steady belief and faithfulness in Hashem’s reality, providence, and Torah.', literal: 'Faithfulness / belief', lang: 'Hebrew' },
  mehalech: { term: 'מהלך (mehalech)', meaning: 'An overarching approach, line of reasoning, or structured path through a sugya or topic.', literal: 'Walk / path', lang: 'Hebrew' },
  shmuz: { term: 'שמועס (shmuz)', meaning: 'An inspiring Torah/mussar talk delivered in yeshiva, focusing on character growth and avodas Hashem.', literal: 'Conversation / talk', lang: 'Yiddish/Yeshivish' },
  chavrusa: { term: 'חברותא (chavrusa)', meaning: 'A study partner (or the paired method of learning Gemara aloud together, debating and questioning).', literal: 'Friendship / companionship', lang: 'Aramaic' },
  doraisa: { term: 'דאורייתא (d’oraisa)', meaning: 'A mitzvah or law originating directly from the Written Torah (Biblical level).', literal: 'Of the Torah', lang: 'Aramaic' },
  drabbanan: { term: 'דרבנן (d’rabbanan)', meaning: 'A law or enactment instituted by the Sages (Rabbinic level).', literal: 'Of the Rabbis', lang: 'Aramaic' },
  mashal: { term: 'משל (mashal)', meaning: 'A parable or analogy used to make a deeper Torah idea easier to grasp.', literal: 'Parable / likeness', lang: 'Hebrew' },
};

function normWord(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\u0591-\u05c7]/g, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .toLowerCase();
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');

  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const rawWord = (reqUrl.searchParams.get('word') || '').trim().slice(0, 80);
  const context = (reqUrl.searchParams.get('context') || '').trim().slice(0, 320);

  const key = normWord(rawWord);
  if (!key) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: 'Missing word' }));
    return;
  }

  if (BUILTIN_GLOSSARY[key]) {
    res.statusCode = 200;
    res.end(JSON.stringify({ ...BUILTIN_GLOSSARY[key], source: 'glossary' }));
    return;
  }

  const cacheKey = `${key}`;
  if (termCache.has(cacheKey)) {
    res.statusCode = 200;
    res.end(JSON.stringify(termCache.get(cacheKey)));
    return;
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.statusCode = 200;
    res.end(JSON.stringify({
      term: rawWord,
      meaning: 'Definition service is unavailable right now.',
      literal: '',
      lang: 'Unknown',
      source: 'fallback',
    }));
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0,
        max_tokens: 240,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are a warm, concise Yeshiva Mesivta Rebbe helping a student understand any word inside a Torah shiur transcript (Aramaic, Hebrew, Yiddish/Yeshivish, or English). ' +
              'Return ONLY JSON: {"term":"word with Hebrew/transliteration if helpful","meaning":"1 clear, student-friendly sentence explaining what it means in this shiur context","literal":"short literal meaning or empty string","lang":"Aramaic|Hebrew|Yiddish/Yeshivish|English"}.',
          },
          {
            role: 'user',
            content: `Word: "${rawWord}"${context ? `\nSentence context: "${context}"` : ''}`,
          },
        ],
      }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const parsed = JSON.parse(json.choices?.[0]?.message?.content || '{}');
    const out = {
      term: String(parsed.term || rawWord),
      meaning: String(parsed.meaning || 'No definition found.'),
      literal: String(parsed.literal || ''),
      lang: String(parsed.lang || 'Torah Term'),
      source: 'ai',
    };
    if (termCache.size >= MAX_CACHE) {
      const firstKey = termCache.keys().next().value;
      if (firstKey !== undefined) termCache.delete(firstKey);
    }
    termCache.set(cacheKey, out);
    res.statusCode = 200;
    res.end(JSON.stringify(out));
  } catch (err) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Unable to define term' }));
  } finally {
    clearTimeout(timer);
  }
}
