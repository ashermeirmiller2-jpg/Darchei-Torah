import { triggerDownload } from '@/lib/download-recording';
import { BatchDownloadButtons } from '@/components/batch-download-buttons';
import { getCachedShiurSummary, loadShiurSummaries, subscribeShiurSummaries, type ShiurSummary } from '@/lib/shiur-insights';
import { RabbiGallery } from './rabbi-gallery';
import { TopicTiles } from './category-tiles';
import { ContributorFooter } from '@/components/contributor-footer';
import { useRecordingSort } from '@/components/recording-sort';
import { StackBrowser } from '@/components/stack-browser';
import { Image } from 'expo-image';
import { Link as RouterLink, useFocusEffect, useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createElement, useCallback, useEffect, useMemo, useRef, useState, memo, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { getShiurSkipSeconds, useListenerActions, useListenerLibrary, useListenerPlayback } from '@/components/listener-provider';
import { RangeSlider } from '@/components/slider';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { fetchPublicJson, getCachedPublicJson } from '@/lib/public-api-cache';
import { getInstantFolder, getInstantHome, loadFullCatalogSnapshot, subscribeCatalogUpdate } from '@/lib/instant-catalog';
import { getSavedCatalogFolder } from '@/lib/public-catalog-fallback';
import { directoryFor, countLabel, printableCountLabel } from '@/lib/category-catalog';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { prefetchTranscript, usePlayShiurForStudy, useShiurStudy } from '@/components/shiur-study';
import { CHANUKAH_CATEGORY_HREF, isChanukahLabel } from '@/lib/chanukah-topic';
import { apiUrl, normalizeRabbiDescription, toListenerRecording } from '@/lib/public-recordings';
import { registerAudioWarmElement, warmAudioBatch, warmAudioSource } from '@/lib/audio-player';
import { recordingBrowseHref, RecordingRabbiLabel, RecordingTopicLabel } from '@/components/recording-browse-metadata';
import { buildListeningSession } from '@/lib/listening-session';
import { groupParshaRecordings } from '@/lib/parsha-groups';
import { useThemeMode } from '@/lib/theme-mode';
import { publicDesign as design } from '@/constants/public-design';
import { PublicIcon } from '@/components/public-icon';

const Link: any = RouterLink;
const shivtiLogo = require('@/assets/images/shivti-logo.png');
const analyticsVisitorKey = 'shivti.analytics.visitor';

function trackPublicPage(pathname: string) {
  if (!pathname || pathname.startsWith('/admin')) return;
  if (typeof window !== 'undefined' && ['127.0.0.1', 'localhost'].includes(window.location?.hostname || '')) return;
  const run = async () => {
    try {
      let visitorId = await AsyncStorage.getItem(analyticsVisitorKey);
      if (!visitorId) {
        visitorId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 32);
        await AsyncStorage.setItem(analyticsVisitorKey, visitorId);
      }
      const eventId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.slice(0, 24);
      await fetch(apiUrl('/api/analytics/pageview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId, eventId, pagePath: pathname }),
      });
    } catch {
      // Analytics must never block public navigation.
    }
  };
  if (typeof setTimeout !== 'undefined') setTimeout(() => { void run(); }, 1200);
}


export type Recording = { modifiedTime?: string | null; updatedAt?: string | null; recordedAt?: string | null; hotlineId?: string | null; id: string; name: string; title?: string; rabbiId?: string | null; rabbiName?: string | null; rabbiPhotoUrl?: string | null; category?: string; categoryId?: string | null; categoryPath?: Array<{ id: string; name: string }>; folderPath?: Array<{ id: string; name: string }>; description?: string; streamUrl: string; coverUrl?: string | null; createdTime?: string | null; recordedDateLabel?: string | null; durationSeconds?: number | null; shiurStartSeconds?: number | null; shiurSkipEnabled?: boolean };
type DriveFolder = { id: string; name: string; parentId: string };
type Rabbi = { id: string; name: string; description?: string; photoUrl?: string | null; featured?: boolean };
type Category = { id: string; name: string; imageUrl?: string | null; description?: string; parentId?: string | null; calendarDate?: string | null; calendarTime?: string | null; timeZone?: string };
type CarouselItem = { id: string; kind: string; title: string; altText?: string; subtitle?: string; coverUrl?: string | null; recordingId?: string | null; countdownAt?: string | null; link?: string | null };
type HomePayload = { nextParshaChangeAt?: string; holidayShelves?: { name: string; recordings: Recording[] }[]; recordings?: Recording[]; folders?: DriveFolder[]; rabbis?: Rabbi[]; categories?: Category[]; featuredShiurim?: Recording[]; dateFeaturedShiurim?: Recording[]; thisWeekParsha?: string[] | null; thisWeekParshaName?: string | null; thisWeekParshaRecordings?: Recording[]; newThisWeek?: Recording[]; trending?: Recording[]; carousel?: CarouselItem[] };
type FolderPayload = { folder?: DriveFolder; recordings?: Recording[]; folders?: DriveFolder[]; error?: string };

const Cover = memo(function Cover({ recording, large = false, mobile = false }: { recording: Recording; large?: boolean; mobile?: boolean }) {
  const coverStyle = StyleSheet.flatten([styles.cover, large && styles.coverLarge, mobile && styles.coverLargeMobile]);
  const artworkUrls = [recording.coverUrl, recording.rabbiPhotoUrl].filter((url, index, values): url is string => Boolean(url) && values.indexOf(url) === index);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const artworkUrl = artworkUrls.find((url) => url !== failedUrl);
  const imageSource = artworkUrl ? { uri: apiUrl(artworkUrl) } : null;
  if (!imageSource) return <BrandedCover style={coverStyle} />;
  return (
    <View style={coverStyle}>
      <View style={styles.coverLoading} />
      {Platform.OS === 'web' ? (
        <img
          alt=""
          decoding="async"
          loading="eager"
          onError={() => setFailedUrl(artworkUrl || null)}
          src={imageSource.uri}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top', display: 'block' }}
        />
      ) : (
        <Image
          cachePolicy="memory-disk"
          contentFit="cover"
          contentPosition="top"
          onError={() => setFailedUrl(artworkUrl || null)}
          source={imageSource}
          style={styles.coverImage}
          transition={0}
        />
      )}
    </View>
  );
});

function BrandedCover({ style }: { style: object }) {
  return <View style={[style, styles.coverFallback]}><Image contentFit="contain" source={shivtiLogo} style={styles.coverLogo} /><Text style={styles.coverCaption}>Shivti · Shiurim</Text></View>;
}


// Real Mipiv logo (cropped from Asher's logo file, embedded) with the pen's
// gold waveform animated over the nib slit.
const mipivLogoDataUri = 'data:image/webp;base64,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';
function MipivBadge() {
  if (Platform.OS !== 'web') return null;
  const wave = (d: string) => d;
  const html =
    '<div style="display:flex;align-items:center;gap:8px;background:#171713;border:1px solid #3a3527;border-radius:12px;padding:5px 12px 5px 8px" title="Transcribed by Mipiv">' +
    '<span style="color:#c9a45c;font-size:9px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;white-space:nowrap">Transcribed<br/>by</span>' +
    '<span style="position:relative;display:inline-block;width:118px;height:37px;overflow:hidden;border-radius:6px">' +
    `<img src="${mipivLogoDataUri}" alt="Mipiv logo" style="width:118px;height:37px;object-fit:cover;display:block"/>` +
    '<svg viewBox="0 0 118 37" style="position:absolute;inset:0;width:118px;height:37px" aria-hidden="true">' +
    '<path fill="none" stroke="#e8c476" stroke-width="2.4" stroke-linecap="round" d="M17 4 C15 10, 21 13, 17 18 C13 23, 20 26, 17 33">' +
    '<animate attributeName="d" dur="1.6s" repeatCount="indefinite" values="' +
    wave('M17 4 C15 10, 21 13, 17 18 C13 23, 20 26, 17 33') + ';' +
    wave('M17 4 C20 9, 13 12, 18 18 C22 23, 14 27, 17 33') + ';' +
    wave('M17 4 C14 11, 22 14, 16 19 C12 24, 19 25, 17 33') + ';' +
    wave('M17 4 C15 10, 21 13, 17 18 C13 23, 20 26, 17 33') + '"/>' +
    '</path></svg></span></div>';
  return createElement('div', { dangerouslySetInnerHTML: { __html: html } });
}

export const PublicHeader = memo(function PublicHeader({ query: value, setQuery: update, hideSearch = false }: { query?: string; setQuery?: (value: string) => void; hideSearch?: boolean } = {}) {
  const [localQuery, setLocalQuery] = useState('');
  const query = value ?? localQuery;
  const setQuery = update ?? setLocalQuery;
  const router = useRouter();
  const pathname = usePathname();
  const { activeRecording } = useListenerPlayback();
  const { width } = useWindowDimensions();
  const [hydrated, setHydrated] = useState(false);
  const [themeMode, toggleTheme] = useThemeMode();
  const searchInputRef = useRef<TextInput>(null);
  useEffect(() => setHydrated(true), []);
  useEffect(() => { trackPublicPage(pathname); }, [pathname]);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      const isSlash = e.key === '/' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey;
      if (!isCmdK && !isSlash) return;
      e.preventDefault();
      if (hideSearch) {
        const heroInput = document.querySelector<HTMLInputElement>('[data-shivti-search="hero"] input');
        if (heroInput) { heroInput.focus(); heroInput.select(); return; }
      }
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hideSearch]);
  const isMobile = hydrated && width < 760;
  const effectiveDark = hydrated && themeMode === 'dark';
  const submitSearch = () => {
    const normalizedQuery = query.trim();
    if (normalizedQuery) router.push(`/search?q=${encodeURIComponent(normalizedQuery)}` as never);
  };
  const navItems = [
    { href: '/', label: 'Home' },
    { href: '/favorites', label: 'Library' },
    { href: '/rabbis', label: 'Rabbis' },
    { href: '/categories', label: 'Categories' },
    { href: '/printable', label: 'Printable Shiurim' },
    // Hidden from nav until more dafim are indexed; /daf remains intact and searchable via /search.
    { href: '/stories', label: 'Stories' },
  ] as const;

  const warmNav = (href: string) => {
    void loadFullCatalogSnapshot();
    if (href === '/rabbis') void fetchPublicJson('/api/rabbis').catch(() => {});
  };

  return (
    <View style={[styles.header, isMobile && styles.headerMobile]}>
      <View style={styles.headerTop}>
      <Link href="/" asChild>
        <Pressable style={styles.brandPressable}>
          <Image accessibilityLabel="Shivti logo" contentFit="contain" source={shivtiLogo} style={styles.brandLogo} />
          <View style={styles.brandTextWrap}>
            <Text style={styles.logo}>Shivti</Text>
            <Text style={styles.tagline}>A HOME FOR TORAH</Text>
          </View>
        </Pressable>
      </Link>
      {!isMobile && <MipivBadge />}

      {!hideSearch && (
      <View style={[styles.searchColumn, isMobile && styles.searchMobile]}>
        <View style={[styles.search, styles.searchRinged]} {...(Platform.OS === 'web' ? { dataSet: { shivtiSearch: 'bar' } } : {}) as any}>
          <View style={styles.searchIcon} {...(Platform.OS === 'web' ? { dataSet: { shivtiSearch: 'icon' } } : {}) as any}><PublicIcon name="search" size={18} color={design.colors.accent} /></View>
          <TextInput
            ref={searchInputRef}
            accessibilityLabel="Search shiurim, topics, sources, gedolim, and quotes"
            onChangeText={setQuery}
            onSubmitEditing={submitSearch}
            placeholder={isMobile ? 'Search shiurim, topics…' : 'Search topics, sources, gedolim, daf…  (/)'}
            placeholderTextColor={design.colors.muted}
            style={styles.searchInput}
            value={query}
          />
          {query.length > 0 && (
            <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')} style={styles.searchClear}>
              <Text style={styles.searchClearText}>✕</Text>
            </Pressable>
          )}
          <Pressable accessibilityLabel="Search" onPress={submitSearch} style={styles.searchSubmit} {...(Platform.OS === 'web' ? { dataSet: { shivtiSearch: 'btn' } } : {}) as any}>
            <Text style={styles.searchSubmitText}>Search</Text>
          </Pressable>
        </View>
        {pathname === '/' && (
          <View style={styles.searchCatsRow} aria-label="What you can search">
            <Text style={styles.searchCatsLabel}>Search by:</Text>
            {[
              ['Topics', '/search?q=Shabbos'],
              ['Sources', '/search?q=Berakhot%2010a'],
              ['Gedolim & Stories', '/search?q=Chazon%20Ish'],
              ['Middos', '/search?q=Emunah'],
              ['Daf / Gemara', '/search?q=Kiddushin'],
              ['Parsha', '/search?q=Noach'],
              ['Rabbis', '/rabbis'],
              ['Transcript Quotes', '/search?q=Bitachon'],
            ].map(([label, href]) => (
              <Link key={label} href={href as never} asChild>
                <Pressable accessibilityRole="link" style={styles.searchCatChip} {...(Platform.OS === 'web' ? { dataSet: { shivtiSearch: 'chip' } } : {}) as any}>
                  <Text style={styles.searchCatChipText}>{label}</Text>
                </Pressable>
              </Link>
            ))}
          </View>
        )}
      </View>
      )}
      {Platform.OS === 'web' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={effectiveDark ? 'Switch to light mode' : 'Switch to dark mode'}
          accessibilityState={{ checked: effectiveDark }}
          onPress={toggleTheme}
          style={[styles.navItem, { borderWidth: 1, borderColor: design.colors.border, paddingHorizontal: 11, marginLeft: 8, backgroundColor: effectiveDark ? '#193449' : design.colors.surface }]}
        >
          <Text style={[styles.navText, { color: effectiveDark ? '#7ce3d0' : design.colors.accentInk, fontSize: 13 }]}>
            {effectiveDark ? '☀ Light' : '☾ Dark'}
          </Text>
        </Pressable>
      )}
      </View>
      {isMobile ? (
        <View style={[styles.navScroll, styles.navWrapped]}>
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href === '/favorites' && pathname === '/recent') || (item.href !== '/' && item.href !== '/favorites' && pathname.startsWith(item.href));
            return (
              <Link key={item.href} href={item.href as never} asChild>
                <Pressable onHoverIn={() => warmNav(item.href)} onFocus={() => warmNav(item.href)} accessibilityState={{ selected: isActive }} style={StyleSheet.flatten([styles.navItem, styles.navItemMobile, isActive && styles.navItemActive])}>
                  <Text style={[styles.navText, isActive && styles.navTextActive]}>{item.label}</Text>
                </Pressable>
              </Link>
            );
          })}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar style={styles.navScroll} contentContainerStyle={styles.nav}>
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href === '/favorites' && pathname === '/recent') || (item.href !== '/' && item.href !== '/favorites' && pathname.startsWith(item.href));
            return (
              <Link key={item.href} href={item.href as never} asChild>
                <Pressable onHoverIn={() => warmNav(item.href)} onFocus={() => warmNav(item.href)} accessibilityState={{ selected: isActive }} style={StyleSheet.flatten([styles.navItem, isActive && styles.navItemActive])}>
                  <Text style={[styles.navText, isActive && styles.navTextActive]}>{item.label}</Text>
                </Pressable>
              </Link>
            );
          })}
        </ScrollView>
      )}

    </View>
  );
});

