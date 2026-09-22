import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { PublicRecordingList } from '@/components/public-site';
import { apiUrl } from '@/lib/public-recordings';

type Recording = { id: string; name: string; title?: string; streamUrl: string };
export default function SearchPage() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setRecordings(null);
    setError(null);
    fetch(apiUrl(`/api/search?q=${encodeURIComponent(q || '')}`))
      .then(async (response) => {
        const payload = await response.json() as { results?: Recording[]; error?: string };
        if (!response.ok) throw new Error(payload.error || 'Unable to search recordings');
        setRecordings(payload.results || []);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to search recordings'));
  }, [q]);
  if (recordings === null) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}><ActivityIndicator color="#b56a3b" /></View>;
  if (error) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 }}><Text style={{ color: '#b42318' }}>{error}</Text></View>;
  return <PublicRecordingList title={`Search results${q ? ` for “${q}”` : ''}`} recordings={recordings} />;
}