import { Image } from 'expo-image';
import { Link as RouterLink, useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { useListener } from '@/components/listener-provider';
import { RangeSlider } from '@/components/slider';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { apiUrl, toListenerRecording } from '@/lib/public-recordings';

const Link: any = RouterLink;
const darcheiTorahLogo = require('@/assets/images/darchei-torah-logo.png');
const neutralCover = require('@/assets/shiur-covers/fallback.png');

function triggerDownload(recordingId: string, title: string) {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = apiUrl(`/api/recordings/${encodeURIComponent(recordingId)}/download`);
  anchor.target = '_blank';
  anchor.rel = 'noopener';
  anchor.download = `${(title || 'darchei-torah').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.mp3`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

type Recording = { id: string; name: string; title?: string; rabbiId?: string | null; rabbiName?: string | null; category?: string; categoryId?: string | null; description?: string; streamUrl: string; coverUrl?: string | null; createdTime?: string | null; durationSeconds?: number | null };
type DriveFolder = { id: string; name: string; parentId: string };
type Rabbi = { id: string; name: string; description?: string; photoUrl?: string | null; featured?: boolean };
type Category = { id: string; name: string; description?: string };
type HomePayload = { recordings?: Recording[]; folders?: DriveFolder[]; rabbis?: Rabbi[]; categories?: Category[]; featuredShiurim?: Recording[]; newThisWeek?: Recording[]; trending?: Recording[] };
type FolderPayload = { folder?: DriveFolder; recordings?: Recording[]; folders?: DriveFolder[]; error?: string };

function Cover({ recording, large = false, mobile = false }: { recording: Recording; large?: boolean; mobile?: boolean }) {
  const coverStyle = StyleSheet.flatten([styles.cover, large && styles.coverLarge, mobile && styles.coverLargeMobile]);
  return recording.coverUrl ? <Image contentFit="cover" source={{ uri: apiUrl(recording.coverUrl) }} style={coverStyle} /> : <View style={StyleSheet.flatten([coverStyle, styles.coverFallback])}><Image source={neutralCover} style={styles.coverLogo} /><Text style={styles.coverCaption}>Audio recording</Text></View>;
}

function PublicHeader({ query, setQuery }: { query: string; setQuery: (value: string) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { activeRecording } = useListener();
  const { width } = useWindowDimensions();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const isMobile = hydrated && width < 760;
  const navItems = [
    { href: '/', label: 'Home' },
    { href: '/explore', label: 'Browse' },
    { href: '/search', label: 'Search' },
    { href: '/favorites', label: 'Library' },
    { href: '/rabbis', label: 'Rabbis' },
    { href: '/categories', label: 'Categories' },
    { href: '/collections', label: 'Collections' },
  ] as const;

  return (
    <View style={styles.header}>
      <Link href="/" asChild>
        <Pressable style={styles.brandPressable}>
          <Image source={darcheiTorahLogo} style={styles.logoImage} />
          <View style={styles.brandTextWrap}>
            <Text style={styles.logo}>Darchei</Text>
            <Text style={styles.logoAccent}>Torah</Text>
          </View>
        </Pressable>
      </Link>

      <View style={styles.nav}>
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.href === '/' && pathname === '/');
          return (
            <Link key={item.href} href={item.href as never} asChild>
              <Pressable style={StyleSheet.flatten([styles.navItem, isActive && styles.navItemActive])}>
                <Text style={[styles.navText, isActive && styles.navTextActive]}>{item.label}</Text>
              </Pressable>
            </Link>
          );
        })}
        {activeRecording && (
          <Pressable onPress={() => router.push('/player' as never)} style={styles.playerLinkButton}>
            <Text style={styles.playerLink}>Now playing</Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.search, isMobile && styles.searchMobile]}>
        <Text style={styles.searchIcon}>⌕</Text>
        <TextInput
          accessibilityLabel="Search shiurim"
          onChangeText={setQuery}
          onSubmitEditing={() => query.trim() && router.push(`/search?q=${encodeURIComponent(query.trim())}` as never)}
          placeholder="Search shiurim"
          placeholderTextColor="#7d8ca3"
          style={styles.searchInput}
          value={query}
        />
      </View>
    </View>
  );
}

