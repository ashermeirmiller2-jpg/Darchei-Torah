import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { PublicDirectory } from '@/components/public-site';
import { apiUrl } from '@/lib/public-recordings';

type Rabbi = { id: string; name: string; description?: string };
export default function RabbisPage() {
  const [rabbis, setRabbis] = useState<Rabbi[]>([]);
  useEffect(() => { fetch(apiUrl('/api/rabbis')).then((response) => response.json()).then((payload: { rabbis?: Rabbi[] }) => setRabbis(payload.rabbis || [])); }, []);
  return rabbis.length ? <PublicDirectory title="Rabbis" description="Listen by the voices and teachers behind Darchei Torah." items={rabbis} kind="rabbi" /> : <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}><ActivityIndicator color="#b56a3b" /></View>;
}