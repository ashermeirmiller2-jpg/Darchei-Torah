import { useAudioPlayer, useAudioPlayerStatus, type AudioSource } from 'expo-audio';
import { usePathname, useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { readStored, listenerStorageKeys, writeStored } from '@/lib/listener-storage';

export type ListenerRecording = {
  id: string;
  title: string;
  speaker: string;
  rabbiId?: string | null;
  category: string;
  source: AudioSource;
  coverUrl: string | null;
  coverAsset: number;
  date?: string;
  recordedDateLabel?: string | null;
  description?: string;
  durationSeconds?: number | null;
  autoStartSeconds?: number;
  shiurStartSeconds?: number | null;
  shiurStartSource?: 'automatic' | 'manual' | null;
  shiurStartConfidence?: number | null;
  shiurSkipEnabled?: boolean;
};
export const PLAYBACK_RATES = [1, 1.25, 1.5, 2];
export function normalizePlaybackRate(rate: unknown) {
  const numericRate = Number(rate);
  return PLAYBACK_RATES.includes(numericRate) ? numericRate : 1;
}
export function getShiurSkipSeconds(recording: Partial<ListenerRecording> | null | undefined) {
  if (!recording || recording.shiurSkipEnabled === false) return null;
  const seconds = Number(recording.shiurStartSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return seconds;
}

type Playlist = { id: string; name: string; recordingIds: string[] };
export type RepeatMode = 'off' | 'all' | 'one';
type ListenerContextValue = {
  player: ReturnType<typeof useAudioPlayer>;
  status: ReturnType<typeof useAudioPlayerStatus>;
  activeRecording: ListenerRecording | null;
  queue: ListenerRecording[];
  favorites: string[];
  positions: Record<string, number>;
  playlists: Playlist[];
  recent: string[];
  playbackRate: number;
  playbackRateError: string | null;
  sleepTimer: { minutes: number; endsAt: number } | null;
  repeatMode: RepeatMode;
  toggleFavorite: (id: string) => void;
  isFavorite: (id: string) => boolean;
  play: (recording: ListenerRecording, queue?: ListenerRecording[], startAtSeconds?: number) => void;
  playAll: (recordings: ListenerRecording[], shuffle?: boolean) => void;
  next: () => void;
  previous: () => void;
  toggleShuffle: () => void;
  shuffle: boolean;
  savePosition: () => void;
  createPlaylist: (name: string) => void;
  renamePlaylist: (id: string, name: string) => void;
  deletePlaylist: (id: string) => void;
  addToPlaylist: (playlistId: string, recordingId: string) => void;
  removeFromPlaylist: (playlistId: string, recordingId: string) => void;
  reorderPlaylist: (playlistId: string, recordingIds: string[]) => void;
  openFullPlayer: () => void;
  seekTo: (seconds: number) => void;
  seekBy: (seconds: number) => void;
  resumeFromSavedPosition: () => void;
  setSleepTimer: (minutes: number | null) => void;
  addToQueue: (recording: ListenerRecording) => void;
  removeFromQueue: (id: string) => void;
  clearQueue: () => void;
  setPlaybackRate: (rate: number) => void;
  setRepeatMode: (mode: RepeatMode) => void;
};

const ListenerContext = createContext<ListenerContextValue | null>(null);

export function ListenerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(Platform.OS !== 'web');
  useEffect(() => {
    if (Platform.OS === 'web') setReady(true);
  }, []);
  if (!ready) return <ListenerContext.Provider value={bootstrapValue}>{children}</ListenerContext.Provider>;
  return <ListenerRuntime>{children}</ListenerRuntime>;
}

const bootstrapPlayer = {
  play: () => {},
  pause: () => {},
  seekTo: (_seconds: number) => {},
  replace: (_source: AudioSource) => {},
  setPlaybackRate: (_rate: number) => {},
} as ReturnType<typeof useAudioPlayer>;
const bootstrapStatus = {
  didJustFinish: false,
  currentTime: 0,
  duration: 0,
  playing: false,
} as ReturnType<typeof useAudioPlayerStatus>;
const bootstrapValue: ListenerContextValue = {
  player: bootstrapPlayer,
  status: bootstrapStatus,
  activeRecording: null,
  queue: [],
  favorites: [],
  positions: {},
  playlists: [],
  recent: [],
  playbackRate: 1,
  playbackRateError: null,
  sleepTimer: null,
  repeatMode: 'off',
  toggleFavorite: () => {},
  isFavorite: () => false,
  play: () => {},
  playAll: () => {},
  next: () => {},
  previous: () => {},
  toggleShuffle: () => {},
  shuffle: false,
  savePosition: () => {},
  createPlaylist: () => {},
  renamePlaylist: () => {},
  deletePlaylist: () => {},
  addToPlaylist: () => {},
  removeFromPlaylist: () => {},
  reorderPlaylist: () => {},
  openFullPlayer: () => {},
  seekTo: () => {},
  seekBy: () => {},
  resumeFromSavedPosition: () => {},
  setSleepTimer: () => {},
  addToQueue: () => {},
  removeFromQueue: () => {},
  clearQueue: () => {},
  setPlaybackRate: () => {},
  setRepeatMode: () => {},
};

function ListenerRuntime({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const router = useRouter();
  const pathname = usePathname();
  const [activeRecording, setActiveRecording] = useState<ListenerRecording | null>(null);
  const [queue, setQueue] = useState<ListenerRecording[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [playbackRateError, setPlaybackRateError] = useState<string | null>(null);
  const [sleepTimer, setSleepTimerState] = useState<{ minutes: number; endsAt: number } | null>(null);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [shuffle, setShuffle] = useState(false);
  const hydrated = useRef(false);
  const restorePending = useRef<string | null>(null);
  const startPending = useRef<{ id: string; seconds: number } | null>(null);
  const playbackRequest = useRef(0);
  const lastRecentId = useRef<string | null>(null);
  const wasPlaying = useRef(false);
  const lastSavedRecordingId = useRef<string | null>(null);
  const lastSavedAt = useRef(0);
  const latestPlayback = useRef({ activeRecording, currentTime: status.currentTime, duration: status.duration, positions });
  latestPlayback.current = { activeRecording, currentTime: status.currentTime, duration: status.duration, positions };
  const savePosition = useCallback(() => {
    const { activeRecording: recording, currentTime, duration } = latestPlayback.current;
    if (!recording || !Number.isFinite(currentTime) || currentTime <= 0 || (Number.isFinite(duration) && duration > 0 && currentTime >= duration)) return;
    setPositions((current) => ({ ...current, [recording.id]: currentTime }));
  }, []);
  const applyPlaybackRate = useCallback((rate: number) => {
    const nextRate = normalizePlaybackRate(rate);
    try {
      player.setPlaybackRate(nextRate, 'high');
      if (Number.isFinite(player.playbackRate) && Math.abs(player.playbackRate - nextRate) > 0.01) {
        throw new Error('Audio engine rejected the selected playback speed');
      }
      setPlaybackRateError(null);
      return true;
    } catch {
      setPlaybackRateError(`Playback speed ${nextRate.toFixed(1)}x is unavailable on this device.`);
      setPlaybackRateState(1);
      return false;
    }
  }, [player]);

  useEffect(() => {
    Promise.all([
      readStored(listenerStorageKeys.favorites, [] as string[]),
      readStored(listenerStorageKeys.positions, {} as Record<string, number>),
      readStored(listenerStorageKeys.playlists, [] as Playlist[]),
      readStored(listenerStorageKeys.recent, [] as string[]),
      readStored(listenerStorageKeys.playbackRate, 1),
    ]).then(([storedFavorites, storedPositions, storedPlaylists, storedRecent, storedRate]) => {
      setFavorites(storedFavorites);
      setPositions(storedPositions);
      setPlaylists(storedPlaylists);
      setRecent(storedRecent);
      setPlaybackRateState(normalizePlaybackRate(storedRate));
      hydrated.current = true;
    });
  }, []);

  useEffect(() => { if (hydrated.current) void writeStored(listenerStorageKeys.favorites, favorites); }, [favorites]);
  useEffect(() => { if (hydrated.current) void writeStored(listenerStorageKeys.positions, positions); }, [positions]);
  useEffect(() => { if (hydrated.current) void writeStored(listenerStorageKeys.playlists, playlists); }, [playlists]);
  useEffect(() => { if (hydrated.current) void writeStored(listenerStorageKeys.recent, recent); }, [recent]);
  useEffect(() => { if (hydrated.current) void writeStored(listenerStorageKeys.playbackRate, playbackRate); }, [playbackRate]);
  useEffect(() => { applyPlaybackRate(playbackRate); }, [applyPlaybackRate, playbackRate]);
  useEffect(() => {
    if (activeRecording) applyPlaybackRate(playbackRate);
  }, [activeRecording, applyPlaybackRate, playbackRate, status.duration]);

  useEffect(() => {
    if (status.didJustFinish) {
      if (activeRecording && (repeatMode === 'one' || (repeatMode === 'all' && queue.length === 1))) {
        const start = Math.min(activeRecording.autoStartSeconds ?? 0, Math.max(0, status.duration - 1));
        const request = playbackRequest.current;
        const restart = () => { if (playbackRequest.current === request) player.play(); };
        void player.seekTo(start).then(restart, restart);
        return;
      }
      if (activeRecording) setPositions((current) => { const nextPositions = { ...current }; delete nextPositions[activeRecording.id]; return nextPositions; });
      next();
    }
  }, [status.didJustFinish]);

  useEffect(() => {
    if (!activeRecording) return;
    if (lastSavedRecordingId.current !== activeRecording.id) {
      lastSavedRecordingId.current = activeRecording.id;
      lastSavedAt.current = status.currentTime;
      return;
    }
    if (Math.abs(status.currentTime - lastSavedAt.current) >= 5) {
      lastSavedAt.current = status.currentTime;
      savePosition();
    }
  }, [activeRecording, savePosition, status.currentTime]);

  useEffect(() => {
    if (!sleepTimer) return;
    const timer = setTimeout(() => {
      const { activeRecording: recording, currentTime, duration, positions: currentPositions } = latestPlayback.current;
      if (recording && Number.isFinite(currentTime) && currentTime > 0 && (!duration || currentTime < duration)) {
        const nextPositions = { ...currentPositions, [recording.id]: currentTime };
        setPositions(nextPositions);
        void writeStored(listenerStorageKeys.positions, nextPositions);
      }
      player.pause();
      setSleepTimerState(null);
    }, Math.max(0, sleepTimer.endsAt - Date.now()));
    return () => clearTimeout(timer);
  }, [player, sleepTimer]);

  useEffect(() => {
    if (!status.playing) lastRecentId.current = null;
    if (activeRecording && status.playing && lastRecentId.current !== activeRecording.id) {
      lastRecentId.current = activeRecording.id;
      setRecent((current) => [activeRecording.id, ...current.filter((id) => id !== activeRecording.id)].slice(0, 30));
    }
  }, [activeRecording, status.playing]);

  useEffect(() => {
    if (wasPlaying.current && !status.playing) savePosition();
    wasPlaying.current = status.playing;
  }, [status.playing]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') savePosition();
    });
    return () => {
      savePosition();
      subscription.remove();
    };
  }, [savePosition]);

  useEffect(() => {
    if (activeRecording && restorePending.current === activeRecording.id && status.duration > 0) {
      const position = Number(positions[activeRecording.id]);
      if (Number.isFinite(position) && position > 5 && position < status.duration - 5) player.seekTo(position);
      restorePending.current = null;
    }
  }, [activeRecording, positions, status.duration]);

  useEffect(() => {
    const pending = startPending.current;
    if (!pending || activeRecording?.id !== pending.id || !status.isLoaded || status.duration <= 0) return;
    const request = playbackRequest.current;
    const resume = () => { if (playbackRequest.current === request) player.play(); };
    startPending.current = null;
    void player.seekTo(Math.min(pending.seconds, Math.max(0, status.duration - 1))).then(resume, resume);
  }, [activeRecording, player, status.duration, status.isLoaded]);

  const orderedQueue = useMemo(() => queue, [queue]);
  const play = (recording: ListenerRecording, nextQueue = queue, startAtSeconds?: number) => {
    if (activeRecording?.id === recording.id) {
      if (status.playing) { savePosition(); player.pause(); } else player.play();
      return;
    }
    savePosition();
    setActiveRecording(recording);
    setQueue(nextQueue.length ? nextQueue : [recording]);
    playbackRequest.current += 1;
    const automaticStart = recording.autoStartSeconds ?? 0;
    const saved = positions[recording.id];
    const canResume = saved > 5 && (!recording.durationSeconds || saved < recording.durationSeconds - 5);
    const initialPosition = startAtSeconds ?? (automaticStart > 0 && canResume ? saved : automaticStart);
    restorePending.current = startAtSeconds === undefined && automaticStart === 0 ? recording.id : null;
    startPending.current = initialPosition > 0 ? { id: recording.id, seconds: initialPosition } : null;
    player.replace(recording.source);
    applyPlaybackRate(playbackRate);
    if (!startPending.current) player.play();
  };
  const playAll = (recordings: ListenerRecording[], shouldShuffle = shuffle) => {
    const nextQueue = [...recordings];
    if (shouldShuffle) nextQueue.sort(() => Math.random() - 0.5);
    if (nextQueue[0]) { setShuffle(shouldShuffle); play(nextQueue[0], nextQueue); }
  };
  const next = () => {
    if (!activeRecording || !orderedQueue.length) return;
    if (shuffle) {
      const alternatives = orderedQueue.filter((item) => item.id !== activeRecording.id);
      const randomRecording = alternatives[Math.floor(Math.random() * alternatives.length)];
      if (randomRecording) { play(randomRecording, orderedQueue); return; }
    }
    const index = orderedQueue.findIndex((item) => item.id === activeRecording.id);
    const nextRecording = orderedQueue[index + 1];
    if (nextRecording) play(nextRecording, orderedQueue);
    else if (repeatMode === 'all') play(orderedQueue[0], orderedQueue);
    else player.pause();
  };
  const previous = () => {
    if (!activeRecording || !orderedQueue.length) return;
    if (status.currentTime > (activeRecording.autoStartSeconds ?? 0) + 5) {
      player.seekTo(activeRecording.autoStartSeconds ?? 0);
      return;
    }
    const index = orderedQueue.findIndex((item) => item.id === activeRecording.id);
    const previousRecording = orderedQueue[index - 1];
    if (previousRecording) play(previousRecording, orderedQueue);
  };
  const seekBy = (seconds: number) => {
    if (!Number.isFinite(seconds)) return;
    const current = Number(status.currentTime);
    const duration = Number(status.duration);
    const upperBound = Number.isFinite(duration) && duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
    const next = Math.max(0, Math.min(upperBound, (Number.isFinite(current) ? current : 0) + seconds));
    player.seekTo(next);
  };
  const resumeFromSavedPosition = () => {
    if (!activeRecording) return;
    const saved = Number(positions[activeRecording.id]);
    if (!Number.isFinite(saved) || saved <= 5) return;
    const duration = Number(status.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
      startPending.current = { id: activeRecording.id, seconds: saved };
      player.pause();
      return;
    }
    const target = Math.min(saved, Math.max(0, duration - 1));
    player.seekTo(target);
    player.play();
  };
  const setSleepTimer = (minutes: number | null) => {
    if (minutes === null) {
      setSleepTimerState(null);
      return;
    }
    if (![15, 30, 60].includes(minutes)) return;
    setSleepTimerState({ minutes, endsAt: Date.now() + minutes * 60_000 });
  };
  const toggleFavorite = (id: string) => setFavorites((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const createPlaylist = (name: string) => { const cleanName = name.trim(); if (cleanName) setPlaylists((current) => [...current, { id: `playlist_${Date.now()}`, name: cleanName, recordingIds: [] }]); };
  const renamePlaylist = (id: string, name: string) => setPlaylists((current) => current.map((playlist) => playlist.id === id ? { ...playlist, name: name.trim() || playlist.name } : playlist));
  const deletePlaylist = (id: string) => setPlaylists((current) => current.filter((playlist) => playlist.id !== id));
  const addToPlaylist = (playlistId: string, recordingId: string) => setPlaylists((current) => current.map((playlist) => playlist.id === playlistId && !playlist.recordingIds.includes(recordingId) ? { ...playlist, recordingIds: [...playlist.recordingIds, recordingId] } : playlist));
  const removeFromPlaylist = (playlistId: string, recordingId: string) => setPlaylists((current) => current.map((playlist) => playlist.id === playlistId ? { ...playlist, recordingIds: playlist.recordingIds.filter((id) => id !== recordingId) } : playlist));
  const reorderPlaylist = (playlistId: string, recordingIds: string[]) => setPlaylists((current) => current.map((playlist) => playlist.id === playlistId ? { ...playlist, recordingIds } : playlist));
  const addToQueue = (recording: ListenerRecording) => setQueue((current) => current.some((item) => item.id === recording.id) ? current : [...current, recording]);
  const removeFromQueue = (id: string) => setQueue((current) => current.filter((item) => item.id !== id));
  const clearQueue = () => setQueue(activeRecording ? [activeRecording] : []);
  const setPlaybackRate = (rate: number) => {
    const nextRate = normalizePlaybackRate(rate);
    setPlaybackRateState(nextRate);
    applyPlaybackRate(nextRate);
  };
  const openFullPlayer = () => { if (activeRecording && pathname !== '/player') router.push('/player' as never); };
  const value = { player, status, activeRecording, queue, favorites, positions, playlists, recent, playbackRate, playbackRateError, sleepTimer, repeatMode, toggleFavorite, isFavorite: (id: string) => favorites.includes(id), play, playAll, next, previous, toggleShuffle: () => setShuffle((value) => !value), shuffle, savePosition, seekTo: (seconds: number) => player.seekTo(seconds), seekBy, resumeFromSavedPosition, setSleepTimer, createPlaylist, renamePlaylist, deletePlaylist, addToPlaylist, removeFromPlaylist, reorderPlaylist, addToQueue, removeFromQueue, clearQueue, setPlaybackRate, setRepeatMode, openFullPlayer };
  return <ListenerContext.Provider value={value}>{children}</ListenerContext.Provider>;
}

export function useListener() {
  const context = useContext(ListenerContext);
  if (!context) throw new Error('useListener must be used inside ListenerProvider');
  return context;
}
