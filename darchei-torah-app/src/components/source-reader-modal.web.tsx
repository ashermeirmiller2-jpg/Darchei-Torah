import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatChapterTime, type ShiurSourceRef } from '@/lib/shiur-insights';

export type SourceReaderModalProps = {
  source: ShiurSourceRef;
  theme?: 'day' | 'paper' | 'night';
  lang?: 'en' | 'he';
  onJumpToTime?: (seconds: number) => void;
  onClose: () => void;
};

type SourceSegment = {
  index: number;
  he: string;
  en: string;
};

type SourcePayload = {
  ref: string;
  heRef: string;
  url: string;
  book: string;
  heTitle: string;
  categories: string[];
  hasHebrew: boolean;
  hasOfficialEnglish: boolean;
  segmentCount: number;
  segments: SourceSegment[];
};

type InterlinearPair = { he: string; en: string };

type InterlinearResult = {
  pairs: InterlinearPair[];
  fullEn: string;
  fullEnSource: 'sefaria' | 'ai' | 'none';
  aiGenerated: boolean;
  truncated: boolean;
};

type ViewMode = 'interlinear' | 'parallel' | 'he';

const textClientCache = new Map<string, SourcePayload>();
const interlinearClientCache = new Map<string, InterlinearResult>();
const translateClientCache = new Map<string, { en: string; enSource: 'sefaria' | 'ai' }>();

