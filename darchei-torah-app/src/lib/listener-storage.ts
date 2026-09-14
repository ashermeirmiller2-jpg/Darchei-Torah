import AsyncStorage from '@react-native-async-storage/async-storage';

export const listenerStorageKeys = {
  favorites: '@darchei-torah/favorites',
  positions: '@darchei-torah/positions',
  playlists: '@darchei-torah/playlists',
  recent: '@darchei-torah/recent',
  playbackRate: '@darchei-torah/playback-rate',
};

export async function readStored<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function writeStored<T>(key: string, value: T) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Local preferences should never interrupt playback.
  }
}
