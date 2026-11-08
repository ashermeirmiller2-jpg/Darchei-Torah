import { publicDesign as design } from '@/constants/public-design';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { PublicRecordingList } from '@/components/public-site';
import { fetchPublicJson } from '@/lib/public-api-cache';

type Recording = { id: string; name: string; title?: string; streamUrl: string; rabbiName?: string | null; category?: string };
type Filters = { rabbis?: string[]; categories?: string[]; collections?: string[] };
export default function SearchPage() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [filters, setFilters] = useState<Filters>({});
  const [rabbi, setRabbi] = useState('');
  const [category, setCategory] = useState('');
  const [collection, setCollection] = useState('');
  const [sort, setSort] = useState('relevance');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setRecordings(null);
    setError(null);
    fetchPublicJson<{ results?: Recording[]; filters?: Filters }>(`/api/search?q=${encodeURIComponent(q || '')}&rabbi=${encodeURIComponent(rabbi)}&category=${encodeURIComponent(category)}&collection=${encodeURIComponent(collection)}&sort=${sort}`, 30_000)
      .then((payload) => { setRecordings(payload.results || []); setFilters(payload.filters || {}); })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to search recordings'));
  }, [q, rabbi, category, collection, sort]);
  const filterOptions = useMemo(() => [
    ...(filters.rabbis || []).map((item) => ({ label: item, value: item, setter: setRabbi, active: rabbi })),
    ...(filters.categories || []).map((item) => ({ label: item, value: item, setter: setCategory, active: category })),
    ...(filters.collections || []).map((item) => ({ label: item, value: item, setter: setCollection, active: collection })),
  ], [category, collection, filters.categories, filters.collections, filters.rabbis, rabbi]);
  if (recordings === null) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}><ActivityIndicator color={design.colors.accent} /></View>;
  if (error) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 }}><Text style={{ color: '#b42318' }}>{error}</Text></View>;
  return <ScrollView style={{ backgroundColor: design.colors.canvas }} contentContainerStyle={{ paddingBottom: 210 }}>
    <View style={{ alignSelf: 'center', maxWidth: 1320, width: '100%', paddingHorizontal: 24, paddingTop: 24 }}>
      <Text style={{ color: design.colors.ink, fontSize: 14, fontWeight: '700', marginBottom: 8 }}>Filter results</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Pressable onPress={() => { setRabbi(''); setCategory(''); setCollection(''); }} style={{ backgroundColor: !rabbi && !category && !collection ? design.colors.accent : design.colors.subtle, borderRadius: 10, marginRight: 8, paddingHorizontal: 14, paddingVertical: 10 }}><Text style={{ color: !rabbi && !category && !collection ? design.colors.surface : design.colors.ink }}>All</Text></Pressable>
        {filterOptions.map((item) => <Pressable key={`${item.value}-${item.label}`} onPress={() => item.setter(item.active === item.value ? '' : item.value)} style={{ backgroundColor: item.active === item.value ? design.colors.accent : design.colors.subtle, borderRadius: 10, marginRight: 8, paddingHorizontal: 14, paddingVertical: 10 }}><Text style={{ color: item.active === item.value ? design.colors.surface : design.colors.ink }}>{item.label}</Text></Pressable>)}
        <Pressable onPress={() => setSort(sort === 'title' ? 'relevance' : 'title')} style={{ backgroundColor: design.colors.subtle, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 }}><Text style={{ color: design.colors.ink }}>{sort === 'title' ? 'A-Z' : 'Sort A-Z'}</Text></Pressable>
      </ScrollView>
    </View>
    {recordings.length ? <PublicRecordingList title={`Search results${q ? ` for “${q}”` : ''}`} recordings={recordings} /> : <View style={{ alignItems: 'center', padding: 32 }}><Text style={{ color: design.colors.ink, fontSize: 18, fontWeight: '700' }}>No recordings found</Text><Text style={{ color: design.colors.muted, marginTop: 8 }}>Try a different title, Rabbi, category, or topic.</Text></View>}
  </ScrollView>;
}