const modalStyles = `
.sr-backdrop{position:fixed;inset:0;z-index:1100;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(9,24,38,.58);backdrop-filter:blur(4px);font-family:system-ui,-apple-system,sans-serif}
.sr-modal{--sr-bg:#fff;--sr-soft:#f3f7f8;--sr-line:#d8e4e8;--sr-ink:#162c42;--sr-muted:#516578;--sr-accent:#086368;--sr-tint:#dff3ef;--sr-word-hover:#fff4cc;--sr-en-gloss:#3a5268;position:relative;width:min(920px,100%);max-height:min(90dvh,920px);display:flex;flex-direction:column;background:var(--sr-bg);color:var(--sr-ink);border-radius:18px;border:1px solid var(--sr-line);box-shadow:0 24px 64px rgba(5,18,32,.32);overflow:hidden}
.sr-modal[data-theme=paper]{--sr-bg:#fcf6e8;--sr-soft:#f4ead4;--sr-line:#e2d5bc;--sr-ink:#3f3122;--sr-muted:#6e5a42;--sr-accent:#765029;--sr-tint:#f2e0bf;--sr-word-hover:#efe0b0;--sr-en-gloss:#634e35}
.sr-modal[data-theme=night]{color-scheme:dark;--sr-bg:#101f2d;--sr-soft:#182d3f;--sr-line:#2d4659;--sr-ink:#e7f0f4;--sr-muted:#a9c0d1;--sr-accent:#7ce3d0;--sr-tint:#1b3e46;--sr-word-hover:#2b4754;--sr-en-gloss:#bfd2df}
.sr-head{padding:16px 20px 14px;background:linear-gradient(120deg,#0b2238,#0d434f);color:#fff;flex:none}
.sr-head-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.sr-badges{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.sr-cat{font:800 10.5px system-ui;letter-spacing:.1em;text-transform:uppercase;color:#93ebd8;background:#ffffff14;border:1px solid #ffffff26;border-radius:999px;padding:3px 9px}
.sr-title{margin:0;font:600 clamp(18px,3.2vw,24px)/1.22 Georgia,serif;color:#fff}
.sr-sub{margin:4px 0 0;font:500 13px/1.35 system-ui;color:#cde8ec;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.sr-sub bdi{unicode-bidi:isolate}
.sr-close{flex:none;width:36px;height:36px;border-radius:11px;border:1px solid #ffffff2e;background:#ffffff14;color:#fff;font-size:20px;line-height:1;display:grid;place-items:center;cursor:pointer}
.sr-close:hover{background:#ffffff2a}
.sr-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}
.sr-action-btn{appearance:none;display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 12px;border-radius:9px;border:1px solid #ffffff30;background:#ffffff18;color:#f4fcfd;font:700 12.5px system-ui;text-decoration:none;cursor:pointer}
.sr-action-btn:hover{background:#ffffff2b}
.sr-action-btn[data-primary=true]{background:#159b95;border-color:#44bcb7;color:#fff}
.sr-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 20px;border-bottom:1px solid var(--sr-line);background:var(--sr-soft);flex:none}
.sr-tabs{display:flex;gap:4px;background:var(--sr-bg);padding:3px;border-radius:11px;border:1px solid var(--sr-line)}
.sr-tab{appearance:none;border:0;background:transparent;color:var(--sr-muted);font:700 12.5px system-ui;padding:6px 12px;border-radius:8px;cursor:pointer;white-space:nowrap}
.sr-tab[aria-pressed=true]{background:var(--sr-accent);color:#fff}
.sr-modal[data-theme=night] .sr-tab[aria-pressed=true]{color:#0d212e}
.sr-seg-select{font:600 12.5px system-ui;color:var(--sr-ink);background:var(--sr-bg);border:1px solid var(--sr-line);border-radius:9px;padding:6px 10px;max-width:220px}
.sr-body{flex:1;min-height:0;overflow:auto;padding:18px 20px 24px;overscroll-behavior:contain}
.sr-state{padding:36px 16px;text-align:center;color:var(--sr-muted);font-size:14.5px;line-height:1.55}
.sr-seg{padding:16px 18px;border:1px solid var(--sr-line);border-radius:14px;background:var(--sr-bg);margin-bottom:14px}
.sr-seg:last-child{margin-bottom:0}
.sr-seg-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--sr-line)}
.sr-seg-num{font:800 11px system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--sr-accent)}
.sr-origin{font:700 10.5px system-ui;color:var(--sr-accent);background:var(--sr-tint);padding:2px 8px;border-radius:999px}
.sr-origin[data-ai=true]{color:#7a4e05;background:#fff2ce}
.sr-modal[data-theme=night] .sr-origin[data-ai=true]{color:#ffda85;background:#443518}
.sr-interlinear{display:flex;flex-wrap:wrap;direction:rtl;justify-content:flex-start;gap:14px 8px;padding:4px 0 6px}
.sr-word{display:inline-flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:5px 7px 6px;border-radius:8px;border:1px solid transparent;background:transparent;cursor:pointer;transition:background .12s,border-color .12s;min-width:34px;max-width:155px;text-align:center}
.sr-word:hover,.sr-word[data-selected=true]{background:var(--sr-word-hover);border-color:var(--sr-line)}
.sr-word-he{font-family:"Noto Serif Hebrew","SBL Hebrew","David","Times New Roman",serif;font-size:23px;line-height:1.35;color:var(--sr-ink);direction:rtl;unicode-bidi:isolate;font-weight:500}
.sr-word-en{font-family:system-ui,-apple-system,sans-serif;font-size:11.5px;line-height:1.25;color:var(--sr-en-gloss);direction:ltr;unicode-bidi:isolate;margin-top:3px;font-weight:600;word-break:break-word}
.sr-he-block{font-family:"Noto Serif Hebrew","SBL Hebrew","David","Times New Roman",serif;font-size:23px;line-height:1.78;color:var(--sr-ink);direction:rtl;text-align:right;margin:0;white-space:pre-line}
.sr-en-block{font-family:Georgia,serif;font-size:15.5px;line-height:1.65;color:var(--sr-ink);direction:ltr;text-align:left;margin:12px 0 0;padding:11px 13px;border-radius:10px;background:var(--sr-soft);border-left:3px solid var(--sr-accent);white-space:pre-line}
.sr-en-label{display:flex;align-items:center;gap:6px;margin-bottom:4px;font:800 10.5px system-ui;letter-spacing:.06em;text-transform:uppercase;color:var(--sr-muted)}
.sr-btn-inline{appearance:none;display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 13px;border-radius:9px;border:1px solid var(--sr-accent);background:var(--sr-tint);color:var(--sr-accent);font:700 12.5px system-ui;cursor:pointer}
.sr-btn-inline:hover{filter:brightness(.97)}
.sr-btn-inline:disabled{opacity:.6;cursor:wait}
.sr-note-inline{font:500 12px system-ui;color:var(--sr-muted);margin-top:8px}
.sr-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 20px;border-top:1px solid var(--sr-line);background:var(--sr-soft);font:500 11.5px system-ui;color:var(--sr-muted);flex:none}
.sr-foot a{color:var(--sr-accent);font-weight:700;text-decoration:none}
.sr-foot a:hover{text-decoration:underline}
@media(max-width:640px){
  .sr-backdrop{padding:0;align-items:flex-end}
  .sr-modal{width:100%;max-height:94dvh;border-radius:18px 18px 0 0;border-bottom:0}
  .sr-head,.sr-toolbar,.sr-body,.sr-foot{padding-inline:14px}
  .sr-word-he{font-size:21px}
  .sr-he-block{font-size:21px}
  .sr-tabs{width:100%;overflow-x:auto}
  .sr-tab{flex:1;padding:6px 8px;font-size:12px}
}
`;