function SectionTitle({ title, link, inverse = false }: { title: string; link?: string; inverse?: boolean }) {
  return <View style={styles.sectionTitleRow}><Text style={[styles.sectionTitle, inverse && styles.sectionTitleInverse]}>{title}</Text>{link && <Link href={link as never}><Text style={styles.viewAll}>View all</Text></Link>}</View>;
}

export function LibraryLoadingState() {
  const waveform = useRef(Array.from({ length: 5 }, () => new Animated.Value(0))).current;
  useEffect(() => {
    const animations = waveform.map((bar, index) => Animated.loop(Animated.sequence([
      Animated.delay(index * 70),
      Animated.timing(bar, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(bar, { toValue: 0.12, duration: 430, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      Animated.delay((waveform.length - index) * 55),
    ])));
    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [waveform]);
  return (
    <View accessibilityLiveRegion="polite" style={styles.libraryLoading}>
      <View accessibilityElementsHidden style={styles.loadingWave}>
        {waveform.map((bar, index) => <Animated.View key={index} style={[styles.loadingWaveBar, { height: [10, 17, 13, 20, 9][index], transform: [{ scaleY: bar.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }] }]} />)}
      </View>
      <Text style={styles.loadingMessage}>מתחיל וגומר— Loading...</Text>
    </View>
  );
}

export const CardPlayButton = memo(function CardPlayButton({ recordingListener, title, small = false }: { recordingListener: ReturnType<typeof toListenerRecording>; title: string; small?: boolean }) {
  const { play } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const playing = activeRecording?.id === recordingListener.id && isPlaying;
  const warmAudio = () => {
    if (Platform.OS === 'web') warmAudioSource(recordingListener.source, 'auto');
  };
  return (
    <Pressable
      accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${title || 'recording'}`}
      onFocus={warmAudio}
      onHoverIn={warmAudio}
      onPress={() => play(recordingListener, [recordingListener])}
      onPressIn={warmAudio}
      style={({ pressed }) => [styles.cardActionButton, small && styles.cardActionButtonSmall, styles.cardPlay, pressed && styles.cardActionPressed]}
    >
      <PublicIcon name={playing ? 'pause' : 'play'} color={design.colors.surface} size={small ? 13 : 15} filled={!playing} />
    </Pressable>
  );
});

export const CardSkipButton = memo(function CardSkipButton({ recordingListener, skipSeconds, small = false }: { recordingListener: ReturnType<typeof toListenerRecording>; skipSeconds: number; small?: boolean }) {
  const { play, seekTo, resumePlayback } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const active = activeRecording?.id === recordingListener.id;
  const warmAudio = () => {
    if (Platform.OS === 'web') warmAudioSource(recordingListener.source, 'auto');
  };
  const skipToShiur = () => {
    if (active) {
      seekTo(skipSeconds);
      if (!isPlaying) resumePlayback();
      return;
    }
    play(recordingListener, [recordingListener], skipSeconds);
  };
  return <Pressable accessibilityLabel={`Skip to Shiur at ${formatDuration(skipSeconds)}`} onFocus={warmAudio} onHoverIn={warmAudio} onPress={skipToShiur} onPressIn={warmAudio} style={({ pressed }) => [styles.cardSkip, small && styles.cardSkipSmall, pressed && styles.cardActionPressed]}><Text style={[styles.cardSkipText, small && styles.cardSkipTextSmall]}>Skip to Shiur</Text></Pressable>;
});

export const CardFavoriteButton = memo(function CardFavoriteButton({ recordingId, small = false }: { recordingId: string; small?: boolean }) {
  const { toggleFavorite } = useListenerActions();
  const { favoriteSet } = useListenerLibrary();
  const favorite = favoriteSet.has(recordingId);
  return (
    <Pressable accessibilityLabel={favorite ? 'Remove from favorites' : 'Add to favorites'} accessibilityState={{ selected: favorite }} onPress={() => toggleFavorite(recordingId)} style={({ pressed }) => [styles.cardActionButton, small && styles.cardActionButtonSmall, favorite && styles.cardActionSelected, pressed && styles.cardActionPressed]}>
      <PublicIcon name="star" size={small ? 14 : undefined} filled={favorite} />
    </Pressable>
  );
});

export const CardQueueButton = memo(function CardQueueButton({ recordingListener, small = false }: { recordingListener: ReturnType<typeof toListenerRecording>; small?: boolean }) {
  const { addToQueue } = useListenerActions();
  const { queueIds } = useListenerPlayback();
  const inQueue = queueIds.has(recordingListener.id);
  return (
    <Pressable accessibilityLabel={inQueue ? 'Added to listening queue' : 'Add to listening queue'} accessibilityState={{ selected: inQueue }} onPress={() => addToQueue(recordingListener)} style={({ pressed }) => [styles.cardActionButton, small && styles.cardActionButtonSmall, inQueue && styles.cardActionSelected, pressed && styles.cardActionPressed]}>
      <PublicIcon name="plus" size={small ? 14 : undefined} />
    </Pressable>
  );
});

export const CardTranscriptButton = memo(function CardTranscriptButton({
  recording,
  recordingListener,
  title,
  collection,
  onOpen,
  small = false,
}: {
  recording: Recording;
  recordingListener: ReturnType<typeof toListenerRecording>;
  title: string;
  collection: boolean;
  onOpen?: () => void;
  small?: boolean;
}) {
  const study = useShiurStudy();
  const playForStudy = usePlayShiurForStudy();
  const warmTranscript = () => {
    if (Platform.OS === 'web') {
      void prefetchTranscript(recording.id).catch(() => {});
      warmAudioSource(recordingListener.source, 'auto');
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Transcript for ${title || 'recording'}`}
      accessibilityState={{ expanded: study.selectedId === recording.id }}
      onHoverIn={warmTranscript}
      onFocus={warmTranscript}
      onPressIn={warmTranscript}
      onPress={event => {
        event.stopPropagation();
        playForStudy(recordingListener);
        // Reveal the non-modal study drawer behind compact collection pickers.
        if (collection) onOpen?.();
        study.open({recordingId: recording.id, title: title || 'Recording', rabbi: recording.rabbiName || undefined, rabbiHref: recordingBrowseHref('rabbis', recording.rabbiId), onPlay: () => playForStudy(recordingListener)}, event.currentTarget);
      }}
      style={({ pressed }) => [styles.cardActionButton, small && styles.cardActionButtonSmall, pressed && styles.cardActionPressed]}
    ><PublicIcon name="transcript" size={small ? 15 : 18} /></Pressable>
  );
});

function extractParshaLabel(recording: Recording): string | null {
  const hay = [
    recording.title || '',
    recording.categoryName || '',
    (recording as { collectionName?: string }).collectionName || '',
    (recording as { folderName?: string }).folderName || '',
  ].join(' · ');
  const en = hay.match(/\b(Par(?:shas|ashas|shat|ashat|sha)\s+[A-Za-z'’-]+(?:\s+(?:Lecha|Sarah|Yosef|Yaakov|Chukosai|Vayeilech|Haazinu|Habracha|Bamidbar|Nitzavim|Masei|Pekudei|Vayakhel))?)\b/i);
  if (en) return en[1].trim();
  const he = hay.match(/(פרשת\s+[\u0590-\u05FF"'׳״]+(?:\s+[\u0590-\u05FF"'׳״]+)?)/u);
  if (he) return he[1].trim();
  return null;
}

function useShiurSummary(id?: string | null): ShiurSummary | null {
  const [summary, setSummary] = useState<ShiurSummary | null>(() => getCachedShiurSummary(id));
  useEffect(() => {
    if (Platform.OS !== 'web' || !id) return;
    const hit = getCachedShiurSummary(id);
    if (hit) {
      setSummary(hit);
      return;
    }
    let active = true;
    const unsub = subscribeShiurSummaries(() => {
      if (active) setSummary(getCachedShiurSummary(id));
    });
    void loadShiurSummaries().then(() => {
      if (active) setSummary(getCachedShiurSummary(id));
    });
    return () => {
      active = false;
      unsub();
    };
  }, [id]);
  return summary;
}

export const RecordingCard = memo(function RecordingCard({ recording, compact = false, onOpen, collection = false }: { recording: Recording; compact?: boolean; onOpen?:()=>void; collection?:boolean }) {
  const summary = useShiurSummary(recording.id);
  const title = summary?.title || normalizeRecordingTitle(recording.title);
  const subtitle = summary?.subtitle || null;
  const parshaLabel = useMemo(() => {
    const label = extractParshaLabel(recording);
    if (!label) return null;
    const core = label.replace(/^(?:parshas|parashas|parshat|parashat|parsha|פרשת)\s+/i, '').trim().toLowerCase();
    return core && !title.toLowerCase().includes(core) ? label : null;
  }, [recording, title]);
  const recordingListener = useMemo(() => toListenerRecording(recording), [recording]);
  const skipSeconds = getShiurSkipSeconds(recordingListener);
  const cardRef = useRef<View | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !cardRef.current) return;
    return registerAudioWarmElement(cardRef.current, recordingListener.source);
  }, [recordingListener.source]);
  const warmCard = useCallback(() => {
    if (Platform.OS === 'web') warmAudioSource(recordingListener.source, 'auto');
  }, [recordingListener.source]);
  const webCardWarmProps = Platform.OS === 'web'
    ? ({ onMouseEnter: warmCard, onFocus: warmCard, onTouchStart: warmCard } as object)
    : {};

  return (
    <View ref={cardRef} {...webCardWarmProps} testID={compact ? "compact-recording" : "recording-card"} style={[styles.recordingCard, compact && styles.recordingCardCompact, collection && {width:'100%',borderWidth:0}]}>
      {!compact && <Link href={`/recordings/${recording.id}` as never} asChild>
        <Pressable>
          <Cover recording={recording} />
        </Pressable>
      </Link>}

      <View style={[styles.cardBody, compact && styles.cardBodyCompact]}>
        <View>
          {parshaLabel && (
            <Text numberOfLines={1} style={{ fontSize: 10.5, fontWeight: '700', color: design.colors.accentInk, letterSpacing: 0.4, marginBottom: 2 }}>
              {parshaLabel}
            </Text>
          )}
          <Link href={`/recordings/${recording.id}` as never} asChild>
            <Pressable accessibilityRole="link" onPress={onOpen}>
              <Text numberOfLines={compact ? undefined : 2} style={[styles.cardTitle, !compact && styles.cardTitleFixed]}>{title}</Text>
            </Pressable>
          </Link>
          {subtitle && (
            <Text numberOfLines={compact ? 2 : 2} style={styles.cardSubtitle}>{subtitle}</Text>
          )}
          <RecordingTopicLabel recording={recording} style={styles.cardCategory} onNavigate={onOpen} />
          {compact && Platform.OS !== 'web'
            ? <Text numberOfLines={1} style={styles.cardMeta}>{recording.durationSeconds ? formatDuration(recording.durationSeconds) : ''}</Text>
            : <RecordingRabbiLabel recording={recording} style={styles.cardMeta} onNavigate={onOpen} suffix={recording.durationSeconds ? ` · ${formatDuration(recording.durationSeconds)}` : ''} />}
          {recording.hotlineId && <Text selectable style={styles.hotlineCode}>Hotline ID · {recording.hotlineId}#</Text>}
        </View>
        <View style={styles.cardActions}>
          <CardPlayButton recordingListener={recordingListener} title={title} />
          {skipSeconds !== null && <CardSkipButton recordingListener={recordingListener} skipSeconds={skipSeconds} />}
          <CardFavoriteButton recordingId={recording.id} />
          <CardQueueButton recordingListener={recordingListener} />
          <Pressable accessibilityLabel="Download recording" onPress={() => triggerDownload(recording.id)} style={({ pressed }) => [styles.cardActionButton, pressed && styles.cardActionPressed]}>
            <PublicIcon name="download" />
          </Pressable>
          {Platform.OS === 'web' && hasFullTranscript(recording.id) && <CardTranscriptButton recording={recording} recordingListener={recordingListener} title={title} collection={collection} onOpen={onOpen} />}
        </View>
      </View>
    </View>
  );
});

export function formatDuration(seconds: number) {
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

function speakerRank(name?:string|null) {
  const key=(name||'').toLowerCase().replace(/[^a-z]/g,'');
  if(key.endsWith('feldstein')) return 0;
  if(key.endsWith('kestenbaum')) return 1;
  if(key.endsWith('shaliachsiboo')) return 3;
  if(key.endsWith('breitowitz')) return 4;
  return 2;
}
function bySpeaker<T extends {name?:string;rabbiName?:string|null}>(items:T[]) {
  const rank=(item:T)=>speakerRank('rabbiName' in item?item.rabbiName:item.name);
  return [...items].sort((a,b)=>rank(a)-rank(b));
}

const SessionTag = memo(function SessionTag({
  value,
  label,
  selected,
  onToggle,
  testID,
}: {
  value: string;
  label: string;
  selected: boolean;
  onToggle: (value: string) => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      aria-selected={selected}
      onPress={() => onToggle(value)}
      style={[styles.sessionTag, selected && styles.sessionTagSelected]}
      testID={testID}
    >
      <Text style={[styles.sessionTagText, selected && styles.sessionTagTextSelected]}>{label}</Text>
    </Pressable>
  );
});

const TimeFrameBuilder = memo(function TimeFrameBuilder({ recordings }: { recordings: Recording[] }) {
  const { playAll } = useListenerActions();
  const [minutes, setMinutes] = useState(30);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedRabbis, setSelectedRabbis] = useState<string[]>([]);
  const [results, setResults] = useState<Recording[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const categoryOptions = useMemo(() => {
    const values = new Map<string, string>();
    recordings.forEach((recording) => {
      if (recording.categoryId && recording.category) values.set(recording.categoryId, recording.category);
      (recording.categoryPath || []).forEach((category) => values.set(category.id, category.name));
    });
    return [...values.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  }, [recordings]);
  const rabbiOptions = useMemo(() => [...new Set(recordings.map((recording) => recording.rabbiName).filter((name): name is string => Boolean(name)))].sort(), [recordings]);
  const toggleCategory = useCallback((value: string) => {
    setSelectedCategories((values) => values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  }, []);
  const toggleRabbi = useCallback((value: string) => {
    setSelectedRabbis((values) => values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  }, []);
  const build = () => {
    const matches = buildListeningSession(recordings, minutes, selectedCategories, selectedRabbis) as Recording[];
    setResults(matches);
    setSearchMessage(matches.length ? `${matches.length} shiurim selected (about ${formatMinutesLabel(minutes)} each).` : 'No recordings match every selected filter at this duration.');
  };

  return (
    <View style={styles.sessionCard}>
      <View style={styles.timeFrameHeading}>
        <View>
          <Text style={styles.sessionEyebrow}>TIME FRAME</Text>
          <Text style={styles.sessionTitle}>Build My Listening Session</Text>
        </View>
      </View>
      <View style={styles.timeFrameControls}>
        <View style={styles.timeFrameSlider}>
          <RangeSlider
            value={minutes}
            min={5}
            max={60}
            step={1}
            onChange={(value) => { setMinutes(value); setSearchMessage(null); }}
            label="How much time do you have?"
            showValue
            formatter={(value) => formatMinutesLabel(value)}
            trackStyle={styles.timeTrackCompact}
            fillStyle={styles.timeFill}
            thumbStyle={styles.timeThumb}
            labelStyle={styles.sessionSliderLabel}
            valueStyle={styles.sessionSliderValue}
            deferChange
          />
        </View>
        <Pressable accessibilityRole="button" onPress={build} style={[styles.sessionButton, styles.timeFrameButton]}>
          <Text style={styles.sessionButtonText}>Build session</Text>
        </Pressable>
      </View>
      <Text style={styles.sessionFilterLabel}>Topics</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={styles.sessionTags}>
        {categoryOptions.map(([id, name]) => <SessionTag key={id} label={name} onToggle={toggleCategory} selected={selectedCategories.includes(id)} testID="session-topic-tag" value={id} />)}
      </ScrollView>
      <Text style={styles.sessionFilterLabel}>Rabbis</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={styles.sessionTags}>
        {rabbiOptions.map((name) => <SessionTag key={name} label={name} onToggle={toggleRabbi} selected={selectedRabbis.includes(name)} testID="session-rabbi-tag" value={name} />)}
      </ScrollView>
      {results.length > 0 && (
        <>
          <Pressable accessibilityRole="button" onPress={() => playAll(results.map(toListenerRecording))} style={styles.sessionPlayButton}><Text style={styles.sessionButtonText}>Play this session</Text></Pressable>
          <Text style={styles.sessionResult}>Shiurim about {formatMinutesLabel(minutes)} each</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={styles.timeFrameResults}>
            {results.map((recording) => <RecordingCard key={recording.id} recording={recording} />)}
          </ScrollView>
        </>
      )}
      {searchMessage && <Text style={styles.sessionHint}>{searchMessage}</Text>}
    </View>
  );
});

function ParshaUniformCard({ recordings, parshaName }: { recordings: Recording[]; parshaName?: string }) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const first = recordings[0];
  const summary = useShiurSummary(first?.id);
  const rawTitle = summary?.title || normalizeRecordingTitle(first.title);
  const title = rawTitle;
  const showParshaLabel = Boolean(
    parshaName &&
      !rawTitle.toLowerCase().includes(parshaName.replace(/^par(?:shas|ashas|shat|sha)\s+/i, '').toLowerCase())
  );
  const recordingListener = useMemo(() => toListenerRecording(first), [first]);
  const skipSeconds = getShiurSkipSeconds(recordingListener);
  const rabbiName = first.rabbiName || 'this Rabbi';
  const portraitUrl = first.rabbiPhotoUrl || first.coverUrl;
  const portraitHref = Platform.OS === 'web' && first.rabbiName && first.rabbiPhotoUrl ? recordingBrowseHref('rabbis', first.rabbiId) : undefined;
  const avatar = portraitUrl && !avatarFailed
    ? <Image contentFit="cover" contentPosition="top" onError={() => setAvatarFailed(true)} source={{ uri: apiUrl(portraitUrl) }} style={styles.parshaAvatar} />
    : <View style={[styles.parshaAvatar, styles.parshaAvatarFallback]}><Text style={styles.parshaAvatarText}>{rabbiInitials(rabbiName)}</Text></View>;

  return <View style={styles.parshaUniformCard}>
    <View style={styles.parshaCardHeader}>
      {portraitHref ? <Link href={portraitHref as never} asChild><Pressable accessibilityRole="link" accessibilityLabel={`Browse shiurim by ${rabbiName}`}>{avatar}</Pressable></Link> : avatar}
      <View style={styles.parshaHeaderCopy}>
        <RecordingRabbiLabel recording={first} style={styles.parshaRabbiName} fallback="this Rabbi" />
        <Text style={styles.parshaCount}>{recordings.length === 1 ? '1 shiur' : `${recordings.length} shiurim`}</Text>
      </View>
    </View>
    <View style={styles.parshaCardBody}>
      <View>
        <View style={styles.parshaTitleWrap}>
          {showParshaLabel && (
            <Text numberOfLines={1} style={{ fontSize: 10.5, fontWeight: '700', color: design.colors.accentInk, letterSpacing: 0.4, marginBottom: 2 }}>
              {parshaName}
            </Text>
          )}
          <Link href={`/recordings/${first.id}` as never} asChild>
            <Pressable accessibilityRole="link">
              <Text numberOfLines={2} style={styles.parshaCardTitle}>{title}</Text>
            </Pressable>
          </Link>
        </View>
        {summary?.subtitle ? (
          <Text numberOfLines={2} style={styles.parshaCardSubtitle}>{summary.subtitle}</Text>
        ) : null}
        <Text numberOfLines={1} style={styles.parshaCardMeta}>
          {[first.durationSeconds ? formatDuration(first.durationSeconds) : '', first.hotlineId ? `Hotline ${first.hotlineId}#` : ''].filter(Boolean).join(' · ') || 'Shiur'}
        </Text>
      </View>
      <View style={styles.parshaCardActions}>
        <CardPlayButton recordingListener={recordingListener} title={title} small />
        {skipSeconds !== null && <CardSkipButton recordingListener={recordingListener} skipSeconds={skipSeconds} small />}
        <CardFavoriteButton recordingId={first.id} small />
        <CardQueueButton recordingListener={recordingListener} small />
        <Pressable accessibilityRole="button" accessibilityLabel="Download recording" onPress={() => triggerDownload(first.id)} style={({ pressed }) => [styles.cardActionButton, styles.cardActionButtonSmall, pressed && styles.cardActionPressed]}>
          <PublicIcon name="download" size={14} />
        </Pressable>
        {Platform.OS === 'web' && hasFullTranscript(first.id) && <CardTranscriptButton recording={first} recordingListener={recordingListener} title={title} collection={false} small />}
      </View>
    </View>
    {recordings.length > 1 ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? 'Collapse' : `Show all ${recordings.length} shiurim by`} ${rabbiName}`}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={({ pressed }) => [styles.parshaCardFooter, pressed && styles.cardActionPressed]}>
        <Text style={styles.parshaFooterText}>{`Browse ${recordings.length} shiurim`}</Text>
        <PublicIcon name={expanded ? 'minus' : 'plus'} size={14} />
      </Pressable>
    ) : (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`View details for ${title}`}
        onPress={() => router.push(`/recordings/${first.id}` as never)}
        style={({ pressed }) => [styles.parshaCardFooter, pressed && styles.cardActionPressed]}>
        <Text style={styles.parshaFooterText}>View shiur</Text>
        <Text style={styles.parshaFooterArrow}>↗</Text>
      </Pressable>
    )}
    {expanded && <StackBrowser title={rabbiName} cover={first.rabbiPhotoUrl || first.coverUrl} onClose={() => setExpanded(false)} items={recordings} render={recording => <RecordingCard recording={recording} compact collection onOpen={() => setExpanded(false)} />} />}
  </View>;
}

function Shelf({ title, recordings, link, prominent = false, subtitle, groupByRabbi = false }: { title: string; recordings: Recording[]; link?: string; prominent?: boolean; subtitle?: string; groupByRabbi?: boolean }) {
  const { width } = useWindowDimensions();
  const groups = useMemo(() => groupByRabbi ? groupParshaRecordings(bySpeaker(recordings)) : [], [groupByRabbi, recordings]);
  if (!recordings.length) return null;
  return <View style={[styles.section, prominent && styles.featuredSection, prominent && width < 600 && styles.featuredSectionMobile]}>
    {prominent && <Text style={styles.featuredEyebrow}>SELECTED FOR YOUR LISTENING</Text>}
    <SectionTitle title={title} link={link} inverse={prominent} />
    {subtitle && (
      <View style={styles.shelfSubtitleRow}>
        <Text style={styles.shelfSubtitle}>{subtitle}</Text>
        {groupByRabbi && <Text style={styles.shelfDescription}>Shiurim grouped by Rabbi</Text>}
        {groupByRabbi && recordings.length >= 2 && (
          <BatchDownloadButtons
            bundleLabel={subtitle || title}
            items={recordings.map((r) => ({
              id: r.id,
              title: r.title || r.name,
              rabbi: r.rabbiName || 'Shivti',
              series: subtitle || title,
              recordedAt: r.recordedAt,
              hotlineId: r.hotlineId,
            }))}
          />
        )}
        {groupByRabbi && Platform.OS === 'web' && (
          <Link href={'/digest' as never} asChild>
            <Pressable accessibilityRole="link" style={styles.digestLinkPill}>
              <Text style={styles.digestLinkText}>Print Erev Shabbos Digest</Text>
            </Pressable>
          </Link>
        )}
      </View>
    )}
    {groupByRabbi ? (
      Platform.OS === 'web' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 205px), 1fr))', gridAutoRows: '1fr', gap: 12, paddingTop: 4 }}>
          {groups.map((group) => <ParshaUniformCard key={group.key} recordings={group.recordings} parshaName={subtitle} />)}
        </div>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={[styles.shelf, styles.parshaShelf]}>
          {groups.map((group) => <View key={group.key} style={styles.parshaNativeCardWrap}><ParshaUniformCard recordings={group.recordings} /></View>)}
        </ScrollView>
      )
    ) : (
      <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={styles.shelf}>
        {recordings.map((recording) => <RecordingCard key={recording.id} recording={recording} />)}
      </ScrollView>
    )}
  </View>;
}

function useCountdownLabel(countdownAt?: string | null) {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!countdownAt) { setLabel(null); return; }
    const target = new Date(countdownAt).getTime();
    if (Number.isNaN(target)) { setLabel(null); return; }
    const tick = () => {
      const diffMs = target - Date.now();
      if (diffMs <= 0) { setLabel(null); return; }
      const totalMinutes = Math.floor(diffMs / 60000);
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      setLabel(hours > 0 ? `Starts in ${hours}h ${minutes}m` : `Starts in ${minutes}m`);
    };
    tick();
    const interval = setInterval(tick, 30000);
    return () => clearInterval(interval);
  }, [countdownAt]);
  return label;
}

function CarouselCard({ item, width }: { item: CarouselItem; width: number }) {
  const countdown = useCountdownLabel(item.countdownAt);
  const { play, pausePlayback, resumePlayback } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = activeRecording?.id === item.recordingId;
  const href = item.link || (item.recordingId ? `/recordings/${encodeURIComponent(item.recordingId)}` : null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !item.recordingId) return;
    const rec = getInstantHome<HomePayload>()?.recordings?.find((r) => r.id === item.recordingId);
    warmAudioSource(rec ? toListenerRecording(rec).source : apiUrl(`/api/recordings/${encodeURIComponent(item.recordingId)}`), 'metadata');
  }, [item.recordingId]);
  const listen = async () => {
    if (!item.recordingId || loading) return;
    if (active) { if (isPlaying) pausePlayback(); else resumePlayback(); return; }
    const instant = getInstantHome<HomePayload>()?.recordings?.find((r) => r.id === item.recordingId);
    if (instant) {
      const rec = toListenerRecording(instant);
      play(rec, [rec]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchPublicJson<{ recording: Recording }>(`/api/recording-details/${encodeURIComponent(item.recordingId)}`);
      if (!payload.recording) throw Error('This shiur is unavailable.');
      const recording = toListenerRecording(payload.recording);
      play(recording, [recording]);
    } catch { setError('Unable to play this shiur. Please try again.'); }
    finally { setLoading(false); }
  };
  return <View style={[carouselStyles.card, { width }]}>
    <View style={carouselStyles.artwork}>
      {item.coverUrl
        ? <Image accessibilityLabel={item.altText || item.title} contentFit="contain" source={{ uri: apiUrl(item.coverUrl) }} style={carouselStyles.cardCover} transition={0} />
        : <Image accessibilityLabel="Shivti Torah" contentFit="contain" source={shivtiLogo} style={carouselStyles.cardCover} />}
      {countdown && <View style={carouselStyles.countdownBadge}><Text style={carouselStyles.countdownText}>{countdown}</Text></View>}
    </View>
    <View style={carouselStyles.cardBody}>
      {item.kind === 'introduction' && <Text style={carouselStyles.introEyebrow}>THE SHIVTI TORAH LIBRARY</Text>}
      {item.kind !== 'introduction' && item.subtitle ? <Text numberOfLines={1} style={carouselStyles.cardSubtitle}>{item.subtitle}</Text> : null}
      <Text numberOfLines={3} style={[carouselStyles.cardTitle, width < 600 && { fontSize: 21, lineHeight: 27 }]}>{item.title}</Text>
      {item.kind === 'introduction' && <Text numberOfLines={width < 600 ? 4 : 2} style={carouselStyles.introDescription}>{item.subtitle}</Text>}
      {item.kind === 'introduction' && <Text style={carouselStyles.introNote}>LISTEN · LEARN · GROW</Text>}
      {(item.recordingId || href) && <View style={carouselStyles.actions}>
        {item.recordingId && <Pressable
          accessibilityLabel={active && isPlaying ? 'Pause featured shiur' : 'Play featured shiur'}
          disabled={loading}
          onFocus={() => {
            if (Platform.OS === 'web') {
              const rec = getInstantHome<HomePayload>()?.recordings?.find((r) => r.id === item.recordingId);
              if (rec) warmAudioSource(toListenerRecording(rec).source, 'auto');
            }
          }}
          onHoverIn={() => {
            if (Platform.OS === 'web') {
              const rec = getInstantHome<HomePayload>()?.recordings?.find((r) => r.id === item.recordingId);
              if (rec) warmAudioSource(toListenerRecording(rec).source, 'auto');
            }
          }}
          onPress={() => void listen()}
          onPressIn={() => {
            if (Platform.OS === 'web') {
              const rec = getInstantHome<HomePayload>()?.recordings?.find((r) => r.id === item.recordingId);
              if (rec) warmAudioSource(toListenerRecording(rec).source, 'auto');
            }
          }}
          style={carouselStyles.playButton}>
          <Text style={carouselStyles.playText}>{loading ? 'Loading…' : active && isPlaying ? 'Ⅱ  Pause' : '▶  Listen now'}</Text>
        </Pressable>}
        {href && <Link href={href as never} asChild><Pressable style={carouselStyles.details}><Text style={carouselStyles.detailsText}>{item.recordingId ? 'View shiur' : 'Explore'} →</Text></Pressable></Link>}
      </View>}
      {error && <Text accessibilityRole="alert" style={carouselStyles.error}>{error}</Text>}
    </View>
  </View>;
}

const ContentCarousel = memo(function ContentCarousel({ items }: { items: CarouselItem[]; inMasthead?: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const { isPlaying } = useListenerPlayback();
  const [reducedMotion, setReducedMotion] = useState(false);
  const { width: viewportWidth } = useWindowDimensions();
  const availableWidth = Math.min(1200, viewportWidth - (viewportWidth < 650 ? 48 : 96));
  const cardWidth = Math.max(220, availableWidth);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (activeIndex >= items.length && items.length) setActiveIndex(0);
  }, [activeIndex, items.length]);
  useEffect(() => {
    if (!items.length || paused || isPlaying || !autoplay || reducedMotion || items.length < 2) return;
    const interval = setInterval(() => {
      setActiveIndex((index) => (index + 1) % items.length);
    }, 7000);
    return () => clearInterval(interval);
  }, [items.length, paused, isPlaying, autoplay, reducedMotion]);
  useEffect(() => () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
  }, []);
  if (!items.length) return null;
  const pauseForInteraction = () => {
    setPaused(true);
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => setPaused(false), 3000);
  };
  const scrollBy = (direction: 1 | -1) => {
    pauseForInteraction();
    setActiveIndex((activeIndex + direction + items.length) % items.length);
  };
  const activeItem = items[Math.min(activeIndex, items.length - 1)];
  return <View style={carouselStyles.wrapper} {...({ onMouseEnter: () => setPaused(true), onMouseLeave: () => setPaused(false) } as object)}>
    <View style={carouselStyles.section}>
      <View style={[carouselStyles.activeSlide, { width: cardWidth }]} onTouchStart={pauseForInteraction} onTouchEnd={() => setPaused(false)}>
        <CarouselCard key={activeItem.id} item={activeItem} width={cardWidth} />
      </View>
    </View>
    <View style={carouselStyles.navigation}>
      <Pressable accessibilityLabel="Previous slide" onPress={() => scrollBy(-1)} style={carouselStyles.arrow}><PublicIcon name="left" /></Pressable>
      <Pressable accessibilityLabel="Next slide" onPress={() => scrollBy(1)} style={carouselStyles.arrow}><PublicIcon name="right" /></Pressable>
      <Text style={carouselStyles.position}>{Math.min(activeIndex + 1, items.length)} / {items.length}</Text>
      <View style={carouselStyles.indicators}>{items.map((item, index) => <Pressable key={item.id} accessibilityLabel={`Show ${item.title}`} accessibilityState={{ selected: index === activeIndex }} onPress={() => { pauseForInteraction(); setActiveIndex(index); }} style={[carouselStyles.indicator, index === activeIndex && carouselStyles.indicatorActive]} />)}</View>
      {items.length > 1 && <Pressable accessibilityLabel={autoplay ? 'Pause carousel rotation' : 'Resume carousel rotation'} onPress={() => setAutoplay(value => !value)} style={carouselStyles.rotation}><Text style={carouselStyles.detailsText}>{autoplay ? 'Ⅱ' : '▶'}</Text></Pressable>}
    </View>
  </View>;
});

const carouselStyles = StyleSheet.create({
  wrapper: { width: '100%', paddingVertical: 8 },
  section: { alignItems: 'center', justifyContent: 'center', position: 'relative', width: '100%' },
  activeSlide: { alignItems: 'center', padding: 4 },
  card: { flexDirection: 'row', minHeight: 210, backgroundColor: '#fffdf8', borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: '#d8e1db', shadowColor: '#183b3d', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.08, shadowRadius: 24 },
  artwork: { width: '34%', backgroundColor: '#e8efeb', padding: 16, position: 'relative', justifyContent: 'center', borderRightWidth: 1, borderRightColor: '#dce5dd' },
  cardCover: { height: 170, width: '100%', borderRadius: 15 },
  cardBody: { paddingHorizontal: 26, paddingVertical: 18, flex: 1, justifyContent: 'center', borderTopWidth: 3, borderTopColor: '#c4a36c' },
  cardTitle: { color: '#163b40', fontSize: 30, lineHeight: 36, fontFamily: design.editorialFont, marginTop: 8 },
  introNote: { color: '#647a74', fontSize: 8, letterSpacing: 1.3, marginTop: 10 },
  introEyebrow: { color: '#3e776d', fontSize: 9, fontWeight: '700', letterSpacing: 1.4 },
  introDescription: { color: '#526961', fontSize: 12, lineHeight: 19, marginTop: 10, maxWidth: 620 },
  cardSubtitle: { color: '#3e776d', fontSize: 12, fontWeight: '600', lineHeight: 19 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: 12 },
  playButton: { backgroundColor: '#16685e', paddingHorizontal: 20, paddingVertical: 13, borderRadius: 99, minHeight: 46, justifyContent: 'center' },
  playText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  details: { padding: 10 },
  detailsText: { color: '#285c55', fontSize: 12, fontWeight: '600' },
  error: { color: '#9e342b', fontSize: 12, marginTop: 10 },
  countdownBadge: { backgroundColor: '#102f3b', borderRadius: 99, left: 20, top: 20, paddingHorizontal: 12, paddingVertical: 7, position: 'absolute' },
  countdownText: { color: '#ffffff', fontSize: 11, fontWeight: '600' },
  arrow: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 99, borderWidth: 1, height: 42, justifyContent: 'center', width: 42, zIndex: 2 },
  arrowLeft: { left: 0, position: 'absolute' },
  arrowRight: { right: 0, position: 'absolute' },
  navigation: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 6, paddingHorizontal: 20 },
  position: { color: design.colors.muted, fontSize: 11, fontVariant: ['tabular-nums'] },
  rotation: { padding: 12, minWidth: 44, alignItems: 'center' },
  indicators: { flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1, gap: 5, justifyContent: 'center' },
  indicator: { backgroundColor: '#c5d4d9', borderRadius: 99, height: 8, width: 8, marginVertical: 10 },
  indicatorActive: { backgroundColor: design.colors.accent, width: 24 },
  choices: { gap: 9, paddingHorizontal: 4, paddingVertical: 10 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 205, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: design.colors.border, backgroundColor: design.colors.surface },
  choiceActive: { backgroundColor: '#163f3f', borderColor: '#163f3f' },
  thumbnail: { width: 44, height: 38, borderRadius: 8, backgroundColor: '#e9eeeb' },
  choiceCopy: { flex: 1 },
  choiceTitle: { color: design.colors.muted, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  choiceTitleActive: { color: '#ffffff' },
  choiceSubtitle: { color: design.colors.muted, fontSize: 10, marginTop: 4 },
});

function rabbiInitials(name: string) {
  return name.replace(/^(Rabbi|R'|Reb)\s+/i, '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || name.slice(0, 2).toUpperCase();
}

function RabbiCard({ rabbi }: { rabbi: Rabbi }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const prepare = () => { void fetchPublicJson(`/api/recordings/folder/${encodeURIComponent(rabbi.id)}`).catch(() => {}); };
  return <Link href={`/rabbis/${rabbi.id}` as never} asChild><Pressable onHoverIn={prepare} onFocus={prepare} onPressIn={prepare} style={styles.rabbiCard}>{rabbi.photoUrl && !photoFailed ? <Image contentFit="cover" cachePolicy="memory-disk" contentPosition="top" onError={() => setPhotoFailed(true)} source={{ uri: apiUrl(rabbi.photoUrl) }} style={styles.rabbiPhoto} /> : <View style={[styles.rabbiPhoto, styles.rabbiFallback]}><Text style={styles.rabbiInitials}>{rabbiInitials(rabbi.name)}</Text></View>}<Text numberOfLines={2} style={styles.rabbiName}>{rabbi.name}</Text><Text numberOfLines={2} style={styles.rabbiDescription}>{normalizeRabbiDescription(rabbi.description) || 'Explore this Rabbi\'s shiurim'}</Text></Pressable></Link>;
}

function FolderCard({ folder, onPress }: { folder: DriveFolder; onPress: () => void }) {
  return <Pressable accessibilityLabel={`Open Rabbi profile ${folder.name}`} onPress={onPress} style={folderStyles.folderCard}><Text style={folderStyles.folderIcon}>◉</Text><Text numberOfLines={2} style={folderStyles.folderName}>{folder.name}</Text><Text style={folderStyles.folderDescription}>Rabbi profile · recordings</Text></Pressable>;
}

function FolderSection({ folders, onOpen }: { folders: DriveFolder[]; onOpen: (folder: DriveFolder) => void }) {
  if (!folders.length) return null;
  return <View style={styles.section}><SectionTitle title="Recordings" /><View style={folderStyles.folderGrid}>{folders.map((folder) => <FolderCard key={folder.id} folder={folder} onPress={() => onOpen(folder)} />)}</View></View>;
}

export function CategoryShelf({ categories, top = false }: { categories: Category[]; top?: boolean }) {
  const topLevelCategories = categories.filter((category) => !category.parentId);
  if (!topLevelCategories.length) return null;
  if (Platform.OS==='web') return <View testID="home-category-shelf" style={[styles.section, top && styles.sectionTop]}>
    <SectionTitle title="Categories" link="/categories" />
    <TopicTiles items={topLevelCategories.slice().sort((a,b)=>Number(b.name.toLowerCase()==='parsha')-Number(a.name.toLowerCase()==='parsha'))}/>
  </View>;
  return <View testID="home-category-shelf" style={[styles.section, top && styles.sectionTop]}>
    <SectionTitle title="Categories" link="/categories" />
    <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={styles.shelf}>
      {topLevelCategories.map((category) => <Link key={category.id} href={`/categories/${category.id}` as never} asChild>
        <Pressable onPressIn={()=>void fetchPublicJson('/api/categories/'+encodeURIComponent(category.id)+'?navigation=1').catch(()=>{})} style={styles.rabbiCard}>
          {category.imageUrl
            ? <Image contentFit="cover" source={{ uri: apiUrl(category.imageUrl) }} style={styles.rabbiPhoto} />
            : <View style={[styles.rabbiPhoto, styles.rabbiFallback]}><Text style={styles.rabbiInitials}>{category.name.slice(0, 2).toUpperCase()}</Text></View>}
          <Text numberOfLines={2} style={styles.rabbiName}>{category.name}</Text>
          {category.description ? <Text numberOfLines={2} style={styles.rabbiDescription}>{category.description}</Text> : null}
        </Pressable>
      </Link>)}
    </ScrollView>
  </View>;
}

function HolidayShelves({ shelves }: { shelves?: HomePayload['holidayShelves'] }) {
  return <>{shelves?.map(({ name, recordings }) => recordings.length
    ? <Shelf key={name} title={`Explore ${name}`} link={isChanukahLabel(name) ? CHANUKAH_CATEGORY_HREF : undefined} recordings={recordings} groupByRabbi />
    : <View key={name} style={styles.section}><SectionTitle title={`Explore ${name}`} /><Text style={styles.stateText}>No matching shiurim yet.</Text></View>)}</>;
}

function PublicFolderView({ folderId }: { folderId: string }) {
  const router = useRouter();
  const path = `/api/recordings/folder/${encodeURIComponent(folderId)}`;
  const [payload, setPayload] = useState<FolderPayload | null>(() => getInstantFolder(folderId) || getCachedPublicJson<FolderPayload>(path, true) || getSavedCatalogFolder<Recording>(folderId) || null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    let active = true;
    setError(null);
    void fetchPublicJson<FolderPayload>(path)
      .then((value) => { if (active) setPayload(value); })
      .catch(() => { if (active && !payload) setError('The folder could not refresh.'); });
    return () => { active = false; };
  }, [path, retry]);
  const folderSort=useRecordingSort(payload?.recordings || []);
  const openFolder = (folder: DriveFolder) => router.push(`/?folder=${encodeURIComponent(folder.id)}` as never);
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}><PublicHeader query={query} setQuery={setQuery} /><Pressable accessibilityLabel="Back to recordings" onPress={() => router.back()} style={folderStyles.backButton}><Text style={folderStyles.backText}>← Back</Text></Pressable>{!payload && !error && <View style={styles.state}><ActivityIndicator color={design.colors.accent} size="large" /></View>}{error && <View style={styles.state}><Text accessibilityRole="alert" style={styles.stateText}>{payload ? 'Showing saved recordings. The folder could not refresh.' : error}</Text><Pressable accessibilityRole="button" onPress={() => setRetry(n => n + 1)} style={styles.searchSubmit}><Text style={styles.searchSubmitText}>Try again</Text></Pressable></View>}{payload && <><Text style={styles.pageEyebrow}>RECORDINGS</Text><Text style={styles.pageTitle}>{payload.folder?.name || 'Folder'}</Text>{Boolean(payload.folders?.length) && <View style={styles.section}><SectionTitle title="Folders" /><View style={folderStyles.folderGrid}>{payload.folders?.map((folder) => <FolderCard key={folder.id} folder={folder} onPress={() => openFolder(folder)} />)}</View></View>}<View style={styles.section}><SectionTitle title="Recordings" />{folderSort.control}<View style={styles.recordingGrid}>{folderSort.sorted.map((recording) => <RecordingCard key={recording.id} recording={recording} />)}</View>{!payload.recordings?.length && !payload.folders?.length && <Text style={styles.stateText}>This folder is empty.</Text>}</View></>}</View></ScrollView>;
}

const folderStyles = StyleSheet.create({ backButton: { marginTop: 28 }, backText: { color: design.colors.accentInk, fontSize: 14, fontWeight: '700' }, folderGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 }, folderCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 16, borderWidth: 1, minHeight: 118, padding: 16, width: 220 }, folderIcon: { color: design.colors.accent, fontSize: 22, fontWeight: '800' }, folderName: { color: design.colors.ink, fontSize: 18, fontWeight: '700', marginTop: 12 }, folderDescription: { color: design.colors.muted, fontSize: 12, marginTop: 6 } });

export function PublicBrowse() {
  const [query, setQuery] = useState('');
  const [holidayShelves, setHolidayShelves] = useState<HomePayload['holidayShelves']>(() => getInstantHome<HomePayload>()?.holidayShelves);
  useEffect(() => {
    let active = true;
    fetchPublicJson<HomePayload>('/api/home?summary=1')
      .then((home) => { if (active) setHolidayShelves(home.holidayShelves); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  const { width } = useWindowDimensions();
  const destinations = [
    { title: 'Rabbis', href: '/rabbis', description: 'Learn from familiar voices and discover a new teacher.' },
    { title: 'Categories', href: '/categories', description: 'Find your next shiur by subject and subcategory.' },
    { title: 'Printable Shiurim', href: '/printable', description: 'Read and print shiurim with full transcripts by category.' },
    { title: 'Your Library', href: '/favorites', description: 'Return to the shiurim and playlists you have saved.' },
    { title: 'Privacy Policy', href: '/privacy', description: 'Read how Shivti handles listening and app data.' },
  ];
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}>
    <View style={[styles.shell, width < 600 && styles.shellMobile]}>
      <PublicHeader query={query} setQuery={setQuery} />
      <Text style={styles.pageEyebrow}>THE SHIVTI LIBRARY</Text>
      <Text style={styles.pageTitle}>Find your next shiur</Text>
      <Text style={styles.pageDescription}>Browse shiurim by Rabbi or topic, and return to your saved favorites.</Text>
      <HolidayShelves shelves={holidayShelves} />
      <View style={styles.browseGrid}>{destinations.map((item) => <Link key={item.href} href={item.href as never} asChild>
        <Pressable style={({ pressed }) => [styles.browseCard, pressed && styles.cardActionPressed]}>
          <Text style={styles.categoryName}>{item.title}</Text>
          <Text style={styles.browseDescription}>{item.description}</Text>
          <Text style={styles.browseArrow}>Explore →</Text>
        </Pressable>
      </Link>)}</View>
    </View>
  </ScrollView>;
}

function ContinueListeningSection({ recordings }: { recordings: Recording[] }) {
  const { positions, recent } = useListenerLibrary();
  const continueListening = useMemo(
    () => recent.filter((id) => positions[id] > 5).map((id) => recordings.find((recording) => recording.id === id)).filter((recording): recording is Recording => Boolean(recording)),
    [positions, recent, recordings],
  );
  if (!continueListening.length) return null;
  return <Shelf title="Continue Where You Left Off" recordings={continueListening} />;
}

function PrintableShiurimSection({ categories, recordings }: { categories: Category[]; recordings: Recording[] }) {
  const catalog = useMemo(() => {
    // Bootstrap snapshot holds shelf recordings only; counts from it are wrong
    // (Kiddushin 289 -> 295 on screen). Wait for the full catalog (1,446).
    if (Platform.OS !== 'web' || !categories.length || recordings.length < 1000) return null;
    const printableRecordings = recordings.filter((recording) => hasFullTranscript(recording.id));
    if (!printableRecordings.length) return null;
    return directoryFor({ categories, recordings: printableRecordings });
  }, [categories, recordings]);

  if (!catalog) return null;
  const visibleRoots = catalog.roots
    .filter((topic) => catalog.items(topic.id).length > 0)
    .sort((a, b) => Number(b.name.toLowerCase() === 'parsha') - Number(a.name.toLowerCase() === 'parsha'));
  if (!visibleRoots.length) return null;

  return (
    <View testID="home-printable-section" style={styles.section}>
      <SectionTitle title="Printable Shiurim" link="/printable" />
      <View style={styles.shelfSubtitleRow}>
        <Text style={styles.shelfSubtitle}>Full transcripts & PDF editions</Text>
        <Text style={styles.shelfDescription}>{countLabel(catalog.all.length)} available to read & print by category</Text>
      </View>
      <TopicTiles
        items={visibleRoots}
        count={(id) => printableCountLabel(catalog.items(id).length)}
        hrefFor={(id) => `/printable/${encodeURIComponent(id)}`}
      />
    </View>
  );
}

export function PublicHome() {
  const [payload, setPayload] = useState<HomePayload | null>(() => getInstantHome<HomePayload>());
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !getInstantHome<HomePayload>());
  const [retryToken, setRetryToken] = useState(0);
  const { width } = useWindowDimensions();
  const [hydrated, setHydrated] = useState(false);
  const folderParam = useLocalSearchParams<{ folder?: string }>().folder;
  const folderId = Array.isArray(folderParam) ? folderParam[0] : folderParam;
  useEffect(() => setHydrated(true), []);
  useEffect(() => subscribeCatalogUpdate(() => {
    setPayload(getInstantHome<HomePayload>());
  }), []);
  useFocusEffect(useCallback(() => {
    if (folderId) return;
    let active = true;
    fetchPublicJson<HomePayload>('/api/home?summary=1')
      .then((value) => { if (active) { setPayload(value); setError(null); } })
      .catch((reason) => {
        if (!active || getInstantHome<HomePayload>()) return;
        const message = reason instanceof Error && reason.name === 'AbortError'
          ? 'The library took too long to respond. Please try again.'
          : reason instanceof Error ? reason.message : 'Unable to load the library';
        setError(message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [folderId, retryToken]));
  useEffect(() => {
    if (folderId || !payload?.nextParshaChangeAt) return;
    const changeAt = Date.parse(payload.nextParshaChangeAt);
    if (!Number.isFinite(changeAt)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      void fetchPublicJson<HomePayload>(`/api/home?summary=1&parshaAfter=${changeAt}`)
        .then(value => {
          if (!active) return;
          if (Date.parse(value.nextParshaChangeAt || '') <= Date.now()) {
            timer = setTimeout(refresh, 60000);
          } else setPayload(value);
        })
        .catch(() => { if (active) timer = setTimeout(refresh, 60000); });
    };
    timer = setTimeout(refresh, Math.max(0, changeAt - Date.now() + 1000));
    return () => { active = false; clearTimeout(timer); };
  }, [folderId, payload?.nextParshaChangeAt]);
  const router = useRouter();
  const recordings = payload?.recordings || [];
  const featuredShiurim = useMemo(() => bySpeaker(payload?.featuredShiurim || []).filter((recording) => normalizeRecordingTitle(recording.title).length > 0), [payload?.featuredShiurim]);
  const parshaRecordings = payload?.thisWeekParshaRecordings || [];
  const parshaTitle = payload?.thisWeekParshaName;
  const homeCategories = payload?.categories || [];
  const orderedRabbis = useMemo(() => bySpeaker(payload?.rabbis || []), [payload?.rabbis]);
  useEffect(() => {
    if (Platform.OS !== 'web' || folderId) return;
    const shelfItems = [
      ...parshaRecordings,
      ...(payload?.holidayShelves || []).flatMap((shelf) => shelf.recordings.slice(0, 6)),
      ...(payload?.trending || []).slice(0, 4),
    ];
    const isNarrowViewport = width < 760;
    const candidates = [...parshaRecordings].filter((item) => hasFullTranscript(item.id)).slice(0, isNarrowViewport ? 2 : 6);
    if (!candidates.length && !shelfItems.length) return;
    const fastFirst = [
      ...shelfItems.filter((item) => !/\.(aac|m4a|m4b)$/i.test(item.name || '')),
      ...shelfItems.filter((item) => /\.(aac|m4a|m4b)$/i.test(item.name || '')),
    ];
    const runPrefetch = () => {
      candidates.forEach((item) => prefetchTranscript(item.id));
      warmAudioBatch(fastFirst.map((item) => toListenerRecording(item).source), isNarrowViewport ? { decodeLimit: 0, headLimit: 3 } : { decodeLimit: 2, headLimit: 8 });
    };
    const timer = setTimeout(runPrefetch, isNarrowViewport ? 1500 : 600);
    return () => clearTimeout(timer);
  }, [folderId, parshaRecordings, payload?.holidayShelves, payload?.trending, width]);
  if (folderId) return <PublicFolderView key={folderId} folderId={folderId} />;
  const isNarrow = hydrated && width < 600;
  return <HomeBackdrop><ScrollView style={[styles.page, styles.homePage]} contentContainerStyle={styles.pageContent}><View style={[styles.shell, isNarrow && styles.shellMobile]}>
    <PublicHeader query={query} setQuery={setQuery} />
    {!payload && loading ? <LibraryLoadingState /> : !payload && error ? <View style={styles.state}><Text style={styles.stateTitle}>The homepage is unavailable</Text><Text style={styles.stateText}>{error}</Text><Pressable accessibilityLabel="Retry homepage loading" onPress={() => { setError(null); setLoading(true); setRetryToken((token) => token + 1); }} style={styles.sessionButton}><Text style={styles.sessionButtonText}>Retry</Text></Pressable></View> : <>
      {error && <View accessibilityRole="alert" style={styles.refreshNotice}><Text style={styles.stateText}>Showing your saved library. {error}</Text><Pressable accessibilityRole="button" onPress={() => setRetryToken((token) => token + 1)} style={styles.searchSubmit}><Text style={styles.searchSubmitText}>Refresh</Text></Pressable></View>}
      <CategoryShelf categories={homeCategories} top />
      {parshaTitle && <Shelf title="Explore This Week’s Parsha" subtitle={parshaTitle} recordings={parshaRecordings} groupByRabbi />}
      <ContinueListeningSection recordings={recordings} />
      <PrintableShiurimSection categories={homeCategories} recordings={recordings} />
      <HolidayShelves shelves={payload?.holidayShelves} />
      {Boolean(orderedRabbis.length) ? <View style={styles.section}>{Platform.OS === 'web' ? <RabbiGallery shelf items={orderedRabbis}/> : <><SectionTitle title="Rabbis" link="/rabbis" /><ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar contentContainerStyle={styles.shelf}>{orderedRabbis.map((rabbi) => <RabbiCard key={rabbi.id} rabbi={rabbi} />)}</ScrollView></>}</View> : <FolderSection folders={payload?.folders || []} onOpen={(folder) => router.push(`/?folder=${encodeURIComponent(folder.id)}` as never)} />}
      {Boolean(payload?.trending?.length) && <Shelf title="Trending" recordings={payload?.trending || []} />}
    </>}
    <ContributorFooter />
  </View></ScrollView></HomeBackdrop>;
}

function HomeBackdrop({ children }: { children: ReactNode }) {
  return <View style={styles.homeBackdrop}>{children}</View>;
}

export function PublicRecordingList({ title, description, recordings, subcategories = [], calendarDate, calendarTime, timeZone, pending=false, incomplete=false }: { pending?:boolean; incomplete?:boolean; title: string; description?: string; recordings: Recording[]; subcategories?: Category[]; calendarDate?: string | null; calendarTime?: string | null; timeZone?: string }) {
  const [minutes, setMinutes] = useState(35);
  const [filterEnabled, setFilterEnabled] = useState(false);
  const [limit,setLimit]=useState(24);
  const filteredRecordings = useMemo(() => {
    if (!filterEnabled) return recordings;
    return recordings.filter((recording) => {
      const durationMinutes = Number(recording.durationSeconds) / 60;
      return Number.isFinite(durationMinutes) && Math.abs(durationMinutes - minutes) <= 1;
    });
  }, [filterEnabled, minutes, recordings]);
  const { width } = useWindowDimensions();
  useEffect(() => {
    if (Platform.OS !== 'web' || !recordings.length) return;
    const isNarrowViewport = width < 760;
    const timer = setTimeout(() => {
      warmAudioBatch(
        recordings.slice(0, isNarrowViewport ? 3 : 8).map((item) => toListenerRecording(item).source),
        isNarrowViewport ? { decodeLimit: 0, headLimit: 3 } : { decodeLimit: 2, headLimit: 8 },
      );
    }, isNarrowViewport ? 1200 : 500);
    return () => clearTimeout(timer);
  }, [recordings, width]);
  const categorySort=useRecordingSort(filteredRecordings);
  const schedule = calendarDate ? `${calendarDate}${calendarTime ? ` · ${calendarTime}` : ''}${timeZone ? ` · ${timeZone}` : ''}` : null;
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}><PublicHeader /><Text style={styles.pageEyebrow}>Shivti</Text><Text style={styles.pageTitle}>{title}</Text>{description && <Text style={styles.pageDescription}>{description}</Text>}{schedule && <Text style={styles.cardDate}>Category schedule · {schedule}</Text>}{subcategories.length > 0 && <View style={styles.categoryGrid}>{subcategories.map((category) => <Link key={category.id} href={`/categories/${category.id}` as never} asChild><Pressable style={styles.categoryCard}><Text style={styles.categoryName}>{category.name}</Text><Text numberOfLines={2} style={styles.categoryDescription}>{category.description || 'Browse this subcategory'}</Text></Pressable></Link>)}</View>}{recordings.length >= 12 && <View style={styles.categoryTimeCard}><Text style={styles.sessionEyebrow}>CATEGORY TIME FILTER</Text><Text style={styles.sessionTitle}>How much time do you have?</Text><RangeSlider accessibilityLabel={`Filter ${title} recordings by duration`} value={minutes} min={5} max={60} step={1} onChange={(value) => { setMinutes(value); setFilterEnabled(true); }} label="Minutes" showValue formatter={(value) => formatMinutesLabel(value)} trackStyle={styles.timeTrack} fillStyle={styles.timeFill} thumbStyle={styles.timeThumb} labelStyle={styles.sessionSliderLabel} valueStyle={styles.sessionSliderValue} deferChange /><View style={styles.categoryTimeActions}><Text style={styles.sessionHint}>{filterEnabled ? `${filteredRecordings.length} matching recordings` : `${recordings.length} recordings in this category`}</Text>{filterEnabled && <Pressable accessibilityLabel="Reset category time filter" onPress={() => setFilterEnabled(false)}><Text style={styles.viewAll}>Reset</Text></Pressable>}</View></View>}{categorySort.control}<View style={styles.recordingGrid}>{categorySort.sorted.slice(0,limit).map((recording) => <RecordingCard key={recording.id} recording={recording} />)}</View>{limit<filteredRecordings.length && <Pressable style={styles.stackToggle} onPress={()=>setLimit(v=>v+24)}><Text style={styles.stackToggleText}>Show more shiurim</Text></Pressable>}{pending && <ActivityIndicator accessibilityLabel="Loading shiurim"/>}{!pending && !incomplete && !filteredRecordings.length && <Text style={styles.stateText}>{filterEnabled ? 'No recordings match this duration in this category.' : 'No recordings found.'}</Text>}<ContributorFooter /></View></ScrollView>;
}

export function PublicDirectory({ title, description, items, kind, loading, status, onRetry }: { title: string; description: string; items: Array<Rabbi | Category>; kind: 'rabbi' | 'category' | 'collection'; loading?: boolean; status?: string; onRetry?: () => void }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const matches = useMemo(() => {
    const normalized = filter.trim().toLocaleLowerCase();
    return normalized ? items.filter((item) => `${item.name} ${item.description || ''}`.toLocaleLowerCase().includes(normalized)) : items;
  }, [filter, items]);
  const orderedMatches = useMemo(() => (kind === 'rabbi' ? bySpeaker(matches) : matches), [kind, matches]);
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}>
    <PublicHeader query={query} setQuery={setQuery} />
    {kind === 'rabbi' && Platform.OS === 'web' ? <RabbiGallery items={orderedMatches} query={filter} change={setFilter} /> : <><Text style={styles.pageEyebrow}>SHIVTI</Text><Text style={styles.pageTitle}>{title}</Text><Text style={styles.pageDescription}>{description}</Text>
    {items.length > 0 && <View style={styles.directoryTools}><View style={[styles.directorySearch, Platform.OS === 'web' && styles.wrapperUnboxed]}><PublicIcon name="search" /><TextInput accessibilityLabel={`Find ${title.toLowerCase()}`} value={filter} onChangeText={setFilter} placeholder={kind === 'rabbi' ? 'Find a Rabbi…' : `Find ${title.toLowerCase()}…`} placeholderTextColor={design.colors.muted} style={styles.directoryInput} /></View><Text style={styles.stateText}>{matches.length} {kind === 'rabbi' ? 'Rabbis' : 'results'}</Text></View>}
</>}
    {loading && !items.length && <View style={styles.state}><ActivityIndicator color={design.colors.accent} /><Text style={styles.stateText}>Loading {title.toLowerCase()}…</Text></View>}
    {status && <View style={styles.refreshNotice}><Text accessibilityRole="alert" style={styles.stateText}>{status}</Text>{onRetry && <Pressable accessibilityRole="button" onPress={onRetry} style={styles.searchSubmit}><Text style={styles.searchSubmitText}>Try again</Text></Pressable>}</View>}
    {kind === 'rabbi' ? Platform.OS === 'web' ? null : <View style={styles.rabbiGrid}>{orderedMatches.map((item) => <RabbiCard key={item.id} rabbi={item as Rabbi} />)}</View> : <View style={styles.categoryGrid}>{orderedMatches.map((item) => <Link key={item.id} href={(kind === 'category' ? `/categories/${item.id}` : `/collections/${item.id}`) as never} asChild><Pressable style={styles.categoryCard}><Text style={styles.categoryName}>{item.name}</Text><Text numberOfLines={3} style={styles.categoryDescription}>{item.description || (kind === 'category' ? 'Browse shiurim in this category' : 'Listen to this collection')}</Text></Pressable></Link>)}</View>}
    {items.length > 0 && !matches.length && <View style={styles.state}><Text style={styles.stateTitle}>No matches</Text><Text style={styles.stateText}>Try a different spelling or a shorter name.</Text><Pressable accessibilityRole="button" onPress={() => setFilter('')} style={styles.searchSubmit}><Text style={styles.searchSubmitText}>Clear search</Text></Pressable></View>}
    <ContributorFooter />
  </View></ScrollView>;
}

export function PublicPrivacyPolicy() {
  const [query, setQuery] = useState('');
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}><View style={styles.shell}>
    <PublicHeader query={query} setQuery={setQuery} />
    <View style={styles.privacyHero}>
      <Text style={styles.pageEyebrow}>SHIVTI</Text>
      <Text style={styles.pageTitle}>Privacy Policy</Text>
      <Text style={styles.pageDescription}>Last updated: October 1, 2026</Text>
    </View>
    <View style={styles.privacyCard}>
      <Text style={styles.privacyLead}>Shivti is a Torah listening service. This policy explains how the Shivti website and Android app handle information when you listen to recordings or use the optional Admin tools.</Text>

      <PrivacySection title="Information Shivti uses">
        <Text style={styles.privacyText}>Public listening does not require an account. Shivti does not ask public listeners for a name, email address, phone number, or payment information.</Text>
        <Text style={styles.privacyText}>The app stores your favorites, playlists, recently played recording IDs, listening positions, and playback-rate preference locally on your device or browser. This information stays in your local app or browser storage and is not sent to Shivti as part of normal listening.</Text>
      </PrivacySection>

      <PrivacySection title="Audio recordings and playback">
        <Text style={styles.privacyText}>Torah recordings and folder information are provided from the Shivti recordings library hosted in Google Drive. When you play or download a recording, Shivti's backend retrieves and streams the selected audio to your device. Audio streaming supports byte-range requests so playback can seek efficiently.</Text>
        <Text style={styles.privacyText}>The backend may record an aggregate play count for a recording. This count is associated with the recording, not with a public listener account or profile.</Text>
      </PrivacySection>

      <PrivacySection title="Admin access">
        <Text style={styles.privacyText}>Admin tools are limited to authorized content managers. An Admin username and password are used only to authenticate access to Admin functions. On the web, Shivti uses a signed, time-limited Admin session cookie and browser session storage to keep an authorized Admin signed in while navigating Admin pages.</Text>
        <Text style={styles.privacyText}>Admin-created content settings, including recording metadata, categories, Featured selections, Carousel items, and uploaded Rabbi or recording covers, are retained by the backend so they can be shown in the service.</Text>
      </PrivacySection>

      <PrivacySection title="Cookies and local storage">
        <Text style={styles.privacyText}>Public listening features use local device or browser storage for the preferences listed above. The public site does not use advertising cookies. Admin sessions use a necessary authentication cookie and browser session storage; signing out or closing the applicable session removes access, and the server-issued session expires automatically.</Text>
      </PrivacySection>

      <PrivacySection title="Analytics and advertising">
        <Text style={styles.privacyText}>The current Shivti application code does not include advertising networks, behavioral advertising, or third-party analytics SDKs. Shivti does not sell personal information.</Text>
      </PrivacySection>

      <PrivacySection title="Third-party services">
        <Text style={styles.privacyText}>Shivti uses Google Drive as the source for recordings and Render to host the backend that serves the application's API and audio streams. These providers may process technical connection information necessary to deliver their services under their own policies.</Text>
      </PrivacySection>

      <PrivacySection title="Data security, retention, and deletion">
        <Text style={styles.privacyText}>Shivti keeps Google Drive service-account credentials on the server only; they are not included in the public website or Android app. Local listening preferences remain until you clear app data, browser site data, or uninstall the app. Admin session access expires automatically. Admin content and covers are retained until an authorized Admin changes or removes them, subject to the backend's configured storage lifecycle.</Text>
      </PrivacySection>

      <PrivacySection title="Children's privacy">
        <Text style={styles.privacyText}>Shivti is not directed at collecting personal information from children. Because public listening does not require a public account or personal information, Shivti does not knowingly collect personal information from children through normal use of the service.</Text>
      </PrivacySection>

      <PrivacySection title="Changes to this policy">
        <Text style={styles.privacyText}>Shivti may update this Privacy Policy when the service or applicable requirements change. The current version will be posted on this page with an updated effective date.</Text>
      </PrivacySection>

      <PrivacySection title="Contact">
        <Text style={styles.privacyText}>For privacy questions or requests, use the Shivti project support channel on GitHub.</Text>
        <Link href="https://github.com/DTorah/Darchei-Torah/issues" asChild><Pressable accessibilityLabel="Contact Shivti privacy support on GitHub" style={styles.privacyContact}><Text style={styles.privacyContactText}>Open Shivti support on GitHub</Text></Pressable></Link>
      </PrivacySection>
    </View>
  </View></ScrollView>;
}

function PrivacySection({ title, children }: { title: string; children: ReactNode }) {
  return <View style={styles.privacySection}><Text style={styles.privacyHeading}>{title}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  directoryTools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginTop: 24, marginBottom: 10 },
  directorySearch: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: design.colors.surface, borderWidth: 1, borderColor: design.colors.border, borderRadius: 12, paddingHorizontal: 14, flexGrow: 1, maxWidth: 440 },
  directoryInput: { flex: 1, minWidth: 0, minHeight: 48, color: design.colors.ink, fontSize: 15 },
  refreshNotice: { backgroundColor: design.colors.tint, borderRadius: 14, padding: 16, gap: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitleInverse: { color: design.colors.surface },
  featuredEyebrow: { color: design.colors.onNavy, fontSize: 9, fontWeight: '700', letterSpacing: 1.9, marginBottom: 10 },
  mastheadLogo: { height: 190, width: 190 },
  mastheadBrand: { alignItems: 'center', backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 28, borderWidth: 1, justifyContent: 'center', minHeight: 280 },
  mastheadNote: { color: design.colors.muted, fontSize: 9, fontWeight: '600', letterSpacing: 2, marginTop: 13 },
  mastheadRule: { backgroundColor: design.colors.gold, height: 2, marginTop: 25, width: 42 },
  mastheadDescription: { color: design.colors.muted, fontSize: 15, lineHeight: 25, marginTop: 20, maxWidth: 390 },
  mastheadTitleMobile: { fontSize: 36, lineHeight: 43, letterSpacing: -1 },
  mastheadTitle: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 48, fontWeight: '400', letterSpacing: -1.8, lineHeight: 55 },
  mastheadEyebrow: { color: design.colors.accentInk, fontSize: 10, fontWeight: '700', letterSpacing: 2.2, marginBottom: 16 },
  mastheadMediaWide: { flex: 0.56 },
  mastheadMedia: { minWidth: 0 },
  mastheadCopyWide: { flex: 0.44 },
  mastheadCopy: { paddingVertical: 16 },
  homeMastheadWide: { alignItems: 'center', flexDirection: 'row', gap: 36, minHeight: 320 },
  homeMasthead: { marginTop: 18, marginBottom: 6 },
  headerTop: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 20, justifyContent: 'space-between', paddingBottom: 18 },
  page: { backgroundColor: design.colors.canvas, flex: 1 },
  homePage: { backgroundColor: 'transparent' },
  homeBackdrop: { backgroundColor: design.colors.canvas, flex: 1 },
  homeBackdropBase: { ...StyleSheet.absoluteFill, backgroundColor: design.colors.canvas },
  homeBackdropDark: { ...StyleSheet.absoluteFill, backgroundColor: design.colors.navy },
  pageContent: { paddingBottom: 210 },
  shell: { alignSelf: 'center', maxWidth: 1320, paddingHorizontal: 24, width: '100%' },
  shellMobile: { paddingHorizontal: 20 },
  privacyHero: { marginTop: 38, maxWidth: 800 },
  privacyCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 20, borderWidth: 1, marginTop: 22, maxWidth: 920, padding: 26 },
  privacyLead: { color: design.colors.muted, fontSize: 16, lineHeight: 25 },
  privacySection: { borderTopColor: design.colors.border, borderTopWidth: 1, marginTop: 24, paddingTop: 24 },
  privacyHeading: { color: design.colors.ink, fontSize: 18, fontWeight: '800', marginBottom: 9 },
  privacyText: { color: design.colors.muted, fontSize: 14, lineHeight: 23, marginTop: 8 },
  privacyContact: { alignSelf: 'flex-start', backgroundColor: design.colors.tint, borderRadius: 999, marginTop: 14, paddingHorizontal: 14, paddingVertical: 10 },
  privacyContactText: { color: design.colors.accentInk, fontSize: 13, fontWeight: '800' },
  sessionCard: { backgroundColor: design.colors.tint, borderColor: '#cbded9', borderRadius: 28, borderWidth: 1, marginTop: 48, padding: 26, width: '100%' },
  timeFrameHeading: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between' },
  timeFrameControls: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: '#d4e3de', borderRadius: 16, borderWidth: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 20, marginTop: 22, padding: 18, width: '100%' },
  timeFrameSlider: { flex: 1, minWidth: 180 },
  timeFrameButton: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 22 },
  categoryTimeCard: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 16, borderWidth: 1, marginTop: 22, padding: 16 },
  homeCategoryFilter: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 10, borderWidth: 1, marginBottom: 10, marginTop: 8, paddingHorizontal: 9, paddingVertical: 5 },
  categoryGroup: { borderTopColor: design.colors.border, borderTopWidth: 1, marginTop: 14, paddingTop: 4 },
  categoryGroupTitle: { color: design.colors.ink, fontSize: 18, fontWeight: '800', marginTop: 8 },
  categoryTimeActions: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  sessionEyebrow: { color: design.colors.accentInk, fontSize: 9, fontWeight: '700', letterSpacing: 1.8 },
  sessionTitle: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 28, fontWeight: '400', letterSpacing: -0.6, marginTop: 8 },
  sessionDescription: { backgroundColor: design.colors.surface, borderColor: '#d4e3de', borderRadius: 999, borderWidth: 1, color: design.colors.accentInk, fontSize: 12, fontWeight: '700', paddingHorizontal: 14, paddingVertical: 9 },
  sessionFilterLabel: { color: design.colors.ink, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginTop: 22, textTransform: 'uppercase' },
  sessionTags: { gap: 8, paddingTop: 10, paddingBottom: 2 },
  sessionTag: { backgroundColor: design.colors.surface, borderColor: '#d4e3de', borderRadius: 10, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 9 },
  sessionTagSelected: { backgroundColor: design.colors.accent, borderColor: design.colors.accent },
  sessionTagText: { color: design.colors.muted, fontSize: 11, fontWeight: '600' },
  sessionTagTextSelected: { color: design.colors.surface },
  sessionOptions: { gap: 7, paddingVertical: 14 },
  sessionOption: { backgroundColor: design.colors.canvas, borderColor: design.colors.border, borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8 },
  sessionOptionActive: { backgroundColor: design.colors.accent, borderColor: design.colors.accent },
  sessionOptionText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700' },
  sessionOptionTextActive: { color: design.colors.surface },
  sessionButton: { alignItems: 'center', backgroundColor: design.colors.navy, borderRadius: 12, minHeight: 46, justifyContent: 'center', paddingHorizontal: 18 },
  sessionButtonDisabled: { opacity: 0.65 },
  sessionButtonText: { color: design.colors.surface, fontSize: 13, fontWeight: '800' },
  sessionResult: { color: design.colors.accent, fontSize: 13, fontWeight: '700', marginTop: 14 },
  sessionList: { marginTop: 8 },
  timeFrameResults: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  sessionItem: { color: design.colors.muted, fontSize: 12, marginTop: 5 },
  sessionPlay: { alignSelf: 'flex-start', borderColor: design.colors.border, borderRadius: 10, borderWidth: 1, marginTop: 12, paddingHorizontal: 14, paddingVertical: 9 },
  sessionPlayButton: { alignSelf: 'flex-start', backgroundColor: design.colors.accent, borderRadius: 10, marginTop: 12, paddingHorizontal: 14, paddingVertical: 9 },
  sessionPlayText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800' },
  sessionHint: { color: design.colors.muted, fontSize: 12, marginTop: 12 },
  sessionSliderLabel: { color: design.colors.ink, fontSize: 12, fontWeight: '700' },
  sessionSliderValue: { color: design.colors.accent, fontSize: 13, fontWeight: '800' },
  timeTrack: { backgroundColor: design.colors.border, borderRadius: 999, height: 16, marginTop: 12 },
  timeTrackCompact: { backgroundColor: design.colors.subtle, borderRadius: 999, height: 6, marginTop: 10 },
  timeFill: { backgroundColor: design.colors.accent, borderRadius: 999 },
  timeThumb: { backgroundColor: design.colors.surface, borderColor: design.colors.accent, borderWidth: 2 },
  header: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 24, borderWidth: 1, marginTop: 24, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 12, shadowColor: design.colors.navy, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.035, shadowRadius: 24 },
  headerMobile: { borderRadius: 20, marginTop: 12, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 10 },
  brandPressable: { alignItems: 'center', flexDirection: 'row', gap: 13 },
  brandLogo: { height: 56, width: 56 },
  brandTextWrap: { alignItems: 'flex-start' },
  logo: { color: design.colors.ink, fontSize: 28, fontWeight: '700', letterSpacing: -1 },
  tagline: { color: design.colors.accentInk, fontSize: 8, fontWeight: '700', letterSpacing: 1.7, marginTop: 3 },
  navScroll: { borderTopColor: design.colors.subtle, borderTopWidth: 1 },
  navWrapped: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 10 },
  nav: { alignItems: 'center', flexDirection: 'row', gap: 3, paddingTop: 12 },
  navItem: { borderRadius: 12, minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 9 },
  navItemMobile: { backgroundColor: design.colors.tint, minHeight: 36, paddingHorizontal: 10, paddingVertical: 7 },
  navItemActive: { backgroundColor: design.colors.navy },
  navText: { color: design.colors.muted, fontSize: 12, fontWeight: '600' },
  navTextActive: { color: design.colors.surface, fontWeight: '700' },
  playerLinkButton: { borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  playerLink: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700' },
  adminLinkButton: { paddingHorizontal: 12, paddingVertical: 8 },
  adminLinkText: { color: '#8598b8', fontSize: 12, fontWeight: '700' },
  searchColumn: { maxWidth: '100%', width: 470, flexShrink: 1, gap: 6 },
  search: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: design.colors.accent, borderRadius: 16, borderWidth: 2, flexDirection: 'row', minHeight: 50, paddingLeft: 14, paddingRight: 6, maxWidth: '100%', width: '100%' },
  searchRinged: { shadowColor: design.colors.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.18, shadowRadius: 8 },
  searchCatsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, paddingHorizontal: 2 },
  searchCatsLabel: { color: design.colors.muted, fontSize: 11, fontWeight: '700', marginRight: 2 },
  searchCatChip: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderWidth: 1, borderRadius: 999, justifyContent: 'center', minHeight: 34, paddingHorizontal: 11, paddingVertical: 6 },
  searchCatChipText: { color: design.colors.accentInk, fontSize: 11, fontWeight: '700' },
  wrapperUnboxed: { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, paddingHorizontal: 0 },
  searchMobile: { flexBasis: '100%', width: '100%' },
  searchIcon: { justifyContent: 'center', marginRight: 9 },
  searchInput: { color: design.colors.ink, flex: 1, fontSize: 13, minWidth: 0, paddingVertical: 12 },
  searchClear: { alignItems: 'center', backgroundColor: design.colors.subtle, borderRadius: 999, height: 24, justifyContent: 'center', marginRight: 4, width: 24 },
  searchClearText: { color: design.colors.muted, fontSize: 11, fontWeight: '700' },
  searchSubmit: { alignItems: 'center', backgroundColor: '#127d77', borderRadius: 10, height: 38, justifyContent: 'center', marginLeft: 8, paddingHorizontal: 16 },
  searchSubmitText: { color: design.colors.surface, fontSize: 12.5, fontWeight: '700', lineHeight: 15 },
  hero: {
    backgroundColor: design.colors.tint,
    borderColor: design.colors.border,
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
  heroCompact: { minHeight: 240 },
  featuredPlay: { alignSelf: 'flex-start', backgroundColor: design.colors.ink, borderRadius: 10, marginTop: 14, paddingHorizontal: 14, paddingVertical: 10 },
  featuredPlayText: { color: design.colors.surface, fontSize: 12, fontWeight: '800' },
  heroMobile: { flexDirection: 'column' },
  cover: { backgroundColor: design.colors.tint, height: 196, overflow: 'hidden', width: '100%' },
  coverLarge: { height: '100%', minHeight: 250, width: '34%' },
  coverLargeMobile: { minHeight: 210, width: '100%' },
  coverImage: { ...StyleSheet.absoluteFill },
  coverLoading: { ...StyleSheet.absoluteFill, backgroundColor: design.colors.border },
  coverFallback: { alignItems: 'center', backgroundColor: design.colors.tint, justifyContent: 'center' },
  coverLogo: { height: 88, width: 88 },
  coverMark: { color: design.colors.accent, fontFamily: 'serif', fontSize: 44, fontWeight: '700' },
  coverCaption: { color: design.colors.accentInk, fontSize: 9, fontWeight: '600', letterSpacing: 1.5, marginTop: 12 },
  heroCopy: { flex: 1, justifyContent: 'center', padding: 38 },
  heroCopyMobile: { padding: 24 },
  heroTitle: { color: design.colors.ink, fontSize: 31, fontWeight: '800', lineHeight: 37, marginTop: 12 },
  heroTitleMobile: { fontSize: 27, lineHeight: 33 },
  eyebrow: { color: design.colors.accent, fontSize: 11, fontWeight: '800', letterSpacing: 1.7 },
  heroMeta: { color: '#4c688d', fontSize: 14, marginTop: 12 },
  heroDescription: { color: design.colors.muted, fontSize: 15, lineHeight: 23, marginTop: 16, maxWidth: 540 },
  heroAction: { marginTop: 20 },
  section: { marginTop: 48 },
  sectionTop: { marginTop: 26 },
  featuredSectionMobile: { paddingHorizontal: 12 },
  featuredSection: { backgroundColor: design.colors.navy, borderColor: design.colors.navyRaised, borderRadius: 28, borderWidth: 1, marginTop: 26, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 10 },
  sectionTitleRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', marginBottom: 20 },
  sectionTitle: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 29, fontWeight: '400', letterSpacing: -0.7 },
  viewAll: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700', paddingVertical: 6 },
  shelf: { alignItems: 'stretch', gap: 20, paddingBottom: 20, paddingTop: 6 },
  shelfSubtitleRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: -8, marginBottom: 14 },
  shelfSubtitle: { backgroundColor: design.colors.mint, borderRadius: 8, color: design.colors.accentInk, fontSize: 11, fontWeight: '700', paddingHorizontal: 12, paddingVertical: 7 },
  shelfDescription: { color: design.colors.muted, fontSize: 12 },
  parshaShelf: { paddingTop: 16 },
  parshaNativeCardWrap: { width: 210 },
  parshaUniformCard: { backgroundColor: design.colors.surface, borderColor: '#c4d9d4', borderRadius: 16, borderWidth: 1, flex: 1, height: '100%', justifyContent: 'space-between', overflow: 'hidden' },
  parshaCardHeader: { alignItems: 'center', backgroundColor: design.colors.navy, flexDirection: 'row', gap: 10, height: 68, paddingHorizontal: 12, paddingVertical: 10 },
  parshaAvatar: { backgroundColor: design.colors.navyRaised, borderRadius: 10, height: 36, width: 36 },
  parshaAvatarFallback: { alignItems: 'center', justifyContent: 'center' },
  parshaAvatarText: { color: design.colors.mint, fontSize: 12, fontWeight: '700' },
  parshaHeaderCopy: { flex: 1, minWidth: 0 },
  parshaRabbiName: { color: design.colors.surface, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  parshaCount: { color: design.colors.mint, fontSize: 10, fontWeight: '600', marginTop: 2 },
  parshaCardBody: { flex: 1, justifyContent: 'space-between', padding: 12 },
  parshaTitleWrap: { minHeight: 38 },
  parshaCardTitle: { color: design.colors.ink, fontSize: 14, fontWeight: '600', letterSpacing: -0.2, lineHeight: 19 },
  parshaCardSubtitle: { color: design.colors.muted, fontSize: 11, lineHeight: 15, marginTop: 3 },
  digestLinkPill: { backgroundColor: design.colors.navy, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  digestLinkText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  parshaCardMeta: { color: design.colors.muted, fontSize: 11, lineHeight: 16, marginTop: 5 },
  parshaCardActions: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 10 },
  parshaCardFooter: { alignItems: 'center', backgroundColor: design.colors.tint, borderTopColor: design.colors.border, borderTopWidth: 1, flexDirection: 'row', height: 42, justifyContent: 'space-between', minHeight: 42, paddingHorizontal: 12, width: '100%' },
  parshaFooterText: { color: design.colors.accentInk, fontSize: 11, fontWeight: '700' },
  parshaFooterArrow: { color: design.colors.accentInk, fontSize: 14, fontWeight: '700' },
  parshaStack: { paddingTop: 10, width: 254 },
  stackBackLayer: { backgroundColor: design.colors.border, borderColor: design.colors.border, borderRadius: 18, borderWidth: 1, height: 70, left: 12, position: 'absolute', right: 12, top: 0 },
  stackMiddleLayer: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 18, borderWidth: 1, height: 70, left: 6, position: 'absolute', right: 6, top: 5 },
  stackContent: { backgroundColor: design.colors.surface, borderColor: '#c4d9d4', borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  stackHeading: { alignItems: 'center', backgroundColor: design.colors.navy, flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between', padding: 16 },
  stackRabbiName: { color: design.colors.surface, flexShrink: 1, fontSize: 13, fontWeight: '700', lineHeight: 20 },
  stackCount: { color: design.colors.mint, fontSize: 10, fontWeight: '600' },
  recordingCardCompact: { borderColor: design.colors.border, borderRadius: 0, borderWidth: 0, borderBottomWidth: 1, shadowOpacity: 0, width: '100%' },
  cardBodyCompact: { minHeight: 0, padding: 18 },
  stackToggle: { alignItems: 'center', backgroundColor: design.colors.tint, flexDirection: 'row', justifyContent: 'space-between', minHeight: 50, paddingHorizontal: 18 },
  stackToggleText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700' },
  stackToggleIcon: { color: design.colors.accentInk, fontSize: 20 },
  recordingCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 20, borderWidth: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', width: 254, shadowColor: design.colors.navy, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.04, shadowRadius: 18 },
  cardBody: { flex: 1, justifyContent: 'space-between', minHeight: 184, padding: 18 },
  cardCategory: { color: design.colors.accentInk, fontSize: 9, fontWeight: '700', letterSpacing: 1.3, textTransform: 'uppercase' },
  cardTitle: { color: design.colors.ink, fontSize: 16, fontWeight: '600', letterSpacing: -0.25, lineHeight: 23, marginTop: 9 },
  cardTitleFixed: { minHeight: 46 },
  cardSubtitle: { color: design.colors.muted, fontSize: 12.5, lineHeight: 17.5, marginTop: 3, marginBottom: 4 },
  hotlineCode: { color: design.colors.accentInk, fontSize: 11, fontWeight: '600', marginTop: 10, fontVariant: ['tabular-nums'] },
  cardMeta: { color: design.colors.muted, fontSize: 13, lineHeight: 19, marginTop: 8 },
  cardDate: { color: design.colors.muted, fontSize: 11, marginTop: 5 },
  cardSkip: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 9, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 9 },
  cardSkipSmall: { borderRadius: 9, justifyContent: 'center', minHeight: 36, paddingHorizontal: 9, paddingVertical: 6 },
  cardSkipText: { color: design.colors.accentInk, fontSize: 10, fontWeight: '800' },
  cardSkipTextSmall: { fontSize: 9 },
  cardActions: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 14 },
  cardActionButton: { alignItems: 'center', backgroundColor: design.colors.canvas, borderColor: design.colors.border, borderRadius: 10, borderWidth: 1, height: 38, justifyContent: 'center', width: 38 },
  cardActionButtonSmall: { borderRadius: 9, height: 36, width: 36 },
  cardPlay: { backgroundColor: design.colors.navy, borderColor: design.colors.navy },
  cardActionPressed: { opacity: 0.72, transform: [{ scale: 0.95 }] },
  cardActionSelected: { backgroundColor: design.colors.mint, borderColor: design.colors.accent },
  favorite: { color: design.colors.accentInk, fontSize: 19 },
  queue: { color: design.colors.accentInk, fontSize: 20 },
  download: { color: design.colors.accentInk, fontSize: 18 },
  playIcon: { color: design.colors.surface, fontSize: 11, fontWeight: '800' },
  rabbiCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 22, borderWidth: 1, padding: 12, width: 210 },
  rabbiPhoto: { backgroundColor: design.colors.tint, borderRadius: 14, height: 186, width: '100%' },
  rabbiFallback: { alignItems: 'center', justifyContent: 'center' },
  rabbiInitials: { color: design.colors.accent, fontSize: 38, fontWeight: '800' },
  rabbiName: { color: design.colors.ink, fontSize: 16, fontWeight: '600', marginTop: 14, paddingHorizontal: 4 },
  rabbiDescription: { color: design.colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6, paddingHorizontal: 4, paddingBottom: 7 },
  rabbiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 },
  browseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, marginTop: 36 },
  browseCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 24, borderWidth: 1, flexBasis: 260, flexGrow: 1, minHeight: 205, padding: 26 },
  browseDescription: { color: design.colors.muted, fontSize: 14, lineHeight: 22, marginTop: 12, maxWidth: 280 },
  browseArrow: { color: design.colors.accentInk, fontSize: 11, fontWeight: '700', letterSpacing: 0.3, marginTop: 28 },
  categoryCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 18, borderWidth: 1, minHeight: 126, padding: 22, width: 220 },
  categoryName: { color: design.colors.ink, fontSize: 18, fontWeight: '600', letterSpacing: -0.4 },
  categoryDescription: { color: design.colors.muted, fontSize: 12, lineHeight: 20, marginTop: 10 },
  recordingGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 28 },
  pageEyebrow: { color: design.colors.accentInk, fontSize: 10, fontWeight: '700', letterSpacing: 2, marginTop: 48 },
  pageTitle: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 42, fontWeight: '400', letterSpacing: -1.2, lineHeight: 50, marginTop: 12 },
  pageDescription: { color: design.colors.muted, fontSize: 15, lineHeight: 26, marginTop: 16, maxWidth: 650 },
  state: { alignItems: 'center', minHeight: 360, justifyContent: 'center' },
  stateTitle: { color: design.colors.ink, fontSize: 24, fontWeight: '800', marginTop: 15 },
  stateText: { color: design.colors.muted, fontSize: 14, marginTop: 12, textAlign: 'center' },
  libraryLoading: { alignItems: 'center', alignSelf: 'center', flexDirection: 'column', gap: 8, justifyContent: 'center', marginTop: 30, maxWidth: 420, minHeight: 92, paddingHorizontal: 16, width: '100%' },
  loadingWave: { alignItems: 'center', flexDirection: 'row', gap: 3, height: 24, justifyContent: 'center', width: 32 },
  loadingWaveBar: { backgroundColor: '#159b95', borderRadius: 2, width: 3 },
  loadingMessage: { color: '#087e79', fontSize: 14, fontWeight: '700', lineHeight: 20, textAlign: 'center' },
});
