import { useEffect, useMemo, useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { PublicHeader, type Recording } from '@/components/public-site';
import { fetchPublicJson } from '@/lib/public-api-cache';
import { getInstantHome, subscribeCatalogUpdate } from '@/lib/instant-catalog';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { bookOf, directoryFor, countLabel, printableCountLabel, hebrew, portionTitle, type Catalog, type Topic } from '@/lib/category-catalog';
import { books, clean, portions } from '@/lib/torah-topics';
import { getMatchingTopicNames, TOPIC_GROUPS } from '@/lib/topic-search';
import { categoryHref, TopicTiles } from './category-tiles';
import { buildSpeakers, StructuredCategoryBrowser } from './kiddushin-browser';

type Directory = ReturnType<typeof directoryFor>;
const endpoint = '/api/home?summary=1';
const label = (topic: Topic) => (topic.name.toLowerCase() === 'parsha' ? 'Parsha Shiurim' : topic.name);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const alphabetical = (a: string, b: string) => collator.compare(a, b);
const matches = (name: string, term: string) => clean(name).includes(term);

export function CategoryBrowser({
  id,
  onlyTranscripts = false,
  basePath = '/categories',
  rootTitle = 'Categories',
  rootDescription,
}: {
  id?: string;
  onlyTranscripts?: boolean;
  basePath?: string;
  rootTitle?: string;
  rootDescription?: string;
}) {
  const [data, setData] = useState<Catalog | undefined>(() => getInstantHome<Catalog>());
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => subscribeCatalogUpdate(() => setData(getInstantHome<Catalog>())), []);
  useEffect(() => {
    let alive = true;
    setError(false);
    fetchPublicJson<Catalog>(endpoint)
      .then((v) => {
        if (alive) setData(v);
      })
      .catch(() => {
        if (alive && !getInstantHome<Catalog>()) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  const filteredData = useMemo<Catalog | undefined>(() => {
    if (!data) return undefined;
    if (!onlyTranscripts) return data;
    return {
      ...data,
      recordings: data.recordings.filter((r) => hasFullTranscript(r.id)),
    };
  }, [data, onlyTranscripts]);

  const catalog = useMemo(() => filteredData && directoryFor(filteredData), [filteredData]);
  return (
    <div className="ct-scroll" key={`${basePath}:${id || 'all'}`}>
      <main className="ct-page">
        <PublicHeader />
        {error && (
          <p role="alert">
            {data ? 'Showing saved categories.' : 'Unable to load the library.'}{' '}
            <button onClick={() => retry((i) => i + 1)}>Try again</button>
          </p>
        )}
        {!catalog && !error && <p role="status">Loading {rootTitle.toLowerCase()}…</p>}
        {catalog && (
          <DirectoryView
            key={`${basePath}:${id || 'all'}`}
            catalog={catalog}
            id={id}
            basePath={basePath}
            rootTitle={rootTitle}
            rootDescription={rootDescription}
            onlyTranscripts={onlyTranscripts}
            countsReady={(data?.recordings?.length ?? 0) >= 1000}
          />
        )}
      </main>
    </div>
  );
}

function DirectoryView({
  catalog: c,
  id,
  basePath,
  rootTitle,
  rootDescription,
  onlyTranscripts,
  countsReady,
}: {
  catalog: Directory;
  id?: string;
  basePath: string;
  rootTitle: string;
  rootDescription?: string;
  onlyTranscripts: boolean;
  countsReady: boolean;
}) {
  const routeParams = useLocalSearchParams<{ speaker?: string; series?: string }>();
  const speakerParam = typeof routeParams.speaker === 'string' ? routeParams.speaker : '';
  const seriesParam = typeof routeParams.series === 'string' ? routeParams.series : '';

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recommended');
  const [book, setBook] = useState(-1);
  const [fullSections, setFullSections] = useState(false);

  useEffect(() => {
    if (!id || id === c.parsha?.id) {
      setFullSections(false);
      const t = setTimeout(() => setFullSections(true), 60);
      return () => clearTimeout(t);
    }
    setFullSections(true);
  }, [c.parsha?.id, id]);

  const hrefFor = (targetId: string) =>
    basePath === '/categories' ? categoryHref(targetId) : `${basePath}/${encodeURIComponent(targetId)}`;

  const term = clean(query);
  const active = id ? c.byId.get(id) : undefined;
  const parent = active?.parentId ? c.byId.get(active.parentId) : undefined;
  const isParsha = !!active && active === c.parsha;
  const landing = !id;

  const parshaRows = useMemo(
    () => [...c.portionMap].sort(([a], [b]) => a - b).filter(([, t]) => !onlyTranscripts || c.items(t.id).length > 0),
    [c, onlyTranscripts]
  );
  const selected = useMemo(() => parshaRows.find(([, v]) => v === active)?.[0], [active, parshaRows]);
  const current = useMemo(
    () => (landing || isParsha ? parshaRows.filter(([i]) => c.current.has(i)) : []),
    [c, isParsha, landing, parshaRows]
  );
  const count = (targetId: string) => countsReady ? (onlyTranscripts ? printableCountLabel : countLabel)(c.items(targetId).length) : '';
  const fuzzyTopicNames = useMemo(() => (term.length >= 2 ? getMatchingTopicNames(query) : null), [query, term]);
  const topicMatch = (t: Topic) => {
    if (!term) return true;
    if (matches(t.name + ' ' + (t.description || ''), term)) return true;
    if (fuzzyTopicNames && fuzzyTopicNames.has(t.name)) return true;
    return false;
  };
  const hasVisibleCount = (t: Topic) => !onlyTranscripts || c.items(t.id).length > 0;

  const others = (
    isParsha
      ? c.children(id).filter((t) => !parshaRows.some(([, p]) => p === t))
      : landing
        ? c.roots
        : c.children(id)
  )
    .filter(hasVisibleCount)
    .filter(topicMatch);

  const themes = landing ? c.subjectsList.filter(hasVisibleCount).filter(topicMatch) : [];
  const visible = useMemo(
    () =>
      landing || isParsha
        ? parshaRows.filter(([i]) => (term || book < 0 || bookOf(i) === book) && portions[i].some((name: string) => matches(name, term)))
        : [],
    [book, isParsha, landing, parshaRows, term]
  );
  const filteredParsha = useMemo(() => {
    if (!isParsha || !id || (!term && book < 0)) return null;
    const selectedIds = new Set(visible.flatMap(([, t]) => c.items(t.id).map((r) => r.id)));
    return c.items(id).filter((r) => selectedIds.has(r.id));
  }, [c, id, isParsha, term, book, visible]);

  const order = (a: Topic, b: Topic) =>
    sort === 'popular'
      ? c.items(b.id).length - c.items(a.id).length || alphabetical(a.name, b.name)
      : sort === 'az'
        ? alphabetical(a.name, b.name)
        : Number(b === c.parsha) - Number(a === c.parsha) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || alphabetical(a.name, b.name);

  const activeRecordings = useMemo(
    () => (active ? filteredParsha || c.items(active.id) : []),
    [active, c, filteredParsha]
  );
  const activeSpeakers = useMemo(
    () => (active ? buildSpeakers(activeRecordings, label(active)) : []),
    [active, activeRecordings]
  );

  if (id && !active) {
    return (
      <section>
        <Link href={basePath as never}>‹ {rootTitle}</Link>
        <p>This category is no longer available.</p>
      </section>
    );
  }

  const autoSingleSeriesView = Boolean(
    active && activeSpeakers.length === 1 && activeSpeakers[0].series.length === 1 && !others.length && !isParsha
  );
  const isSpeakerFocused = Boolean(active && (speakerParam || seriesParam || autoSingleSeriesView));

  const showSearch = !isSpeakerFocused && (landing || isParsha || others.length > 0);
  const visibleThemes = fullSections || term ? themes : themes.slice(0, 12);
  const visibleBooks = fullSections || term || book >= 0 ? books : books.slice(0, 1);

  return (
    <>
      {active && !isSpeakerFocused && (
        <nav aria-label="Category path" className="ct-path">
          <Link href={basePath as never}>{rootTitle}</Link>
          {parent && (
            <>
              <span>›</span>
              <Link href={hrefFor(parent.id) as never}>{label(parent)}</Link>
            </>
          )}
          <span>›</span>
          <b dir="auto">{label(active)}</b>
        </nav>
      )}

      {!isSpeakerFocused && (
        <section className="ct-intro">
          <div>
            <small>
              {onlyTranscripts
                ? 'PRINTABLE SHIURIM · FULL TRANSCRIPTS'
                : landing
                  ? 'SHIVTI LIBRARY'
                  : isParsha
                    ? 'THE FIVE BOOKS OF TORAH'
                    : selected !== undefined
                      ? books[bookOf(selected)].toUpperCase()
                      : 'SHIVTI CATEGORIES'}
            </small>
            <h1 dir="auto">
              {active ? label(active) : rootTitle}
              {selected !== undefined && <span lang="he"> {hebrew(selected)}</span>}
            </h1>
            <p>
              {countsReady ? (active ? count(active.id) : (onlyTranscripts ? printableCountLabel : countLabel)(c.all.length)) : ''}
              {active?.description
                ? ' · ' + active.description
                : landing
                  ? rootDescription || ' · Browse by parsha, subject or occasion.'
                  : isParsha
                    ? ' · Choose a sefer or browse all parshiyos.'
                    : ''}
            </p>
            {active?.calendarDate && (
              <p>{[active.calendarDate, active.calendarTime, active.timeZone].filter(Boolean).join(' · ')}</p>
            )}
          </div>
          {(landing || isParsha) && current.length > 0 && (
            <div className="ct-week">
              <small>THIS WEEK</small>
              {current.map(([i, t]) => (
                <Link key={i} href={hrefFor(t.id) as never}>
                  {portionTitle(i)} · {count(t.id)} →
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {showSearch && (
        <div className="ct-tools">
          <input
            type="search"
            aria-label="Find a category or parsha"
            placeholder={
              landing
                ? 'Find a category, topic or parsha…'
                : isParsha
                  ? 'Find a parsha in English or Hebrew…'
                  : 'Find a subcategory…'
            }
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setBook(-1);
            }}
          />
          {!isParsha && (
            <select aria-label="Category order" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recommended">Library order</option>
              <option value="az">A–Z</option>
              <option value="popular">Most shiurim</option>
            </select>
          )}
        </div>
      )}

      {!isSpeakerFocused && !!others.length && (
        <TopicTiles items={others.sort(order)} count={count} hrefFor={hrefFor} />
      )}

      {landing && !!themes.length && (
        <section>
          <h2>Explore by topic</h2>
          <p>Organized by subject — type any topic, Hebrew word, or similar phrase to find it instantly.</p>
          <div className="ct-topic-groups">
            {(() => {
              const sorted = [...visibleThemes].sort(order);
              const byName = new Map(sorted.map((t) => [t.name, t]));
              const used = new Set<string>();
              const groups = TOPIC_GROUPS.map((g) => {
                const items = g.names.map((n) => byName.get(n)).filter((t): t is Topic => Boolean(t));
                items.forEach((t) => used.add(t.name));
                return { ...g, items };
              }).filter((g) => g.items.length > 0);
              const leftovers = sorted.filter((t) => !used.has(t.name));
              if (leftovers.length > 0) {
                groups.push({
                  id: 'other-topics',
                  title: 'More Topics & Holidays',
                  subtitle: 'Additional subjects and occasions',
                  names: leftovers.map((t) => t.name),
                  items: leftovers,
                });
              }
              return groups.map((g) => (
                <div key={g.id} className="ct-topic-group">
                  <div className="ct-group-head">
                    <h3 className="ct-group-title">{g.title}</h3>
                    <p className="ct-group-sub">{g.subtitle}</p>
                  </div>
                  <div className="ct-links">
                    {g.items.map((t) => (
                      <Link key={t.id} href={hrefFor(t.id) as never}>
                        {t.name}
                        <small>{count(t.id)}</small>
                      </Link>
                    ))}
                  </div>
                </div>
              ));
            })()}
          </div>
        </section>
      )}

      {(isParsha || (landing && !!term)) && !isSpeakerFocused && (
        <section>
          {landing && (
            <div className="ct-line">
              <h2>Parsha Shiurim</h2>
              {c.parsha && <Link href={hrefFor(c.parsha.id) as never}>All Parsha Shiurim →</Link>}
            </div>
          )}
          <div className="ct-books">
            {['All', ...books].map((b, i) => (
              <button
                key={b}
                aria-pressed={!term && book === i - 1}
                onClick={() => {
                  setBook(i - 1);
                  setQuery('');
                }}
              >
                {b}
              </button>
            ))}
          </div>
          {visibleBooks.map((b: string, n: number) => {
            const rows = visible.filter(([i]) => bookOf(i) === n);
            return rows.length ? (
              <div key={b} className="ct-sefer">
                <h3>{b}</h3>
                <div className="ct-portions">
                  {rows.map(([i, t]) => (
                    <Link
                      key={t.id}
                      href={hrefFor(t.id) as never}
                      className={c.current.has(i) ? 'ct-current' : ''}
                    >
                      <span>
                        <b>{portionTitle(i)}</b>
                        <span lang="he">{hebrew(i)}</span>
                      </span>
                      <small>
                        {c.current.has(i) ? 'This week · ' : ''}
                        {count(t.id)}
                      </small>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null;
          })}
          {!visible.length && (
            <p>
              No matching parsha. <button onClick={() => setQuery('')}>Clear search</button>
            </p>
          )}
        </section>
      )}

      {landing && term && (
        <div className="ct-links">
          {c.categories
            .filter((t) => t.parentId && t.parentId !== c.parsha?.id && hasVisibleCount(t) && topicMatch(t))
            .map((t) => (
              <Link key={t.id} href={hrefFor(t.id) as never}>
                {t.name}
                <small>{count(t.id)}</small>
              </Link>
            ))}
        </div>
      )}

      {active && (
        <StructuredCategoryBrowser
          categoryId={active.id}
          categoryName={label(active)}
          description={active.description}
          recordings={activeRecordings}
          basePath={basePath}
          rootTitle={rootTitle}
          parentCrumb={parent ? { id: parent.id, name: label(parent) } : undefined}
          embedded={!speakerParam && !seriesParam && !autoSingleSeriesView}
          highlightTranscripts={onlyTranscripts}
        />
      )}
    </>
  );
}