export function SourceReaderModal({
  source,
  theme = 'day',
  lang = 'en',
  onJumpToTime,
  onClose,
}: SourceReaderModalProps) {
  const [payload, setPayload] = useState<SourcePayload | null>(() => textClientCache.get(source.ref.toLowerCase()) || null);
  const [loading, setLoading] = useState(!payload);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<ViewMode>('interlinear');
  const [interlinearBySeg, setInterlinearBySeg] = useState<Record<number, InterlinearResult>>({});
  const [loadingSeg, setLoadingSeg] = useState<Record<number, boolean>>({});
  const [segError, setSegError] = useState<Record<number, string>>({});
  const [translatedBySeg, setTranslatedBySeg] = useState<Record<number, { en: string; enSource: 'sefaria' | 'ai' }>>({});
  const [translatingSeg, setTranslatingSeg] = useState<Record<number, boolean>>({});
  const [selectedWord, setSelectedWord] = useState<string | null>(null);

  const closeRef = useRef<HTMLButtonElement>(null);
  const segRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    const id = 'shivti-source-reader-styles';
    if (typeof document !== 'undefined' && !document.getElementById(id)) {
      const style = document.createElement('style');
      style.id = id;
      style.textContent = modalStyles;
      document.head.appendChild(style);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const loadInterlinear = useCallback(async (ref: string, segIndex: number) => {
    const key = `${ref.toLowerCase()}:${segIndex}`;
    const cached = interlinearClientCache.get(key);
    if (cached) {
      setInterlinearBySeg((prev) => ({ ...prev, [segIndex]: cached }));
      return;
    }
    setLoadingSeg((prev) => ({ ...prev, [segIndex]: true }));
    setSegError((prev) => {
      const next = { ...prev };
      delete next[segIndex];
      return next;
    });
    try {
      const res = await fetch(`/api/source-text?ref=${encodeURIComponent(ref)}&mode=interlinear&seg=${segIndex}&v=3`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not generate interlinear glosses.');
      const result: InterlinearResult = {
        pairs: Array.isArray(json.pairs) ? json.pairs : [],
        fullEn: typeof json.fullEn === 'string' ? json.fullEn : '',
        fullEnSource: json.fullEnSource || 'none',
        aiGenerated: Boolean(json.aiGenerated),
        truncated: Boolean(json.truncated),
      };
      interlinearClientCache.set(key, result);
      setInterlinearBySeg((prev) => ({ ...prev, [segIndex]: result }));
      if (result.fullEn) {
        setTranslatedBySeg((prev) => ({
          ...prev,
          [segIndex]: prev[segIndex] || { en: result.fullEn, enSource: result.fullEnSource === 'sefaria' ? 'sefaria' : 'ai' },
        }));
      }
    } catch (err) {
      setSegError((prev) => ({
        ...prev,
        [segIndex]: err instanceof Error ? err.message : 'Unable to translate this segment.',
      }));
    } finally {
      setLoadingSeg((prev) => ({ ...prev, [segIndex]: false }));
    }
  }, []);

  const loadTranslation = useCallback(async (ref: string, segIndex: number) => {
    const key = `${ref.toLowerCase()}:${segIndex}`;
    const cached = translateClientCache.get(key);
    if (cached) {
      setTranslatedBySeg((prev) => ({ ...prev, [segIndex]: cached }));
      return;
    }
    setTranslatingSeg((prev) => ({ ...prev, [segIndex]: true }));
    try {
      const res = await fetch(`/api/source-text?ref=${encodeURIComponent(ref)}&mode=translate&seg=${segIndex}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Translation unavailable');
      const result = { en: String(json.en || ''), enSource: json.enSource === 'sefaria' ? ('sefaria' as const) : ('ai' as const) };
      translateClientCache.set(key, result);
      setTranslatedBySeg((prev) => ({ ...prev, [segIndex]: result }));
    } catch {
      // Leave graceful fallback
    } finally {
      setTranslatingSeg((prev) => ({ ...prev, [segIndex]: false }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const key = source.ref.toLowerCase();
    const cached = textClientCache.get(key);
    setError('');
    setSelectedWord(null);
    if (cached) {
      setPayload(cached);
      setLoading(false);
      const autoCount = cached.segments.length <= 3 ? cached.segments.length : 1;
      for (let i = 0; i < autoCount; i++) {
        if (cached.segments[i]?.he) void loadInterlinear(cached.ref, i);
      }
      return;
    }
    setPayload(null);
    setLoading(true);
    fetch(`/api/source-text?ref=${encodeURIComponent(source.ref)}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json?.error || 'Could not load source from Sefaria.');
        return json as SourcePayload;
      })
      .then((data) => {
        if (!active) return;
        textClientCache.set(key, data);
        textClientCache.set(data.ref.toLowerCase(), data);
        setPayload(data);
        setLoading(false);
        const autoCount = data.segments.length <= 3 ? data.segments.length : 1;
        for (let i = 0; i < autoCount; i++) {
          if (data.segments[i]?.he) void loadInterlinear(data.ref, i);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load source text.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [source.ref, loadInterlinear]);

  const scrollToSeg = (idx: number) => {
    const el = segRefs.current[idx];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (typeof document === 'undefined') return null;

  const isHeUi = lang === 'he';
  const displayUrl = payload?.url || source.url;

  return createPortal(
    <div
      className="sr-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${source.label} source reader`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sr-modal" data-theme={theme}>
        <header className="sr-head">
          <div className="sr-head-top">
            <div>
              <div className="sr-badges">
                <span className="sr-cat">{source.category || 'Source'}</span>
                {payload?.hasOfficialEnglish && <span className="sr-cat">Sefaria Bilingual</span>}
              </div>
              <h2 className="sr-title" dir="auto">
                {source.label}
              </h2>
              <p className="sr-sub">
                <bdi>{payload?.ref || source.ref}</bdi>
                {(payload?.heRef || source.heRef) && (
                  <>
                    <span>·</span>
                    <bdi dir="rtl">{payload?.heRef || source.heRef}</bdi>
                  </>
                )}
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              className="sr-close"
              aria-label="Close source reader"
              onClick={onClose}
            >
              ×
            </button>
          </div>
          <div className="sr-actions">
            {onJumpToTime && typeof source.startSec === 'number' && source.startSec > 0 && (
              <button
                type="button"
                className="sr-action-btn"
                data-primary="true"
                onClick={() => {
                  onJumpToTime(source.startSec!);
                  onClose();
                }}
              >
                ▶ {isHeUi ? `קפוץ ל-${formatChapterTime(source.startSec)}` : `Jump to ${formatChapterTime(source.startSec)}`}
              </button>
            )}
            <a href={displayUrl} target="_blank" rel="noopener noreferrer" className="sr-action-btn">
              {isHeUi ? 'פתיחה בספריא ↗' : 'Open on Sefaria ↗'}
            </a>
          </div>
        </header>

        {payload && payload.segments.length > 0 && (
          <div className="sr-toolbar">
            <div className="sr-tabs" role="group" aria-label="Source view mode">
              <button
                type="button"
                className="sr-tab"
                aria-pressed={mode === 'interlinear'}
                onClick={() => setMode('interlinear')}
              >
                {isHeUi ? 'מילה במילה (Interlinear)' : 'Interlinear'}
              </button>
              <button
                type="button"
                className="sr-tab"
                aria-pressed={mode === 'parallel'}
                onClick={() => setMode('parallel')}
              >
                {isHeUi ? 'עברית + אנגלית' : 'Hebrew + English'}
              </button>
              <button
                type="button"
                className="sr-tab"
                aria-pressed={mode === 'he'}
                onClick={() => setMode('he')}
              >
                {isHeUi ? 'עברית בלבד' : 'Hebrew Only'}
              </button>
            </div>
            {payload.segments.length > 1 && (
              <select
                aria-label="Jump to segment"
                className="sr-seg-select"
                defaultValue="0"
                onChange={(e) => scrollToSeg(Number(e.target.value))}
              >
                {payload.segments.map((seg) => (
                  <option key={seg.index} value={seg.index}>
                    {isHeUi ? `קטע ${seg.index + 1} מתוך ${payload.segments.length}` : `Segment ${seg.index + 1} of ${payload.segments.length}`}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <div className="sr-body">
          {loading && (
            <div className="sr-state" role="status">
              {isHeUi ? 'טוען את המקור מספריא…' : 'Loading source text from Sefaria…'}
            </div>
          )}

          {!loading && error && (
            <div className="sr-state" role="alert">
              <p style={{ margin: '0 0 12px' }}>{error}</p>
              <a href={displayUrl} target="_blank" rel="noopener noreferrer" className="sr-btn-inline" style={{ textDecoration: 'none' }}>
                {isHeUi ? 'פתח ישירות בספריא ↗' : 'View directly on Sefaria ↗'}
              </a>
            </div>
          )}

          {!loading && !error && payload && payload.segments.map((seg) => {
            const il = interlinearBySeg[seg.index];
            const isLoadingIl = Boolean(loadingSeg[seg.index]);
            const ilErr = segError[seg.index];
            const trans = translatedBySeg[seg.index];
            const fullEn = seg.en || trans?.en || il?.fullEn || '';
            const fullEnSource = seg.en ? 'sefaria' : (trans?.enSource || (il?.fullEn ? il.fullEnSource : 'none'));

            return (
              <section
                key={seg.index}
                className="sr-seg"
                ref={(el) => {
                  segRefs.current[seg.index] = el;
                }}
              >
                {payload.segments.length > 1 && (
                  <div className="sr-seg-head">
                    <span className="sr-seg-num">
                      {isHeUi ? `קטע ${seg.index + 1} / ${payload.segments.length}` : `Segment ${seg.index + 1} of ${payload.segments.length}`}
                    </span>
                    {mode === 'interlinear' && il && (
                      <span className="sr-origin" data-ai="true">
                        {isHeUi ? 'תרגום מילה במילה · טרם נבדק' : 'Word-by-word · Auto-generated'}
                      </span>
                    )}
                  </div>
                )}

                {mode === 'interlinear' && (
                  <>
                    {isLoadingIl && (
                      <>
                        <p className="sr-he-block" dir="rtl">{seg.he}</p>
                        <p className="sr-note-inline" role="status">
                          {isHeUi ? 'מכין תרגום מילה במילה…' : 'Building word-by-word interlinear translation…'}
                        </p>
                      </>
                    )}

                    {!isLoadingIl && il && il.pairs.length > 0 && (
                      <>
                        <div className="sr-interlinear" aria-label="Word-by-word interlinear translation">
                          {il.pairs.map((pair, wIdx) => {
                            const wKey = `${seg.index}:${wIdx}`;
                            return (
                              <button
                                key={wKey}
                                type="button"
                                className="sr-word"
                                data-selected={selectedWord === wKey}
                                onClick={() => setSelectedWord(selectedWord === wKey ? null : wKey)}
                              >
                                <span className="sr-word-he">{pair.he}</span>
                                <span className="sr-word-en">{pair.en || '—'}</span>
                              </button>
                            );
                          })}
                        </div>
                        {il.truncated && (
                          <p className="sr-note-inline">
                            Showing word-by-word glosses for the first 260 words of this long segment. Switch to Hebrew + English for the complete text.
                          </p>
                        )}
                      </>
                    )}

                    {!isLoadingIl && !il && seg.he && (
                      <>
                        <p className="sr-he-block" dir="rtl">{seg.he}</p>
                        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="sr-btn-inline"
                            onClick={() => void loadInterlinear(payload.ref, seg.index)}
                          >
                            {isHeUi ? 'תרגם מילה במילה' : 'Translate word-by-word'}
                          </button>
                          {ilErr && <span className="sr-note-inline" style={{ marginTop: 0 }}>{ilErr}</span>}
                        </div>
                      </>
                    )}

                    {fullEn && (
                      <div className="sr-en-block">
                        <div className="sr-en-label">
                          <span>{isHeUi ? 'תרגום מלא' : 'Full Translation'}</span>
                          <span className="sr-origin" data-ai={fullEnSource === 'ai'}>
                            {fullEnSource === 'sefaria' ? 'Sefaria' : 'AI Translation · Unreviewed'}
                          </span>
                        </div>
                        {fullEn}
                      </div>
                    )}
                  </>
                )}

                {mode === 'parallel' && (
                  <>
                    {seg.he && <p className="sr-he-block" dir="rtl">{seg.he}</p>}
                    {fullEn ? (
                      <div className="sr-en-block">
                        <div className="sr-en-label">
                          <span>English</span>
                          <span className="sr-origin" data-ai={fullEnSource === 'ai'}>
                            {fullEnSource === 'sefaria' ? 'Sefaria' : 'AI Translation · Unreviewed'}
                          </span>
                        </div>
                        {fullEn}
                      </div>
                    ) : seg.he ? (
                      <div style={{ marginTop: 10 }}>
                        <button
                          type="button"
                          className="sr-btn-inline"
                          disabled={Boolean(translatingSeg[seg.index])}
                          onClick={() => void loadTranslation(payload.ref, seg.index)}
                        >
                          {translatingSeg[seg.index]
                            ? (isHeUi ? 'מתרגם…' : 'Translating…')
                            : (isHeUi ? 'תרגם לאנגלית' : 'Translate to English')}
                        </button>
                      </div>
                    ) : null}
                  </>
                )}

                {mode === 'he' && seg.he && <p className="sr-he-block" dir="rtl">{seg.he}</p>}
              </section>
            );
          })}
        </div>

        <footer className="sr-foot">
          <span>
            {isHeUi
              ? 'הטקסט המקורי מתוך Sefaria.org · תרגום מילה במילה אוטומטי'
              : 'Source text via Sefaria.org · Interlinear glosses are auto-generated (unreviewed)'}
          </span>
          <a href={displayUrl} target="_blank" rel="noopener noreferrer">
            Sefaria.org ↗
          </a>
        </footer>
      </div>
    </div>,
    document.body
  );
}
