import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { publicDesign as design } from '@/constants/public-design';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import type { Mp3TagMetadata } from '@/lib/id3';
import { downloadMp3SeriesAsZip, downloadPrintablesAsZip } from '@/lib/zip';

export function BatchDownloadButtons({
  items,
  bundleLabel,
}: {
  items: Mp3TagMetadata[];
  bundleLabel: string;
}) {
  const [busyMode, setBusyMode] = useState<'mp3' | 'printable' | null>(null);
  const [status, setStatus] = useState('');

  if (Platform.OS !== 'web' || items.length < 2) return null;

  const printableCount = items.filter((i) => hasFullTranscript(i.id)).length;
  const maxMp3Batch = items.slice(0, 25);

  const runZip = async (mode: 'mp3' | 'printable') => {
    if (busyMode) return;
    setBusyMode(mode);
    setStatus(mode === 'mp3' ? `Preparing 0/${maxMp3Batch.length} MP3s…` : `Preparing 0/${printableCount} files…`);
    try {
      const fn = mode === 'mp3' ? downloadMp3SeriesAsZip : downloadPrintablesAsZip;
      const list = mode === 'mp3' ? maxMp3Batch : items;
      const res = await fn(list, bundleLabel, (done, total) => {
        setStatus(mode === 'mp3' ? `Packing MP3 ${done}/${total}…` : `Packing file ${done}/${total}…`);
      });
      setStatus(
        res.skipped > 0
          ? `Downloaded ${res.added} (${res.skipped} skipped)`
          : `Downloaded ${res.added} files`,
      );
      window.setTimeout(() => setStatus(''), 4500);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'ZIP download failed.');
      window.setTimeout(() => setStatus(''), 5000);
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        disabled={Boolean(busyMode)}
        onPress={() => void runZip('mp3')}
        style={({ pressed }) => [styles.pill, busyMode && styles.disabled, pressed && styles.pressed]}>
        <Text style={styles.pillText}>
          {busyMode === 'mp3' ? status : `↓ MP3s ZIP (${maxMp3Batch.length})`}
        </Text>
      </Pressable>
      {printableCount > 0 && (
        <Pressable
          accessibilityRole="button"
          disabled={Boolean(busyMode)}
          onPress={() => void runZip('printable')}
          style={({ pressed }) => [styles.pill, styles.pillSecondary, busyMode && styles.disabled, pressed && styles.pressed]}>
          <Text style={styles.pillText}>
            {busyMode === 'printable' ? status : `↓ Printables ZIP (${printableCount})`}
          </Text>
        </Pressable>
      )}
      {!busyMode && Boolean(status) && <Text style={styles.statusText}>{status}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  pill: {
    backgroundColor: design.colors.tint,
    borderColor: design.colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillSecondary: {
    backgroundColor: design.colors.surface,
  },
  pillText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.78 },
  statusText: { color: design.colors.muted, fontSize: 12, fontWeight: '600' },
});
