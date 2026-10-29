export const DURATION_RANGES = [
  { id: 'any', label: 'Any Length' },
  { id: 'under-15', label: 'Under 15 min' },
  { id: '15-30', label: '15–30 min' },
  { id: '30-60', label: '30–60 min' },
  { id: '60-plus', label: '60+ min' },
] as const;

export type DurationRangeId = typeof DURATION_RANGES[number]['id'];

export function matchesDurationRange(durationSeconds: number | null | undefined, range: DurationRangeId) {
  if (range === 'any') return true;
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return false;
  if (range === 'under-15') return durationSeconds < 15 * 60;
  if (range === '15-30') return durationSeconds >= 15 * 60 && durationSeconds < 30 * 60;
  if (range === '30-60') return durationSeconds >= 30 * 60 && durationSeconds < 60 * 60;
  return durationSeconds >= 60 * 60;
}
