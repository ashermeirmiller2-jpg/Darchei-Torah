import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { PublicDirectory } from '@/components/public-site';
import { apiUrl } from '@/lib/public-recordings';

type Category = { id: string; name: string; description?: string };
export default function CategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => { fetch(apiUrl('/api/categories')).then((response) => response.json()).then((payload: { categories?: Category[] }) => setCategories(payload.categories || [])); }, []);
  if (!categories.length) return <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}><ActivityIndicator color="#b56a3b" /></View>;
  return <PublicDirectory title="Categories" description="Find the right subject for your next listening session." items={categories} kind="category" />;
}