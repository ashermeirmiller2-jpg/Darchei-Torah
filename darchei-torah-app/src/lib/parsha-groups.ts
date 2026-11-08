type RabbiRecording = { id: string; rabbiId?: string | null; rabbiName?: string | null };

// Preserve shelf order, using a stable Rabbi ID whenever the catalog supplies one.
export function groupParshaRecordings<T extends RabbiRecording>(recordings: T[]) {
  const normalizeName = (name?: string | null) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const idsByName = new Map<string, Set<string>>();
  for (const recording of recordings) {
    const name = normalizeName(recording.rabbiName);
    if (!name || !recording.rabbiId) continue;
    const ids = idsByName.get(name) || new Set<string>();
    ids.add(recording.rabbiId);
    idsByName.set(name, ids);
  }
  const groups = new Map<string, { key: string; recordings: T[] }>();
  for (const recording of recordings) {
    const name = normalizeName(recording.rabbiName);
    const matchingIds = idsByName.get(name);
    const rabbiId = recording.rabbiId || (matchingIds?.size === 1 ? [...matchingIds][0] : null);
    // Unknown speakers stay separate rather than becoming a misleading Rabbi stack.
    const key = rabbiId ? `rabbi:${rabbiId}` : name ? `name:${name}` : `recording:${recording.id}`;
    const group = groups.get(key) || { key, recordings: [] };
    group.recordings.push(recording);
    groups.set(key, group);
  }
  return [...groups.values()];
}
