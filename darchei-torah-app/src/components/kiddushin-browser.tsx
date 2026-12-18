import { useMemo, useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import {
  CardFavoriteButton,
  CardPlayButton,
  CardQueueButton,
  CardSkipButton,
  CardTranscriptButton,
  formatDuration,
  type Recording,
} from '@/components/public-site';
import { getShiurSkipSeconds } from '@/components/listener-provider';
import { apiUrl, toListenerRecording } from '@/lib/public-recordings';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { countLabel } from '@/lib/category-catalog';
import { clean } from '@/lib/torah-topics';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const weekdayPrefix = /^(sunday|monday|tuesday|wednesday|thursday|friday|shabbos|saturday),\s/i;

type SeriesGroup = {
  name: string;
  recordings: Recording[];
};

type SpeakerGroup = {
  name: string;
  photoUrl?: string | null;
  totalCount: number;
  series: SeriesGroup[];
};

function recordingTimestamp(r: Recording): number {
  const rec = r as Recording & { recordingDate?: string };
  for (const val of [rec.recordingDate, r.recordedAt, r.createdTime, r.modifiedTime]) {
    const n = Date.parse(val || '');
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function isDateNamed(r: Recording, title: string): boolean {
  if (weekdayPrefix.test(title)) return true;
  if (r.recordedDateLabel && title.includes(r.recordedDateLabel)) {
    const stripped = title.replace(r.recordedDateLabel, '').replace(/[—\-|·,\s]/g, '');
    return stripped.length === 0;
  }
  return false;
}

function sortSeriesRecordings(items: Recording[]): Recording[] {
  const dateCount = items.filter((r) => isDateNamed(r, normalizeRecordingTitle(r.title))).length;
  const mostlyDated = dateCount >= items.length / 2;
  return items.slice().sort((a, b) => {
    const ta = normalizeRecordingTitle(a.title) || a.name;
    const tb = normalizeRecordingTitle(b.title) || b.name;
    if (mostlyDated) {
      return (recordingTimestamp(a) || Infinity) - (recordingTimestamp(b) || Infinity) || collator.compare(ta, tb);
    }
    return collator.compare(ta, tb) || (recordingTimestamp(a) || Infinity) - (recordingTimestamp(b) || Infinity);
  });
}

function buildSpeakers(recordings: Recording[], fallbackCategory: string): SpeakerGroup[] {
  const bySpeaker = new Map<string, Recording[]>();
  for (const r of recordings) {
    const name = r.rabbiName?.trim() || 'Other Speakers';
    const list = bySpeaker.get(name);
    if (list) list.push(r);
    else bySpeaker.set(name, [r]);
  }

  const speakers: SpeakerGroup[] = [];
  for (const [name, items] of bySpeaker) {
    const photoUrl = items.find((r) => r.rabbiPhotoUrl)?.rabbiPhotoUrl || null;
    const subPaths = items.map((r) => (r.folderPath || []).map((f) => f.name.trim()).filter(Boolean).slice(1));

    // Strip a shared intermediate folder (e.g. "Chaburas") when every recording under this speaker has it.
    let commonPrefixLen = 0;
    const nonEmptyPaths = subPaths.filter((p) => p.length > 1);
    if (nonEmptyPaths.length === items.length && nonEmptyPaths.length > 0) {
      const first = nonEmptyPaths[0][0];
      if (nonEmptyPaths.every((p) => p[0] === first)) {
        commonPrefixLen = 1;
      }
    }

    const bySeries = new Map<string, Recording[]>();
    items.forEach((r, idx) => {
      const sub = subPaths[idx].slice(commonPrefixLen);
      const seriesName = sub.length > 0 ? sub.join(' · ') : (r.category?.trim() || fallbackCategory);
      const list = bySeries.get(seriesName);
      if (list) list.push(r);
      else bySeries.set(seriesName, [r]);
    });

    const series: SeriesGroup[] = [...bySeries.entries()]
      .map(([seriesName, recs]) => ({
        name: seriesName,
        recordings: sortSeriesRecordings(recs),
      }))
      .sort((a, b) => collator.compare(a.name, b.name));

    speakers.push({
      name,
      photoUrl,
      totalCount: items.length,
      series,
    });
  }

  return speakers.sort((a, b) => b.totalCount - a.totalCount || collator.compare(a.name, b.name));
}

function kiddushinHref(categoryId: string, speaker?: string, series?: string) {
  const params = new URLSearchParams();
  if (speaker) params.set('speaker', speaker);
  if (series) params.set('series', series);
  const qs = params.toString();
  return (`/categories/${encodeURIComponent(categoryId)}${qs ? `?${qs}` : ''}`) as never;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

export function KiddushinBrowser({
  categoryId,
  categoryName,
  description,
  recordings,
}: {
  categoryId: string;
  categoryName: string;
  description?: string;
  recordings: Recording[];
}) {
  const params = useLocalSearchParams<{ speaker?: string; series?: string }>();
  const speakerParam = typeof params.speaker === 'string' ? params.speaker : '';
  const seriesParam = typeof params.series === 'string' ? params.series : '';

  const [query, setQuery] = useState('');
  const [reverseOrder, setReverseOrder] = useState(false);

  const speakers = useMemo(() => buildSpeakers(recordings, categoryName), [recordings, categoryName]);
  const selectedSpeaker = useMemo(
    () => (speakerParam ? speakers.find((s) => s.name === speakerParam) : undefined),
    [speakers, speakerParam]
  );

  // If a speaker has only one series, skip the series option page and land directly on it.
  const activeSeries = useMemo(() => {
    if (!selectedSpeaker) return undefined;
    if (selectedSpeaker.series.length === 1) return selectedSpeaker.series[0];
    if (seriesParam) return selectedSpeaker.series.find((sr) => sr.name === seriesParam);
    return undefined;
  }, [selectedSpeaker, seriesParam]);

  const numberedRows = useMemo(() => {
    if (!activeSeries) return [];
    const base = activeSeries.recordings.map((recording, index) => ({
      recording,
      number: index + 1,
    }));
    const term = clean(query);
    const filtered = term
      ? base.filter(({ recording, number }) => {
          const t = normalizeRecordingTitle(recording.title) || recording.name;
          return clean(`shiur ${number} ${t} ${recording.recordedDateLabel || ''} ${recording.hotlineId || ''}`).includes(term);
        })
      : base;
    return reverseOrder ? filtered.slice().reverse() : filtered;
  }, [activeSeries, query, reverseOrder]);

  return (
    <>
      <nav aria-label="Category path" className="ct-path">
        <Link href="/categories">Categories</Link>
        <span>›</span>
        {selectedSpeaker ? (
          <Link href={kiddushinHref(categoryId)}>{categoryName}</Link>
        ) : (
          <b dir="auto">{categoryName}</b>
        )}
        {selectedSpeaker && (
          <>
            <span>›</span>
            {activeSeries && selectedSpeaker.series.length > 1 ? (
              <Link href={kiddushinHref(categoryId, selectedSpeaker.name)}>{selectedSpeaker.name}</Link>
            ) : (
              <b dir="auto">{selectedSpeaker.name}</b>
            )}
          </>
        )}
        {selectedSpeaker && activeSeries && selectedSpeaker.series.length > 1 && (
          <>
            <span>›</span>
            <b dir="auto">{activeSeries.name}</b>
          </>
        )}
      </nav>

      {/* Level 3: Series recording rows (also shown immediately when speaker has only 1 series) */}
      {selectedSpeaker && activeSeries ? (
        <section aria-label={activeSeries.name}>
          <div className="ct-intro">
            <div>
              <small>{selectedSpeaker.name.toUpperCase()}</small>
              <h1 dir="auto">{activeSeries.name}</h1>
              <p>
                {countLabel(activeSeries.recordings.length)} · Numbered in series order
              </p>
            </div>
            <div className="kd-header-actions">
              {selectedSpeaker.series.length > 1 ? (
                <Link className="kd-back-link" href={kiddushinHref(categoryId, selectedSpeaker.name)}>
                  ‹ All {selectedSpeaker.name} series
                </Link>
              ) : (
                <Link className="kd-back-link" href={kiddushinHref(categoryId)}>
                  ‹ All {categoryName} speakers
                </Link>
              )}
            </div>
          </div>

          <div className="ct-tools">
            <input
              type="search"
              aria-label={`Search ${activeSeries.name}`}
              placeholder="Filter by number, daf, or date…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              aria-pressed={reverseOrder}
              onClick={() => setReverseOrder((v) => !v)}
            >
              {reverseOrder ? 'Newest / Last first' : '1 → ' + activeSeries.recordings.length}
            </button>
            {!!query && (
              <button type="button" onClick={() => setQuery('')}>
                Reset
              </button>
            )}
          </div>

          {numberedRows.length > 0 ? (
            <div className="kd-rows" role="list">
              {numberedRows.map(({ recording, number }) => (
                <SeriesRecordingRow key={recording.id} recording={recording} number={number} />
              ))}
            </div>
          ) : (
            <p role="status">No shiurim match "{query}".</p>
          )}
        </section>
      ) : selectedSpeaker ? (
        /* Level 2: Speaker has multiple series -> show series options */
        <section aria-label={`${selectedSpeaker.name} series`}>
          <div className="ct-intro">
            <div>
              <small>{categoryName.toUpperCase()} SPEAKER</small>
              <h1 dir="auto">{selectedSpeaker.name}</h1>
              <p>
                {selectedSpeaker.series.length} series · {countLabel(selectedSpeaker.totalCount)}
              </p>
            </div>
            <Link className="kd-back-link" href={kiddushinHref(categoryId)}>
              ‹ All speakers
            </Link>
          </div>

          <div className="kd-series-list">
            {selectedSpeaker.series.map((series) => (
              <Link
                key={series.name}
                href={kiddushinHref(categoryId, selectedSpeaker.name, series.name)}
                className="kd-series-item"
              >
                <div>
                  <strong dir="auto">{series.name}</strong>
                  <span>{countLabel(series.recordings.length)}</span>
                </div>
                <span className="kd-chevron" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      ) : (
        /* Level 1: Kiddushin separated by speaker */
        <section aria-label={`${categoryName} speakers`}>
          <div className="ct-intro">
            <div>
              <small>SHIVTI CATEGORIES</small>
              <h1 dir="auto">{categoryName}</h1>
              <p>
                {speakers.length} speakers · {countLabel(recordings.length)}
                {description ? ' · ' + description : ''}
              </p>
            </div>
          </div>

          <div className="kd-speakers">
            {speakers.map((speaker) => (
              <Link
                key={speaker.name}
                href={kiddushinHref(categoryId, speaker.name)}
                className="kd-speaker-item"
              >
                <span className="kd-avatar">
                  {speaker.photoUrl ? (
                    <img src={apiUrl(speaker.photoUrl)} alt="" />
                  ) : (
                    initials(speaker.name)
                  )}
                </span>
                <span className="kd-speaker-info">
                  <strong dir="auto">{speaker.name}</strong>
                  <small>
                    {speaker.series.length > 1
                      ? `${speaker.series.length} series · ${countLabel(speaker.totalCount)}`
                      : `${speaker.series[0]?.name || categoryName} · ${countLabel(speaker.totalCount)}`}
                  </small>
                </span>
                <span className="kd-chevron" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function SeriesRecordingRow({ recording, number }: { recording: Recording; number: number }) {
  const rawTitle = normalizeRecordingTitle(recording.title) || recording.name;
  const dateOnly = isDateNamed(recording, rawTitle);
  const rowTitle = dateOnly ? `Shiur ${number}` : `Shiur ${number} — ${rawTitle}`;
  const subtitleParts = [
    dateOnly ? rawTitle : recording.recordedDateLabel || '',
    recording.hotlineId ? `Hotline ${recording.hotlineId}#` : '',
  ].filter(Boolean);

  const recordingListener = useMemo(() => toListenerRecording(recording), [recording]);
  const skipSeconds = getShiurSkipSeconds(recordingListener);
  const duration = recording.durationSeconds ? formatDuration(recording.durationSeconds) : '';

  return (
    <div className="kd-row" role="listitem">
      <span className="kd-num" aria-hidden="true">
        {number}
      </span>
      <Link href={`/recordings/${recording.id}` as never} className="kd-row-main">
        <span className="kd-row-title" dir="auto">
          {rowTitle}
        </span>
        {subtitleParts.length > 0 && (
          <span className="kd-row-sub" dir="auto">
            {subtitleParts.join(' · ')}
          </span>
        )}
      </Link>
      <div className="kd-row-actions">
        {duration ? <span className="kd-dur">{duration}</span> : null}
        <CardPlayButton recordingListener={recordingListener} title={rowTitle} small />
        {skipSeconds !== null && (
          <CardSkipButton recordingListener={recordingListener} skipSeconds={skipSeconds} small />
        )}
        <CardFavoriteButton recordingId={recording.id} small />
        <CardQueueButton recordingListener={recordingListener} small />
        {hasFullTranscript(recording.id) && (
          <CardTranscriptButton
            recording={recording}
            recordingListener={recordingListener}
            title={rowTitle}
            collection={false}
            small
          />
        )}
      </div>
    </div>
  );
}
