const defaultApiBaseUrl = 'https://api.torahanytime.com';

function normalizeTorahAnytimeLecture(lecture, speakerId, hebrewYear = null, rabbiFolderId = process.env.TORAHANYTIME_RABBI_FOLDER_ID || '1AtA-Pol_lcI_rObUeB1u-dYYgSW4fiwh') {
  const id = Number(lecture?.id);
  const audioUrl = String(lecture?.audio_url || lecture?.proxy_mp3_url || '').trim();
  if (!Number.isSafeInteger(id) || id <= 0 || !/^https?:\/\//i.test(audioUrl)) return null;
  const speakerName = 'Rabbi M Pfeifer';
  const speakerFolderId = String(rabbiFolderId).trim();
  const yearFolderId = Number.isInteger(hebrewYear) ? `torahanytime-year-${speakerId}-${hebrewYear}` : `torahanytime-year-${speakerId}-unknown`;
  const folderPath = [{ id: speakerFolderId, name: 'Rabbi Menachem Feifer' }, {
    id: yearFolderId,
    name: Number.isInteger(hebrewYear) ? String(hebrewYear) : 'Year unavailable',
  }];
  return {
    id: `torahanytime-${id}`,
    externalId: id,
    title: String(lecture.title || '').trim() || `Rabbi Pfeifer Shiur ${id}`,
    name: String(lecture.title || '').trim() || `Rabbi Pfeifer Shiur ${id}`,
    description: lecture.desc ? String(lecture.desc) : null,
    rabbiId: speakerFolderId,
    rabbiName: speakerName,
    categoryId: null,
    category: null,
    categoryPath: [],
    durationSeconds: Number.isFinite(Number(lecture.duration)) ? Number(lecture.duration) : null,
    recordingDate: lecture.date_recorded || null,
    recordedAt: lecture.date_recorded || lecture.date_to_show || lecture.date_created || null,
    createdTime: lecture.date_created || null,
    recordedDateLabel: lecture.date_recorded || null,
    folderPath,
    streamUrl: audioUrl,
    coverUrl: `/api/rabbis/${encodeURIComponent(speakerFolderId)}/photo`,
    mimeType: 'audio/mpeg',
    source: 'torahanytime',
    visible: lecture.display_active !== false,
  };
}

async function fetchTorahAnytimeRecordings({
  speakerId = process.env.TORAHANYTIME_SPEAKER_ID || '1210',
  apiBaseUrl = process.env.TORAHANYTIME_API_URL || defaultApiBaseUrl,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('Fetch is unavailable for TorahAnytime integration');
  const normalizedSpeakerId = String(speakerId).trim();
  if (!/^\d+$/.test(normalizedSpeakerId)) throw new Error('TORAHANYTIME_SPEAKER_ID must be numeric');
  const baseUrl = String(apiBaseUrl).replace(/\/+$/, '');
  const all = [];
  const limit = 100;
  for (let offset = 0; offset < 1000; offset += limit) {
    const url = new URL(`/speakers/${normalizedSpeakerId}/lectures`, `${baseUrl}/`);
    url.search = new URLSearchParams({
      project_id: '1',
      limit: String(limit),
      offset: String(offset),
      sortOption: 'newest',
      isClip: 'false',
      isShort: 'false',
    }).toString();
    const response = await fetchImpl(url, { headers: { Accept: 'application/json', Platform: 'web' } });
    if (!response.ok) throw new Error(`TorahAnytime API returned HTTP ${response.status}`);
    const payload = await response.json();
    const lectures = Array.isArray(payload) ? payload : payload?.lecture;
    if (!Array.isArray(lectures)) throw new Error('TorahAnytime API returned an invalid lecture list');
    all.push(...lectures);
    if (lectures.length < limit || all.length >= Number(payload?.resultsCount || 0)) break;
  }
  const { HDate } = await import('@hebcal/core');
  const withYearFolders = all.map((lecture) => {
    const rawDate = lecture?.date_recorded || lecture?.date_to_show || lecture?.date_created;
    let dateOnly = typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : null;
    if (!dateOnly && rawDate) {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) dateOnly = parsed.toISOString().slice(0, 10);
    }
    let hebrewYear = null;
    if (dateOnly) {
      try {
        hebrewYear = new HDate(new Date(`${dateOnly}T12:00:00.000Z`)).getFullYear();
      } catch {}
    }
    return normalizeTorahAnytimeLecture(lecture, normalizedSpeakerId, hebrewYear);
  });
  return withYearFolders.filter(Boolean);
}

module.exports = { fetchTorahAnytimeRecordings, normalizeTorahAnytimeLecture };
