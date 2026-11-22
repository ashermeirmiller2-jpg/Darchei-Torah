import { useEffect, useState } from 'react';
import { PublicDirectory } from '@/components/public-site';
import { fetchPublicJson, getCachedPublicJson } from '@/lib/public-api-cache';

type Rabbi = { id: string; name: string; description?: string };
type DirectoryPayload = { rabbis?: Rabbi[] };
export default function RabbisPage() {
  const [rabbis, setRabbis] = useState<Rabbi[]>(() => getCachedPublicJson<DirectoryPayload>('/api/rabbis', true)?.rabbis || []);
  const [loading, setLoading] = useState(() => !getCachedPublicJson('/api/rabbis', true));
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    setLoading(!getCachedPublicJson('/api/rabbis', true));
    fetchPublicJson<DirectoryPayload>('/api/rabbis')
      .then((payload) => { if (active) setRabbis(payload.rabbis || []); })
      .catch(() => { if (active) setError('The Rabbis directory could not be loaded. Please try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);
  return <PublicDirectory title="Rabbis" description="Listen by the voices and teachers behind Shivti." items={rabbis} kind="rabbi" loading={loading} status={error || (!loading && !rabbis.length ? 'No Rabbis are available yet.' : undefined)} onRetry={error ? () => setRetry((value) => value + 1) : undefined} />;
}