function SectionTitle({ title, link }: { title: string; link?: string }) {
  return <View style={styles.sectionTitleRow}><Text style={styles.sectionTitle}>{title}</Text>{link && <Link href={link as never}><Text style={styles.viewAll}>View all</Text></Link>}</View>;
}

function RecordingCard({ recording }: { recording: Recording }) {
  const { play, activeRecording, status, isFavorite, toggleFavorite, addToQueue } = useListener();
  const active = activeRecording?.id === recording.id;
  const recordingListener = toListenerRecording(recording);

  return (
    <View style={styles.recordingCard}>
      <Link href={`/recordings/${recording.id}` as never} asChild>
        <Pressable>
          <Cover recording={recording} />
        </Pressable>
      </Link>

      <View style={styles.cardBody}>
        <Text style={styles.cardCategory}>{recording.category || 'Torah'}</Text>
        <Text numberOfLines={2} style={styles.cardTitle}>{normalizeRecordingTitle(recording.title || recording.name)}</Text>
        <Text numberOfLines={1} style={styles.cardMeta}>{recording.rabbiName || 'Darchei Torah'}{recording.durationSeconds ? ` · ${formatDuration(recording.durationSeconds)}` : ''}</Text>

        <View style={styles.cardActions}>
          <Pressable
            accessibilityLabel={`${active && status.playing ? 'Pause' : 'Play'} ${normalizeRecordingTitle(recording.title || recording.name)}`}
            onPress={() => play(recordingListener, [recordingListener])}
            style={styles.cardPlay}
          >
            <Text style={styles.playIcon}>{active && status.playing ? 'Ⅱ' : '▶'}</Text>
          </Pressable>

          <Pressable accessibilityLabel={isFavorite(recording.id) ? 'Remove from favorites' : 'Add to favorites'} onPress={() => toggleFavorite(recording.id)}>
            <Text style={styles.favorite}>{isFavorite(recording.id) ? '★' : '☆'}</Text>
          </Pressable>

          <Pressable accessibilityLabel="Add to queue" onPress={() => addToQueue(recordingListener)}>
            <Text style={styles.queue}>＋</Text>
          </Pressable>

          <Pressable accessibilityLabel="Download recording" onPress={() => triggerDownload(recording.id, normalizeRecordingTitle(recording.title || recording.name))}>
            <Text style={styles.download}>↓</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function formatMinutesLabel(value: number) {
  const minutes = Math.max(0, Math.round(value));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (remainder === 0) return hours === 1 ? '1 hr' : `${hours} hr`;
  return `${hours === 1 ? '1 hr' : `${hours} hr`} ${remainder} min`;
}

function TimeFrameBuilder({ recordings }: { recordings: Recording[] }) {
  const { playAll } = useListener();
  const [minutes, setMinutes] = useState(35);
  const [session, setSession] = useState<Recording[]>([]);
  const known = recordings.filter((recording) => Number(recording.durationSeconds) > 0);

  const build = () => {
    const targetSeconds = minutes * 60;
    const candidates = known
      .map((recording) => ({ recording, duration: Math.round(Number(recording.durationSeconds || 0)) }))
      .filter((entry) => entry.duration > 0)
      .sort((a, b) => b.duration - a.duration);

    const preferredLower = targetSeconds - 3 * 60;
    const preferredUpper = targetSeconds + 3 * 60;
    const maxBudget = targetSeconds + 10 * 60;
    const states = new Map<number, { total: number; items: Recording[] }>([[0, { total: 0, items: [] }]]);

    for (const entry of candidates) {
      const nextStates = new Map(states);
      for (const [sum, state] of states.entries()) {
        const nextTotal = sum + entry.duration;
        if (nextTotal > maxBudget || state.items.some((item) => item.id === entry.recording.id)) continue;
        const items = [...state.items, entry.recording];
        const existing = nextStates.get(nextTotal);
        const candidate = { total: nextTotal, items };
        const shouldReplace = !existing || items.length > existing.items.length || (items.length === existing.items.length && Math.abs(targetSeconds - nextTotal) < Math.abs(targetSeconds - existing.total));
        if (shouldReplace) nextStates.set(nextTotal, candidate);
      }
      for (const [key, value] of nextStates.entries()) states.set(key, value);
    }

    const feasible = Array.from(states.values())
      .filter((state) => state.items.length > 0)
      .map((state) => ({ ...state, distance: Math.abs(targetSeconds - state.total), insidePreferred: state.total >= preferredLower && state.total <= preferredUpper }))
      .sort((a, b) => {
        if (a.insidePreferred !== b.insidePreferred) return Number(a.insidePreferred) ? -1 : 1;
        if (a.distance !== b.distance) return a.distance - b.distance;
        const excessA = Math.max(0, a.total - targetSeconds);
        const excessB = Math.max(0, b.total - targetSeconds);
        if (excessA !== excessB) return excessA - excessB;
        return b.total - a.total;
      });

    setSession(feasible.length ? feasible[0].items : []);
  };

  const sessionMinutes = session.reduce((total, recording) => total + Number(recording.durationSeconds || 0), 0) / 60;

  return (
    <View style={styles.sessionCard}>
      <Text style={styles.sessionEyebrow}>TIME FRAME</Text>
      <Text style={styles.sessionTitle}>Build My Listening Session</Text>
      <Text style={styles.sessionDescription}>{formatMinutesLabel(minutes)} available</Text>
      <RangeSlider
        value={minutes}
        min={5}
        max={120}
        step={1}
        onChange={setMinutes}
        label="How much time do you have?"
        showValue
        formatter={(value) => formatMinutesLabel(value)}
        trackStyle={styles.timeTrack}
        fillStyle={styles.timeFill}
        thumbStyle={styles.timeThumb}
        labelStyle={styles.sessionSliderLabel}
        valueStyle={styles.sessionSliderValue}
      />
      <Pressable onPress={build} style={styles.sessionButton}>
        <Text style={styles.sessionButtonText}>Build My Listening Session</Text>
      </Pressable>
      {session.length > 0 && (
        <>
          <Text style={styles.sessionResult}>Your {minutes}-minute session · {sessionMinutes.toFixed(1)} minutes</Text>
          <View style={styles.sessionList}>
            {session.map((recording) => <Text key={recording.id} style={styles.sessionItem}>{normalizeRecordingTitle(recording.title || recording.name)} · {formatDuration(Number(recording.durationSeconds))}</Text>)}
          </View>
          <Pressable onPress={() => playAll(session.map(toListenerRecording))} style={styles.sessionPlay}>
            <Text style={styles.sessionPlayText}>Play session</Text>
          </Pressable>
        </>
      )}
      {known.length === 0 && <Text style={styles.sessionHint}>Duration data is not available for enough recordings yet.</Text>}
    </View>
  );
}

function Shelf({ title, recordings, link }: { title: string; recordings: Recording[]; link?: string }) {
  if (!recordings.length) return null;
  return <View style={styles.section}><SectionTitle title={title} link={link} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>{recordings.map((recording) => <RecordingCard key={recording.id} recording={recording} />)}</ScrollView></View>;
}

function RabbiCard({ rabbi }: { rabbi: Rabbi }) {
  return <Link href={`/rabbis/${rabbi.id}` as never} asChild><Pressable style={styles.rabbiCard}>{rabbi.photoUrl ? <Image contentFit="cover" source={{ uri: apiUrl(rabbi.photoUrl) }} style={styles.rabbiPhoto} /> : <View style={[styles.rabbiPhoto, styles.rabbiFallback]}><Text style={styles.rabbiInitials}>{rabbi.name.slice(0, 2).toUpperCase()}</Text></View>}<Text numberOfLines={1} style={styles.rabbiName}>{rabbi.name}</Text><Text numberOfLines={2} style={styles.rabbiDescription}>{rabbi.description || 'Explore this Rabbi\'s shiurim'}</Text></Pressable></Link>;
}

function FolderCard({ folder, onPress }: { folder: DriveFolder; onPress: () => void }) {
  return <Pressable accessibilityLabel={`Open Rabbi profile ${folder.name}`} onPress={onPress} style={folderStyles.folderCard}><Text style={folderStyles.folderIcon}>◉</Text><Text numberOfLines={2} style={folderStyles.folderName}>{folder.name}</Text><Text style={folderStyles.folderDescription}>Rabbi profile · recordings</Text></Pressable>;
}

function FolderSection({ folders, onOpen }: { folders: DriveFolder[]; onOpen: (folder: DriveFolder) => void }) {
  if (!folders.length) return null;
  return <View style={styles.section}><SectionTitle title="Recordings" /><View style={folderStyles.folderGrid}>{folders.map((folder) => <FolderCard key={folder.id} folder={folder} onPress={() => onOpen(folder)} />)}</View></View>;
}

function PublicFolderView({ folderId }: { folderId: string }) {
  const router = useRouter();
  const [payload, setPayload] = useState<FolderPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setPayload(null); setError(null); fetch(apiUrl(`/api/recordings/folder/${encodeURIComponent(folderId)}`)).then(async (response) => { const value = await response.json() as FolderPayload; if (!response.ok) throw new Error(value.error || 'Unable to load the folder'); setPayload(value); }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load the folder')); }, [folderId]);
  const openFolder = (folder: DriveFolder) => router.push(`/?folder=${encodeURIComponent(folder.id)}` as never);
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}><PublicHeader query="" setQuery={() => {}} /><Pressable accessibilityLabel="Back to recordings" onPress={() => router.back()} style={folderStyles.backButton}><Text style={folderStyles.backText}>← Back</Text></Pressable>{!payload && !error && <View style={styles.state}><ActivityIndicator color="#b56a3b" size="large" /></View>}{error && <View style={styles.state}><Text style={styles.stateTitle}>The folder is unavailable</Text><Text style={styles.stateText}>{error}</Text></View>}{payload && <><Text style={styles.pageEyebrow}>RECORDINGS</Text><Text style={styles.pageTitle}>{payload.folder?.name || 'Folder'}</Text>{Boolean(payload.folders?.length) && <View style={styles.section}><SectionTitle title="Folders" /><View style={folderStyles.folderGrid}>{payload.folders?.map((folder) => <FolderCard key={folder.id} folder={folder} onPress={() => openFolder(folder)} />)}</View></View>}<View style={styles.section}><SectionTitle title="Recordings" /><View style={styles.recordingGrid}>{(payload.recordings || []).map((recording) => <RecordingCard key={recording.id} recording={recording} />)}</View>{!payload.recordings?.length && !payload.folders?.length && <Text style={styles.stateText}>This folder is empty.</Text>}</View></>}</View></ScrollView>;
}

const folderStyles = StyleSheet.create({ backButton: { marginTop: 28 }, backText: { color: '#1d4ea8', fontSize: 14, fontWeight: '700' }, folderGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 }, folderCard: { backgroundColor: '#ffffff', borderColor: '#dfeaf7', borderRadius: 16, borderWidth: 1, minHeight: 118, padding: 16, width: 220 }, folderIcon: { color: '#2d6cdf', fontSize: 22, fontWeight: '800' }, folderName: { color: '#142950', fontSize: 18, fontWeight: '700', marginTop: 12 }, folderDescription: { color: '#6a7e9b', fontSize: 12, marginTop: 6 } });

export function PublicHome() {
  const [payload, setPayload] = useState<HomePayload | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { positions } = useListener();
  const { width } = useWindowDimensions();
  const [hydrated, setHydrated] = useState(false);
  const folderParam = useLocalSearchParams<{ folder?: string }>().folder;
  const folderId = Array.isArray(folderParam) ? folderParam[0] : folderParam;
  useEffect(() => setHydrated(true), []);
  useEffect(() => { if (folderId) return; fetch(apiUrl('/api/home')).then(async (response) => { const value = await response.json() as HomePayload & { error?: string }; if (!response.ok) throw new Error(value.error || 'Unable to load the library'); setPayload(value); }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load the library')).finally(() => setLoading(false)); }, [folderId]);
  const router = useRouter();
  const recordings = payload?.recordings || [];
  const continueListening = useMemo(() => Object.keys(positions).sort((a, b) => positions[b] - positions[a]).map((id) => recordings.find((recording) => recording.id === id)).filter((recording): recording is Recording => Boolean(recording)), [positions, recordings]);
  const featured = payload?.featuredShiurim?.[0] || recordings[0];
  if (folderId) return <PublicFolderView folderId={folderId} />;
  const isMobile = hydrated && width < 700;
  const isNarrow = hydrated && width < 600;
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={[styles.shell, isNarrow && styles.shellMobile]}><PublicHeader query={query} setQuery={setQuery} />  {loading ? <View style={styles.state}><ActivityIndicator color="#b56a3b" size="large" /><Text style={styles.stateText}>Loading the library</Text></View> : error ? <View style={styles.state}><Text style={styles.stateTitle}>The library is unavailable</Text><Text style={styles.stateText}>{error}</Text></View> : <><TimeFrameBuilder recordings={recordings} />{featured && <View style={[styles.hero, isMobile && styles.heroMobile]}><Cover recording={featured} large mobile={isMobile} /><View style={[styles.heroCopy, isMobile && styles.heroCopyMobile]}><Text style={styles.eyebrow}>FEATURED SHIUR</Text>  <Text style={[styles.heroTitle, isMobile && styles.heroTitleMobile]}>{normalizeRecordingTitle(featured.title || featured.name)}</Text><Text style={styles.heroMeta}>{featured.rabbiName || 'Darchei Torah'}{featured.category ? `  ·  ${featured.category}` : ''}</Text><Text numberOfLines={3} style={styles.heroDescription}>{featured.description || 'Make space for Torah with Darchei Torah.'}</Text><View style={styles.heroAction}><RecordingCard recording={featured} /></View></View></View>}{Boolean(payload?.rabbis?.length) ? <View style={styles.section}><SectionTitle title="Rabbis" link="/rabbis" /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>{(payload?.rabbis || []).map((rabbi) => <RabbiCard key={rabbi.id} rabbi={rabbi} />)}</ScrollView></View> : <FolderSection folders={payload?.folders || []} onOpen={(folder) => router.push(`/?folder=${encodeURIComponent(folder.id)}` as never)} />}<Shelf title="Continue Listening" recordings={continueListening} /><Shelf title="New This Week" recordings={payload?.newThisWeek || []} /><Shelf title="Trending" recordings={payload?.trending || []} /><View style={styles.section}><SectionTitle title="Explore Categories" link="/categories" /><View style={styles.categoryGrid}>{(payload?.categories || []).map((category) => <Link key={category.id} href={`/categories/${category.id}`} asChild><Pressable style={styles.categoryCard}><Text style={styles.categoryName}>{category.name}</Text><Text numberOfLines={2} style={styles.categoryDescription}>{category.description || 'Browse shiurim'}</Text></Pressable></Link>)}</View></View></>}</View></ScrollView>;}

export function PublicRecordingList({ title, description, recordings }: { title: string; description?: string; recordings: Recording[] }) {
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}><PublicHeader query="" setQuery={() => {}} /><Text style={styles.pageEyebrow}>DARchei Torah</Text><Text style={styles.pageTitle}>{title}</Text>{description && <Text style={styles.pageDescription}>{description}</Text>}<View style={styles.recordingGrid}>{recordings.map((recording) => <RecordingCard key={recording.id} recording={recording} />)}</View>{!recordings.length && <Text style={styles.stateText}>No recordings found.</Text>}</View></ScrollView>;
}

export function PublicDirectory({ title, description, items, kind }: { title: string; description: string; items: Array<Rabbi | Category>; kind: 'rabbi' | 'category' | 'collection' }) {
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}><PublicHeader query="" setQuery={() => {}} /><Text style={styles.pageEyebrow}>DARCHEI TORAH</Text><Text style={styles.pageTitle}>{title}</Text><Text style={styles.pageDescription}>{description}</Text>{kind === 'rabbi' ? <View style={styles.rabbiGrid}>{items.map((item) => <RabbiCard key={item.id} rabbi={item as Rabbi} />)}</View> : <View style={styles.categoryGrid}>{items.map((item) => <Link key={item.id} href={(kind === 'category' ? `/categories/${item.id}` : `/collections/${item.id}`) as never} asChild><Pressable style={styles.categoryCard}><Text style={styles.categoryName}>{item.name}</Text><Text numberOfLines={3} style={styles.categoryDescription}>{item.description || (kind === 'category' ? 'Browse shiurim in this category' : 'Listen to this collection')}</Text></Pressable></Link>)}</View>}</View></ScrollView>;
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#f4f8ff', flex: 1 },
  pageContent: { paddingBottom: 100 },
  shell: { alignSelf: 'center', maxWidth: 1240, paddingHorizontal: 28, width: '100%' },
  shellMobile: { paddingHorizontal: 18 },
  sessionCard: { backgroundColor: '#ffffff', borderColor: '#dfeaf7', borderRadius: 18, borderWidth: 1, marginTop: 24, padding: 18 },
  sessionEyebrow: { color: '#2d6cdf', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  sessionTitle: { color: '#142950', fontSize: 22, fontWeight: '800', marginTop: 6 },
  sessionDescription: { color: '#5b6e8d', fontSize: 14, marginTop: 5 },
  sessionOptions: { gap: 7, paddingVertical: 14 },
  sessionOption: { backgroundColor: '#f4f8ff', borderColor: '#dfeaf7', borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8 },
  sessionOptionActive: { backgroundColor: '#2d6cdf', borderColor: '#2d6cdf' },
  sessionOptionText: { color: '#1d4ea8', fontSize: 12, fontWeight: '700' },
  sessionOptionTextActive: { color: '#ffffff' },
  sessionButton: { alignItems: 'center', backgroundColor: '#142950', borderRadius: 10, minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  sessionButtonText: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  sessionResult: { color: '#2d6cdf', fontSize: 13, fontWeight: '700', marginTop: 14 },
  sessionList: { marginTop: 8 },
  sessionItem: { color: '#415678', fontSize: 12, marginTop: 5 },
  sessionPlay: { alignSelf: 'flex-start', borderColor: '#cfe0ff', borderRadius: 10, borderWidth: 1, marginTop: 12, paddingHorizontal: 14, paddingVertical: 9 },
  sessionPlayText: { color: '#1d4ea8', fontSize: 12, fontWeight: '800' },
  sessionHint: { color: '#7d8ca3', fontSize: 12, marginTop: 12 },
  sessionSliderLabel: { color: '#142950', fontSize: 12, fontWeight: '700' },
  sessionSliderValue: { color: '#2d6cdf', fontSize: 13, fontWeight: '800' },
  timeTrack: { backgroundColor: '#dfeaf7', borderRadius: 999, height: 16, marginTop: 12 },
  timeFill: { backgroundColor: '#2d6cdf', borderRadius: 999 },
  timeThumb: { backgroundColor: '#ffffff', borderColor: '#2d6cdf', borderWidth: 3 },
  header: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderBottomColor: '#dfeaf7',
    borderBottomWidth: 1,
    borderRadius: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 18,
    minHeight: 92,
    paddingHorizontal: 18,
    paddingVertical: 16,
    shadowColor: '#7a9bc4',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  brandPressable: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  logoImage: { height: 42, width: 42 },
  brandTextWrap: { alignItems: 'flex-start', flexDirection: 'row', flexWrap: 'wrap' },
  logo: { color: '#142950', fontSize: 23, fontWeight: '700' },
  logoAccent: { color: '#2d6cdf', fontSize: 23, fontWeight: '700' },
  tagline: { color: '#7d8ca3', fontSize: 11, marginTop: 2 },
  nav: { alignItems: 'center', flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginHorizontal: 8 },
  navItem: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  navItemActive: { backgroundColor: '#eaf3ff' },
  navText: { color: '#415678', fontSize: 13, fontWeight: '600' },
  navTextActive: { color: '#1d4ea8', fontWeight: '700' },
  playerLinkButton: { borderColor: '#cfe0ff', borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  playerLink: { color: '#1d4ea8', fontSize: 12, fontWeight: '700' },
  search: { alignItems: 'center', backgroundColor: '#f5f9ff', borderColor: '#dfeaf7', borderRadius: 14, borderWidth: 1, flexDirection: 'row', height: 46, paddingHorizontal: 12, width: 220 },
  searchMobile: { flexBasis: '100%', width: '100%' },
  searchIcon: { color: '#2d6cdf', fontSize: 22, marginRight: 7 },
  searchInput: { color: '#142950', flex: 1, fontSize: 13 },
  hero: {
    backgroundColor: '#edf5ff',
    borderColor: '#dfeaf7',
    borderRadius: 28,
    borderWidth: 1,
    flexDirection: 'row',
    marginTop: 32,
    minHeight: 250,
    overflow: 'hidden',
    shadowColor: '#7a9bc4',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
  },
  heroMobile: { flexDirection: 'column' },
  cover: { backgroundColor: '#dfeaf7', height: 154, width: 154 },
  coverLarge: { height: '100%', minHeight: 250, width: '34%' },
  coverLargeMobile: { minHeight: 210, width: '100%' },
  coverFallback: { alignItems: 'center', backgroundColor: '#edf5ff', justifyContent: 'center' },
  coverLogo: { height: 52, width: 52 },
  coverMark: { color: '#2d6cdf', fontFamily: 'serif', fontSize: 44, fontWeight: '700' },
  coverCaption: { color: '#1f3f75', fontSize: 10, marginTop: 8 },
  heroCopy: { flex: 1, justifyContent: 'center', padding: 38 },
  heroCopyMobile: { padding: 24 },
  heroTitle: { color: '#142950', fontSize: 31, fontWeight: '800', lineHeight: 37, marginTop: 12 },
  heroTitleMobile: { fontSize: 27, lineHeight: 33 },
  eyebrow: { color: '#2d6cdf', fontSize: 11, fontWeight: '800', letterSpacing: 1.7 },
  heroMeta: { color: '#4c688d', fontSize: 14, marginTop: 12 },
  heroDescription: { color: '#415678', fontSize: 15, lineHeight: 23, marginTop: 16, maxWidth: 540 },
  heroAction: { marginTop: 20 },
  section: { marginTop: 42 },
  sectionTitleRow: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  sectionTitle: { color: '#142950', fontSize: 25, fontWeight: '800' },
  viewAll: { color: '#2d6cdf', fontSize: 12, fontWeight: '700' },
  shelf: { gap: 16, paddingVertical: 6 },
  recordingCard: {
    backgroundColor: '#ffffff',
    borderColor: '#dfeaf7',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    width: 220,
    shadowColor: '#b9cfe8',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
  },
  cardBody: { minHeight: 138, padding: 14 },
  cardCategory: { color: '#2d6cdf', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  cardTitle: { color: '#142950', fontSize: 17, fontWeight: '700', lineHeight: 21, marginTop: 7 },
  cardMeta: { color: '#6a7e9b', fontSize: 12, marginTop: 6 },
  cardActions: { alignItems: 'center', flexDirection: 'row', gap: 14 },
  cardPlay: { alignItems: 'center', backgroundColor: '#2d6cdf', borderRadius: 999, height: 36, justifyContent: 'center', marginTop: 10, width: 36 },
  favorite: { color: '#2d6cdf', fontSize: 22, marginTop: 9 },
  queue: { color: '#4c688d', fontSize: 22, marginTop: 8 },
  download: { color: '#1d4ea8', fontSize: 20, marginTop: 8 },
  playIcon: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  rabbiCard: {
    backgroundColor: '#ffffff',
    borderColor: '#dfeaf7',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    width: 210,
    shadowColor: '#b9cfe8',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
  },
  rabbiPhoto: { backgroundColor: '#dfeaf7', height: 142, width: '100%' },
  rabbiFallback: { alignItems: 'center', justifyContent: 'center' },
  rabbiInitials: { color: '#2d6cdf', fontSize: 38, fontWeight: '800' },
  rabbiName: { color: '#142950', fontSize: 18, fontWeight: '700', marginTop: 11 },
  rabbiDescription: { color: '#6a7e9b', fontSize: 12, lineHeight: 17, marginTop: 4 },
  rabbiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 },
  categoryCard: { backgroundColor: '#ffffff', borderColor: '#dfeaf7', borderLeftColor: '#2d6cdf', borderLeftWidth: 3, borderRadius: 16, borderWidth: 1, minHeight: 88, padding: 16, width: 220 },
  categoryName: { color: '#142950', fontSize: 18, fontWeight: '700' },
  categoryDescription: { color: '#5b6e8d', fontSize: 12, marginTop: 8 },
  recordingGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 28 },
  pageEyebrow: { color: '#2d6cdf', fontSize: 11, fontWeight: '800', letterSpacing: 1.7, marginTop: 44 },
  pageTitle: { color: '#142950', fontSize: 42, fontWeight: '800', marginTop: 8 },
  pageDescription: { color: '#5b6e8d', fontSize: 15, lineHeight: 23, marginTop: 12, maxWidth: 650 },
  state: { alignItems: 'center', minHeight: 360, justifyContent: 'center' },
  stateTitle: { color: '#142950', fontSize: 24, fontWeight: '800', marginTop: 15 },
  stateText: { color: '#5b6e8d', fontSize: 14, marginTop: 12, textAlign: 'center' },
});