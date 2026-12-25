import type { ShiurSourceRef } from '@/lib/shiur-insights';

export type SourceReaderModalProps = {
  source: ShiurSourceRef;
  theme?: 'day' | 'paper' | 'night';
  lang?: 'en' | 'he';
  onJumpToTime?: (seconds: number) => void;
  onClose: () => void;
};

export function SourceReaderModal(_props: SourceReaderModalProps) {
  return null;
}
