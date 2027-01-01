import { useEffect, useMemo, useState } from 'react';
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
import { getShiurSkipSeconds, useListenerActions, useListenerLibrary } from '@/components/listener-provider';
import { apiUrl, toListenerRecording } from '@/lib/public-recordings';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { countLabel } from '@/lib/category-catalog';
import { clean } from '@/lib/torah-topics';
import { BatchDownloadButtons } from '@/components/batch-download-buttons';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const weekdayPrefix = /^(sunday|monday|tuesday|wednesday|thursday|friday|shabbos|saturday),\s/i;

export type SeriesGroup = {
  name: string;
  recordings: Recording[];
};

export type SpeakerGroup = {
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

function normalizeSeriesLabel(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (/^tisha b['’`]?av$/i.test(cleaned)) return "Tisha B'Av";
  if (/^lag b['’`]?a?omer$/i.test(cleaned)) return "Lag B'Omer";
  if (/^pesach\/passover$/i.test(cleaned)) return 'Pesach';
  return cleaned;
}

export function sortSeriesRecordings(items: Recording[]): Recording[] {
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

export function buildSpeakers(recordings: Recording[], fallbackCategory: string): SpeakerGroup[] {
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

    // Strip a shared intermediate folder (e.g. "Chaburas", "Parsha", "Holidays") when every recording under this speaker has it and has deeper segments.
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
      const sub = subPaths[idx].slice(commonPrefixLen).map(normalizeSeriesLabel).filter(Boolean);
      const rawFallback = normalizeSeriesLabel(r.category?.trim() || fallbackCategory);
      const seriesName = sub.length > 0 ? sub.join(' · ') : rawFallback || fallbackCategory;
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

function buildCategoryHref(basePath: string, categoryId: string, speaker?: string, series?: string) {
  const params = new URLSearchParams();
  if (speaker) params.set('speaker', speaker);
  if (series) params.set('series', series);
  const qs = params.toString();
  return (`${basePath}/${encodeURIComponent(categoryId)}${qs ? `?${qs}` : ''}`) as never;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

export function StructuredCategoryBrowser({
  categoryId,
  categoryName,
  description,
  recordings,
  basePath = '/categories',
  rootTitle = 'Categories',
  parentCrumb,
  embedded = false,
  highlightTranscripts = false,
}: {
  categoryId: string;
  categoryName: string;
  description?: string;
  recordings: Recording[];
  basePath?: string;
  rootTitle?: string;
  parentCrumb?: { id: string; name: string };
  embedded?: boolean;
  highlightTranscripts?: boolean;
}) {
  const params = useLocalSearchParams<{ speaker?: string; series?: string }>();
  const speakerParam = typeof params.speaker === 'string' ? params.speaker : '';
  const seriesParam = typeof params.series === 'string' ? params.series : '';

  const [query, setQuery] = useState('');
  const [reverseOrder, setReverseOrder] = useState(false);
  const [showAllShiurim, setShowAllShiurim] = useState(false);
  const { learnedSet } = useListenerLibrary();
  const { playAll } = useListenerActions();

  // Reset search filter when changing speaker or series
  useEffect(() => {
    setQuery('');
    setReverseOrder(false);
    setShowAllShiurim(false);
  }, [categoryId, speakerParam, seriesParam]);

  const speakers = useMemo(() => buildSpeakers(recordings, categoryName), [recordings, categoryName]);

  // If a category or subcategory has only one speaker, skip the speaker picker automatically.
  const autoSingleSpeaker = speakers.length === 1 && !speakerParam;
  const selectedSpeaker = useMemo(() => {
    if (speakerParam) return speakers.find((s) => s.name === speakerParam);
    if (speakers.length === 1) return speakers[0];
    return undefined;
  }, [speakers, speakerParam]);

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

  if (!recordings.length) {
    return (
      <section aria-label={`${categoryName} shiurim`}>
        <p role="status">No shiurim listed here yet.</p>
      </section>
    );
  }

  const showBreadcrumbs = !embedded || Boolean(speakerParam || seriesParam);
  const backHref = selectedSpeaker && activeSeries && selectedSpeaker.series.length > 1
    ? buildCategoryHref(basePath, categoryId, selectedSpeaker.name)
    : !autoSingleSpeaker && selectedSpeaker
      ? buildCategoryHref(basePath, categoryId)
      : parentCrumb
        ? buildCategoryHref(basePath, parentCrumb.id)
        : (basePath as never);
  const backLabel = selectedSpeaker && activeSeries && selectedSpeaker.series.length > 1
    ? `‹ All ${selectedSpeaker.name} series`
    : !autoSingleSpeaker && selectedSpeaker
      ? `‹ All ${categoryName} speakers`
      : parentCrumb
        ? `‹ All ${parentCrumb.name}`
        : `‹ All ${rootTitle}`;

  return (
    <>
      {showBreadcrumbs && (
        <nav aria-label="Category path" className="ct-path">
          <Link href={basePath as never}>{rootTitle}</Link>
          {parentCrumb && (
            <>
              <span>›</span>
              <Link href={buildCategoryHref(basePath, parentCrumb.id)}>{parentCrumb.name}</Link>
            </>
          )}
          <span>›</span>
          {selectedSpeaker && !autoSingleSpeaker ? (
            <Link href={buildCategoryHref(basePath, categoryId)}>{categoryName}</Link>
          ) : (
            <b dir="auto">{categoryName}</b>
          )}
          {selectedSpeaker && !autoSingleSpeaker && (
            <>
              <span>›</span>
              {activeSeries && selectedSpeaker.series.length > 1 ? (
                <Link href={buildCategoryHref(basePath, categoryId, selectedSpeaker.name)}>{selectedSpeaker.name}</Link>
              ) : (
                <b dir="auto">{selectedSpeaker.name}</b>
              )}
            </>
          )}
          {selectedSpeaker && autoSingleSpeaker && (
            <>
              <span>›</span>
              <b dir="auto">{selectedSpeaker.name}</b>
            </>
          )}
          {selectedSpeaker && activeSeries && selectedSpeaker.series.length > 1 && (
            <>
              <span>›</span>
              <b dir="auto">{activeSeries.name}</b>
            </>
          )}
        </nav>
      )}

      {/* Level 3: Series recording rows (also shown immediately when speaker/series is singular) */}
      {selectedSpeaker && activeSeries ? (
        <section aria-label={activeSeries.name}>
          {(!embedded || Boolean(speakerParam || seriesParam) || autoSingleSpeaker) && (
            <div className="ct-intro">
              <div>
                <small>{`${categoryName} · ${selectedSpeaker.name}`.toUpperCase()}</small>
                <h1 dir="auto">{activeSeries.name}</h1>
                <p>
                  {countLabel(activeSeries.recordings.length)} · Numbered in series order
                </p>
              </div>
              <div className="kd-header-actions">
                <Link className="kd-back-link" href={backHref}>
                  {backLabel}
                </Link>
              </div>
            </div>
          )}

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

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, margin: '10px 0 12px' }}>
            <button
              type="button"
              className="kd-back-link"
              style={{ fontWeight: 700, cursor: 'pointer' }}
              onClick={() => playAll(activeSeries.recordings.map(toListenerRecording))}
            >
              ▶ Play series (auto-play next)
            </button>
            {(() => {
              const learnedCount = activeSeries.recordings.filter((r) => learnedSet.has(r.id)).length;
              const pct = activeSeries.recordings.length ? Math.round((learnedCount / activeSeries.recordings.length) * 100) : 0;
              return (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 200px', maxWidth: 320 }}>
                  <div style={{ flex: 1, height: 8, borderRadius: 999, background: 'rgba(18, 125, 119, 0.14)', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: '#127d77', borderRadius: 999, transition: 'width 0.25s ease' }} />
                  </div>
                  <small style={{ fontSize: 12, fontWeight: 700, color: '#127d77', whiteSpace: 'nowrap' }}>
                    {learnedCount} / {activeSeries.recordings.length} learned
                  </small>
                </div>
              );
            })()}
          </div>

          <div style={{ margin: '10px 0 12px' }}>
            <BatchDownloadButtons
              bundleLabel={`${selectedSpeaker?.name || ''} - ${activeSeries.name}`.replace(/^\s*-\s*/, '')}
              items={numberedRows.map(({ recording }) => ({
                id: recording.id,
                title: recording.title || recording.name,
                rabbi: recording.rabbiName || selectedSpeaker?.name || 'Shivti',
                series: activeSeries.name,
                recordedAt: recording.recordedAt,
                recordingDate: (recording as Recording & { recordingDate?: string }).recordingDate,
                hotlineId: recording.hotlineId,
              }))}
            />
          </div>

          {numberedRows.length > 0 ? (
            <div className="kd-rows" role="list">
              {numberedRows.map(({ recording, number }) => (
                <SeriesRecordingRow
                  key={recording.id}
                  recording={recording}
                  number={number}
                  highlightTranscripts={highlightTranscripts}
                />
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
              <small>{`${categoryName} SPEAKER`.toUpperCase()}</small>
              <h1 dir="auto">{selectedSpeaker.name}</h1>
              <p>
                {selectedSpeaker.series.length} series · {countLabel(selectedSpeaker.totalCount)}
              </p>
            </div>
            {!autoSingleSpeaker && (
              <Link className="kd-back-link" href={buildCategoryHref(basePath, categoryId)}>
                ‹ All {categoryName} speakers
              </Link>
            )}
          </div>

          <div className="kd-series-list">
            {selectedSpeaker.series.map((series) => (
              <Link
                key={series.name}
                href={buildCategoryHref(basePath, categoryId, selectedSpeaker.name, series.name)}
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
        /* Level 1: Category separated by speaker + direct shiurim view */
        <section aria-label={`${categoryName} speakers`}>
          {embedded ? (
            <div className="ct-line">
              <h2>Browse by Speaker</h2>
              <small className="kd-count-pill">
                {speakers.length} speakers · {countLabel(recordings.length)}
              </small>
            </div>
          ) : (
            <div className="ct-intro">
              <div>
                <small>{rootTitle.toUpperCase()}</small>
                <h1 dir="auto">{categoryName}</h1>
                <p>
                  {speakers.length} speakers · {countLabel(recordings.length)}
                  {description ? ' · ' + description : ''}
                </p>
              </div>
            </div>
          )}

          <div className="kd-speakers">
            {speakers.map((speaker) => (
              <Link
                key={speaker.name}
                href={buildCategoryHref(basePath, categoryId, speaker.name)}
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

          {recordings.length > 0 && (
            <div style={{ marginTop: 22 }}>
              <div className="ct-line" style={{ marginBottom: 10 }}>
                <h2 style={{ fontSize: '1.05rem', margin: 0 }}>All {categoryName} shiurim</h2>
                <small className="kd-count-pill">{countLabel(recordings.length)}</small>
              </div>
              <div className="kd-rows" role="list">
                {(showAllShiurim ? sortSeriesRecordings(recordings) : sortSeriesRecordings(recordings).slice(0, 12)).map((recording, idx) => (
                  <SeriesRecordingRow
                    key={recording.id}
                    recording={recording}
                    number={idx + 1}
                    highlightTranscripts={highlightTranscripts}
                  />
                ))}
              </div>
              {recordings.length > 12 && (
                <div style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="kd-back-link"
                    onClick={() => setShowAllShiurim((v) => !v)}
                  >
                    {showAllShiurim ? 'Show fewer shiurim' : `Show all ${recordings.length} shiurim`}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}

export function KiddushinBrowser(props: {
  categoryId: string;
  categoryName: string;
  description?: string;
  recordings: Recording[];
}) {
  return <StructuredCategoryBrowser {...props} />;
}

export function SeriesRecordingRow({
  recording,
  number,
  highlightTranscripts = false,
}: {
  recording: Recording;
  number: number;
  highlightTranscripts?: boolean;
}) {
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
  const printable = hasFullTranscript(recording.id);
  const { learnedSet } = useListenerLibrary();
  const { toggleLearned } = useListenerActions();
  const learned = learnedSet.has(recording.id);

  return (
    <div className="kd-row" role="listitem">
      <span className="kd-num" aria-hidden="true">
        {learned ? '✓' : number}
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
        <button
          type="button"
          aria-pressed={learned}
          aria-label={learned ? `Unmark ${rowTitle} as learned` : `Mark ${rowTitle} as learned`}
          title={learned ? 'Marked as learned (click to undo)' : 'Manually mark as learned'}
          onClick={() => toggleLearned(recording.id)}
          style={{
            borderRadius: 999,
            border: learned ? '1px solid #127d77' : '1px solid rgba(23,44,68,0.2)',
            background: learned ? '#127d77' : 'transparent',
            color: learned ? '#ffffff' : 'inherit',
            fontSize: 11,
            fontWeight: 700,
            padding: '4px 9px',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {learned ? '✓ Learned' : 'Mark learned'}
        </button>
        {highlightTranscripts && printable && (
          <CardTranscriptButton
            recording={recording}
            recordingListener={recordingListener}
            title={rowTitle}
            collection={false}
            small
          />
        )}
        <CardPlayButton recordingListener={recordingListener} title={rowTitle} small />
        {skipSeconds !== null && (
          <CardSkipButton recordingListener={recordingListener} skipSeconds={skipSeconds} small />
        )}
        <CardFavoriteButton recordingId={recording.id} small />
        <CardQueueButton recordingListener={recordingListener} small />
        {!highlightTranscripts && printable && (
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
