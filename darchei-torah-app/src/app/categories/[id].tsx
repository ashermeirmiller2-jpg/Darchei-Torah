import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { PublicRecordingList } from '@/components/public-site';
import { apiUrl } from '@/lib/public-recordings';

type Recording = { id: string; name: string; title?: string; category?: string; categoryId?: string | null; streamUrl: string; coverUrl?: string | null; rabbiName?: string | null };
type Category = { id: string; name: string; description?: string; calendarDate?: string | null; calendarTime?: string | null; timeZone?: string };
export default function CategoryPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [category, setCategory] = useState<Category | null>(null);
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [subcategories, setSubcategories] = useState<Category[]>([]);
  useEffect(() => { setRecordings(null); fetch(apiUrl(`/api/categories/${encodeURIComponent(id || '')}`)).then(async (response) => { const payload = await response.json() as { category?: Category; subcategories?: Category[]; recordings?: Recording[]; error?: string }; if (!response.ok) throw new Error(payload.error || 'Unable to load category'); setCategory(payload.category || null); setSubcategories(payload.subcategories || []); setRecordings(payload.recordings || []); }).catch(() => { setCategory(null); setRecordings([]); setSubcategories([]); }); }, [id]);
  if (!recordings) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}><ActivityIndicator color="#2d6cdf" /></View>;
  return <PublicRecordingList title={category?.name || 'Category'} description={category?.description} recordings={recordings} subcategories={subcategories} calendarDate={category?.calendarDate} calendarTime={category?.calendarTime} timeZone={category?.timeZone} />;
}