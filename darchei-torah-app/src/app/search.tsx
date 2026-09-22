import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { PublicRecordingList } from '@/components/public-site';
import { apiUrl } from '@/lib/public-recordings';

type Recording = { id: string; name: string; title?: string; streamUrl: string };
export default function SearchPage() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  useEffect(() => {
    fetch(apiUrl(`/api/search?q=${encodeURIComponent(q || '')}`))
      .then((response) => response.json())
      .then((payload: { results?: Recording[] }) => setRecordings(payload.results || []))
      .catch(() => setRecordings([]));
  }, [q]);
  if (recordings === null) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}><ActivityIndicator color="#b56a3b" /></View>;
  return <PublicRecordingList title={`Search results${q ? ` for “${q}”` : ''}`} recordings={recordings} />;
}