import { Stack, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { apiUrl } from '@/lib/api';

export const adminApiUrl = apiUrl;
export type AdminHeaders = { Authorization: string };

const navigation = [
  ['Dashboard', '/admin'], ['Recordings', '/admin/recordings'], ['Rabbis', '/admin/rabbis'], ['Categories', '/admin/categories'],
  ['Featured Content', '/admin/featured'], ['Covers', '/admin/covers'], ['Playlists', null], ['Radio', null], ['Advertisements', null], ['Sponsored Content', null],
  ['Announcements', null], ['Seasonal Collections', null],
] as const;
let activeAdminToken: string | null = null;

export function AdminLogin({ onLogin }: { onLogin: (token: string) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const login = async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch(adminApiUrl('/api/admin/login'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
      const payload = await response.json() as { sessionToken?: string; error?: string };
      if (!response.ok || !payload.sessionToken) throw new Error(payload.error || 'Unable to sign in');
      onLogin(payload.sessionToken);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to sign in'); }
    finally { setLoading(false); }
  };
  return <View style={styles.login}><Text style={styles.eyebrow}>DARCHEI TORAH / ADMIN</Text><Text style={styles.title}>Admin sign in</Text><Text style={styles.muted}>Use the server-configured admin credentials.</Text><TextInput autoCapitalize="none" autoCorrect={false} onChangeText={setUsername} placeholder="Username" placeholderTextColor="#7F8992" style={styles.input} value={username} /><TextInput autoCapitalize="none" onChangeText={setPassword} placeholder="Password" placeholderTextColor="#7F8992" secureTextEntry style={styles.input} value={password} /><Pressable disabled={loading} onPress={login} style={[styles.primary, loading && styles.disabled]}><Text style={styles.primaryText}>{loading ? 'Signing in...' : 'Sign in'}</Text></Pressable>{error && <Text style={styles.error}>{error}</Text>}</View>;
}

export function AdminShell({ token, title, children }: { token: string; title: string; children: ReactNode }) {
  const router = useRouter();
  return <SafeAreaView style={styles.safe}><Stack.Screen options={{ title, headerShown: false }} /><ScrollView contentContainerStyle={styles.container}><View style={styles.header}><Pressable onPress={() => router.push('/')} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable><View><Text style={styles.eyebrow}>DARCHEI TORAH / ADMIN</Text><Text style={styles.title}>{title}</Text></View></View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.nav}>{navigation.map(([label, href]) => <Pressable key={label} disabled={!href} onPress={() => href && router.push(href as never)} style={[styles.navItem, href === `/admin/${title.toLowerCase()}` && styles.navActive, !href && styles.navDisabled]}><Text style={styles.navText}>{label}</Text></Pressable>)}</ScrollView>{children}</ScrollView></SafeAreaView>;
}

export function useAdminSession() {
  const [token, setTokenState] = useState<string | null>(activeAdminToken);
  const setToken = (nextToken: string) => {
    activeAdminToken = nextToken;
    setTokenState(nextToken);
  };
  return { token, setToken, headers: token ? { Authorization: `Bearer ${token}` } : undefined };
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#101317' }, container: { padding: 20, paddingBottom: 48 }, header: { alignItems: 'center', flexDirection: 'row', marginBottom: 20 }, back: { alignItems: 'center', height: 44, justifyContent: 'center', marginRight: 8, width: 36 }, backText: { color: '#F2EEE7', fontSize: 36 }, eyebrow: { color: '#D9A56B', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 }, title: { color: '#F2EEE7', fontSize: 27, fontWeight: '700', marginTop: 5 }, muted: { color: '#89909A', fontSize: 13, lineHeight: 19, marginTop: 8 }, nav: { gap: 8, paddingBottom: 8 }, navItem: { borderColor: '#303740', borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 }, navActive: { backgroundColor: '#D9A56B', borderColor: '#D9A56B' }, navDisabled: { opacity: 0.45 }, navText: { color: '#F2EEE7', fontSize: 12, fontWeight: '700' }, login: { backgroundColor: '#1B2026', borderColor: '#2A3139', borderRadius: 14, borderWidth: 1, marginTop: 24, padding: 20 }, input: { backgroundColor: '#101317', borderColor: '#303740', borderRadius: 9, borderWidth: 1, color: '#F2EEE7', height: 50, marginTop: 12, paddingHorizontal: 14 }, primary: { alignItems: 'center', backgroundColor: '#D9A56B', borderRadius: 9, justifyContent: 'center', minHeight: 48, marginTop: 14 }, primaryText: { color: '#101317', fontWeight: '800' }, error: { color: '#E69586', fontSize: 13, marginTop: 14, textAlign: 'center' }, disabled: { opacity: 0.5 }, panel: { backgroundColor: '#1B2026', borderColor: '#2A3139', borderRadius: 12, borderWidth: 1, marginTop: 18, padding: 16 }, panelTitle: { color: '#F2EEE7', fontSize: 17, fontWeight: '700' }, action: { borderColor: '#4A535C', borderRadius: 8, borderWidth: 1, marginTop: 10, padding: 12 }, actionText: { color: '#D9A56B', fontWeight: '700' }, state: { alignItems: 'center', padding: 32 }, stateText: { color: '#89909A', marginTop: 10 }, loading: { marginTop: 28 }, row: { alignItems: 'center', borderBottomColor: '#303740', borderBottomWidth: 1, flexDirection: 'row', gap: 10, paddingVertical: 14 }, rowCopy: { flex: 1 }, rowTitle: { color: '#F2EEE7', fontSize: 15, fontWeight: '700' }, rowMeta: { color: '#89909A', fontSize: 12, marginTop: 4 }, danger: { color: '#E69586', fontSize: 12, fontWeight: '700' }, formLabel: { color: '#A7ADB5', fontSize: 12, fontWeight: '700', marginTop: 14 }, formInput: { backgroundColor: '#101317', borderColor: '#303740', borderRadius: 8, borderWidth: 1, color: '#F2EEE7', minHeight: 46, marginTop: 6, paddingHorizontal: 12 }, textarea: { minHeight: 90, paddingTop: 12 }, switch: { color: '#D9A56B', fontWeight: '800' } });
