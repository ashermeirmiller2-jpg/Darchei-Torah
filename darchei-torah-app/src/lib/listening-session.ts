export type ListeningSessionRecording = {
  id: string;
  durationSeconds?: number | null;
  category?: string;
  categoryId?: string | null;
  categoryPath?: Array<{ id: string; name: string }>;
  rabbiName?: string | null;
};

export function buildListeningSession(
  recordings: ListeningSessionRecording[],
  minutes: number,
  categoryIds: string[] = [],
  rabbiNames: string[] = [],
) {
  const limitSeconds = Math.max(0, minutes) * 60;
  const selectedCategories = new Set(categoryIds);
  const selectedRabbis = new Set(rabbiNames);
  const matches = recordings.filter((recording) => {
    const categoryMatches = !selectedCategories.size
      || selectedCategories.has(recording.categoryId || '')
      || (recording.categoryPath || []).some((category) => selectedCategories.has(category.id));
    const rabbiMatches = !selectedRabbis.size || selectedRabbis.has(recording.rabbiName || '');
    return categoryMatches && rabbiMatches && Number(recording.durationSeconds) > 0;
  });
  if (!limitSeconds) return matches;

  const session: ListeningSessionRecording[] = [];
  let totalSeconds = 0;
  for (const recording of matches) {
    const duration = Number(recording.durationSeconds);
    if (totalSeconds + duration > limitSeconds) continue;
    session.push(recording);
    totalSeconds += duration;
  }
  return session;
}
