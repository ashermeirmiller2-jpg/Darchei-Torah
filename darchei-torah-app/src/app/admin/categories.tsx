import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { AdminLogin, AdminShell, adminApiUrl, adminFetch, useAdminSession } from '@/components/admin-shell';

type Category = { id: string; name: string; description: string; enabled: boolean; sortOrder: number; imageUrl?: string | null; parentId?: string | null; folderIds?: string[]; calendarDate?: string | null; calendarTime?: string | null; timeZone?: string };
type Recording = { id: string; title: string; categoryId: string | null };
type Rabbi = { id: string; name: string };
type DriveFolder = { id: string; name: string; parentId: string | null };
const empty = { name: '', description: '', enabled: true, sortOrder: '0', parentId: '', calendarDate: '', calendarTime: '', timeZone: '' };

export default function CategoriesAdmin() {
  const session = useAdminSession();
  const [categories, setCategories] = useState<Category[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [rabbis, setRabbis] = useState<Rabbi[]>([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const editingCategory = categories.find((category) => category.id === editing);
  const [defaultTimeZone, setDefaultTimeZone] = useState('America/New_York');
  const [driveFolders, setDriveFolders] = useState<DriveFolder[]>([]);
  const [driveFolder, setDriveFolder] = useState<DriveFolder | null>(null);
  const [drivePath, setDrivePath] = useState<DriveFolder[]>([]);
  const [selectedFolderCategory, setSelectedFolderCategory] = useState<string | null>(null);
  const [weeklyParshaCategoryId, setWeeklyParshaCategoryId] = useState<string | null>(null);

  const auth = { Authorization: `Bearer ${session.token}` };
  const headers = { ...auth, 'Content-Type': 'application/json' };
  const load = async () => {
    const [categoryResponse, recordingResponse, rabbisResponse, driveResponse, contentResponse] = await Promise.all([
      fetch(adminApiUrl('/api/admin/categories'), { headers: auth }),
      fetch(adminApiUrl('/api/admin/recordings'), { headers: auth }),
      fetch(adminApiUrl('/api/admin/rabbis'), { headers: auth }),
      fetch(adminApiUrl('/api/admin/drive/folders'), { headers: auth }),
      fetch(adminApiUrl('/api/admin/content'), { headers: auth }),
    ]);
    const categoryPayload = await categoryResponse.json() as { categories?: Category[]; defaultTimeZone?: string };
    const recordingPayload = await recordingResponse.json() as { recordings?: Recording[] };
    const rabbisPayload = await rabbisResponse.json() as { rabbis?: Rabbi[] };
    setCategories(categoryPayload.categories || []);
    setDefaultTimeZone(categoryPayload.defaultTimeZone || 'America/New_York');
    setRecordings(recordingPayload.recordings || []);
    setRabbis(rabbisPayload.rabbis || []);
    const drivePayload = await driveResponse.json() as { folder?: DriveFolder; folders?: DriveFolder[] };
    setDriveFolder(drivePayload.folder || null);
    setDriveFolders(drivePayload.folders || []);
    setDrivePath(drivePayload.folder ? [drivePayload.folder] : []);
    setSelectedFolderCategory((current) => current || categoryPayload.categories?.[0]?.id || null);
    const contentPayload = await contentResponse.json() as { content?: { settings?: { weeklyParshaCategoryId?: string | null } } };
    setWeeklyParshaCategoryId(contentPayload.content?.settings?.weeklyParshaCategoryId || categoryPayload.categories?.find((category) => category.name.toLowerCase() === 'shmuzin')?.id || null);
  };
  useEffect(() => { if (session.token) void load(); }, [session.token]);
  if (!session.token) return <AdminLogin onLogin={session.setToken} />;

  const save = async () => {
    if (saving || !session.token) return;
    setSaving(true);
    try {
      const response = await adminFetch(session.token, editing ? `/api/admin/categories/${editing}` : '/api/admin/categories', {
        method: editing ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify({ ...form, parentId: form.parentId || null, calendarDate: form.calendarDate || null, calendarTime: form.calendarTime || null, timeZone: form.timeZone || defaultTimeZone, sortOrder: Number(form.sortOrder) }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || 'Unable to save category');
      setMessage('Category saved');
      setForm(empty); setEditing(null); void load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to save category');
    } finally {
      setSaving(false);
    }
  };
  const uploadCover = async () => {
    if (!editing || !session.token || uploading) return;
    setUploading(true);
    setMessage(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (result.canceled) return;
      const asset = result.assets[0];
      const data = new FormData();
      data.append('image', asset.file || {
        uri: asset.uri,
        name: asset.fileName || 'category-cover.jpg',
        type: asset.mimeType || 'image/jpeg',
      } as unknown as Blob);
      const response = await adminFetch(session.token, `/api/admin/categories/${encodeURIComponent(editing)}/image`, {
        method: 'POST',
        body: data,
      });
      const payload = await response.json() as { category?: Category; error?: string };
      if (!response.ok || !payload.category) throw new Error(payload.error || 'Unable to upload category cover');
      const category = payload.category;
      setCategories((current) => current.map((item) => item.id === category.id ? category : item));
      setMessage('Category cover saved');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to upload category cover');
    } finally {
      setUploading(false);
    }
  };
  const edit = (category: Category) => {
    setEditing(category.id);
    setForm({ name: category.name, description: category.description, enabled: category.enabled, sortOrder: String(category.sortOrder), parentId: category.parentId || '', calendarDate: category.calendarDate || '', calendarTime: category.calendarTime || '', timeZone: category.timeZone || defaultTimeZone });
  };
  const remove = async (id: string) => {
    const response = await fetch(adminApiUrl(`/api/admin/categories/${id}`), { method: 'DELETE', headers });
    setMessage(response.ok ? 'Category deleted' : 'Unable to delete category');
    if (response.ok) void load();
  };
  const assignRecording = async (recordingId: string, categoryId: string | null) => {
    const category = categories.find((item) => item.id === categoryId);
    const response = await fetch(adminApiUrl(`/api/admin/recordings/${recordingId}`), {
      method: 'PATCH', headers, body: JSON.stringify({ categoryId, category: category?.name || null }),
    });
    setMessage(response.ok ? 'Recording category saved' : 'Unable to assign recording');
    if (response.ok) void load();
  };
  const toggleFolder = async (category: Category, folderId: string) => {
    const current = new Set(category.folderIds || []);
    if (current.has(folderId)) current.delete(folderId); else current.add(folderId);
    const response = await fetch(adminApiUrl(`/api/admin/categories/${category.id}`), {
      method: 'PATCH', headers, body: JSON.stringify({ folderIds: [...current] }),
    });
    setMessage(response.ok ? 'Rabbi folder assignment saved' : 'Unable to assign Rabbi folder');
    if (response.ok) void load();
  };
  const openDriveFolder = async (folder: DriveFolder) => {
    try {
      const response = await fetch(adminApiUrl(`/api/admin/drive/folders?parentId=${encodeURIComponent(folder.id)}`), { headers: auth });
      const payload = await response.json() as { folder?: DriveFolder; folders?: DriveFolder[]; error?: string };
      if (!response.ok) throw new Error(payload.error || 'Unable to browse Drive folder');
      setDriveFolder(payload.folder || folder);
      setDriveFolders(payload.folders || []);
      setDrivePath((current) => [...current, payload.folder || folder]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to browse Drive folder');
    }
  };
  const openDrivePath = async (index: number) => {
    const target = drivePath[index];
    if (!target) return;
    try {
      const response = await fetch(adminApiUrl(`/api/admin/drive/folders?parentId=${encodeURIComponent(target.id)}`), { headers: auth });
      const payload = await response.json() as { folder?: DriveFolder; folders?: DriveFolder[]; error?: string };
      if (!response.ok) throw new Error(payload.error || 'Unable to browse Drive folder');
      setDriveFolder(payload.folder || target);
      setDriveFolders(payload.folders || []);
      setDrivePath(drivePath.slice(0, index + 1));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to browse Drive folder');
    }
  };
  const saveWeeklyParshaSource = async (categoryId: string | null) => {
    if (!session.token) return;
    const response = await adminFetch(session.token, '/api/admin/content', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ settings: { weeklyParshaCategoryId: categoryId } }),
    });
    setMessage(response.ok ? 'Weekly Parsha source saved' : 'Unable to save Weekly Parsha source');
    if (response.ok) setWeeklyParshaCategoryId(categoryId);
  };
  const categoryPath = (category: Category) => {
    const names = [category.name];
    const visited = new Set([category.id]);
    let parentId = category.parentId;
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = categories.find((item) => item.id === parentId);
      if (!parent) break;
      names.unshift(parent.name);
      parentId = parent.parentId || null;
    }
    return names.join(' / ');
  };
  const categoryDepth = (category: Category) => categoryPath(category).split(' / ').length - 1;
  const isDescendantOf = (candidateId: string, ancestorId: string) => {
    let candidate = categories.find((item) => item.id === candidateId);
    const visited = new Set<string>();
    while (candidate?.parentId && !visited.has(candidate.parentId)) {
      if (candidate.parentId === ancestorId) return true;
      visited.add(candidate.parentId);
      candidate = categories.find((item) => item.id === candidate?.parentId);
    }
    return false;
  };

  return <AdminShell token={session.token} title="Category Management">
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Weekly Parsha source</Text>
      <Text style={styles.muted}>Only recordings assigned to this category and its nested descendants are eligible for Explore This Week’s Parsha.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.buttons}>
        <Pressable onPress={() => void saveWeeklyParshaSource(null)} style={[styles.button, !weeklyParshaCategoryId && styles.selected]}><Text style={styles.buttonText}>No source</Text></Pressable>
        {categories.map((category) => <Pressable key={category.id} onPress={() => void saveWeeklyParshaSource(category.id)} style={[styles.button, weeklyParshaCategoryId === category.id && styles.selected]}><Text style={styles.buttonText}>{categoryPath(category)}</Text></Pressable>)}
      </ScrollView>
    </View>
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Assign nested Google Drive folders</Text>
      <Text style={styles.muted}>Browse the real Recordings hierarchy lazily, select any category, and assign folders without moving Drive files.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.buttons}>
        {categories.map((category) => <Pressable key={category.id} onPress={() => setSelectedFolderCategory(category.id)} style={[styles.button, selectedFolderCategory === category.id && styles.selected]}><Text style={styles.buttonText}>{categoryPath(category)}</Text></Pressable>)}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.buttons}>
        {drivePath.map((folder, index) => <Pressable key={folder.id} onPress={() => void openDrivePath(index)}><Text style={styles.action}>{folder.name}{index < drivePath.length - 1 ? ' /' : ''}</Text></Pressable>)}
      </ScrollView>
      {driveFolder && <Text style={styles.label}>Inside {driveFolder.name}</Text>}
      {!driveFolders.length && <Text style={styles.muted}>No child folders found here.</Text>}
      {driveFolders.map((folder) => {
        const category = categories.find((item) => item.id === selectedFolderCategory);
        const assigned = Boolean(category?.folderIds?.includes(folder.id));
        return <View key={folder.id} style={styles.row}>
          <View style={styles.copy}><Text style={styles.rowTitle}>{folder.name}</Text><Text style={styles.rowMeta}>{assigned ? 'Assigned to selected category' : 'Not assigned'}</Text></View>
          <Pressable disabled={!category} onPress={() => category && void toggleFolder(category, folder.id)}><Text style={assigned ? styles.clear : styles.action}>{assigned ? 'Remove' : 'Assign'}</Text></Pressable>
          <Pressable onPress={() => void openDriveFolder(folder)}><Text style={styles.action}>Open</Text></Pressable>
        </View>;
      })}
      {message && <Text style={styles.message}>{message}</Text>}
    </View>
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>{editing ? 'Edit category' : 'Add category'}</Text>
      {editingCategory && <View style={styles.coverControls}>
        {editingCategory.imageUrl && <Image source={{ uri: adminApiUrl(editingCategory.imageUrl) }} style={styles.coverPreview} contentFit="cover" />}
        <Pressable accessibilityRole="button" disabled={uploading || saving} onPress={() => void uploadCover()} style={styles.button}>
          <Text style={styles.buttonText}>{uploading ? 'Uploading cover…' : editingCategory.imageUrl ? 'Replace category cover' : 'Upload category cover'}</Text>
        </Pressable>
        <Text style={styles.rowMeta}>JPEG, PNG, or WebP up to 5 MB</Text>
      </View>}
      <TextInput onChangeText={(name) => setForm((current) => ({ ...current, name }))} placeholder="Category name" placeholderTextColor="#69717B" style={styles.input} value={form.name} />
      <TextInput multiline onChangeText={(description) => setForm((current) => ({ ...current, description }))} placeholder="Description" placeholderTextColor="#69717B" style={[styles.input, styles.textarea]} value={form.description} />
      <TextInput keyboardType="numeric" onChangeText={(sortOrder) => setForm((current) => ({ ...current, sortOrder }))} placeholder="Sort order" placeholderTextColor="#69717B" style={styles.input} value={form.sortOrder} />
      <Text style={styles.label}>Parent category</Text>
      <View style={styles.parentChoices}>
        <Pressable onPress={() => setForm((current) => ({ ...current, parentId: '' }))} style={[styles.button, !form.parentId && styles.selected]}><Text style={styles.buttonText}>Top level</Text></Pressable>
        {categories.filter((category) => category.id !== editing && !(editing && isDescendantOf(category.id, editing))).map((category) => <Pressable key={category.id} onPress={() => setForm((current) => ({ ...current, parentId: category.id }))} style={[styles.button, form.parentId === category.id && styles.selected]}><Text style={styles.buttonText}>{categoryPath(category)}</Text></Pressable>)}
      </View>
      <Text style={styles.label}>Category date and time</Text>
      <TextInput onChangeText={(calendarDate) => setForm((current) => ({ ...current, calendarDate }))} placeholder="YYYY-MM-DD (optional)" placeholderTextColor="#69717B" style={styles.input} value={form.calendarDate} />
      <TextInput onChangeText={(calendarTime) => setForm((current) => ({ ...current, calendarTime }))} placeholder="HH:MM, 24-hour time (optional)" placeholderTextColor="#69717B" style={styles.input} value={form.calendarTime} />
      <TextInput autoCapitalize="none" onChangeText={(timeZone) => setForm((current) => ({ ...current, timeZone }))} placeholder={`IANA time zone (default: ${defaultTimeZone})`} placeholderTextColor="#69717B" style={styles.input} value={form.timeZone} />
      <View style={styles.toggle}><Text style={styles.label}>Active</Text><Switch onValueChange={(enabled) => setForm((current) => ({ ...current, enabled }))} value={form.enabled} trackColor={{ false: '#30486b', true: '#2d6cdf' }} /></View>
      <Pressable disabled={saving || uploading} onPress={() => void save()} style={[styles.primary, saving && styles.disabled]}><Text style={styles.primaryText}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add category'}</Text></Pressable>
      {editing && <Pressable onPress={() => { setEditing(null); setForm(empty); }}><Text style={styles.cancel}>Cancel edit</Text></Pressable>}
      {message && <Text style={styles.message}>{message}</Text>}
    </View>
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Categories ({categories.length})</Text>
      <Text style={styles.muted}>Assign individual shiurim below, or assign a Rabbi folder to apply the category to every recording in that Drive tree unless a recording has its own category override.</Text>
      {categories.map((category) => <View key={category.id} style={[styles.row, { marginLeft: categoryDepth(category) * 12 }]}>
        <View style={styles.copy}><Text style={styles.rowTitle}>{category.name}</Text><Text style={styles.rowMeta}>{category.enabled ? 'Active' : 'Inactive'} · order {category.sortOrder} · {(category.folderIds || []).length} Rabbi folders · {category.timeZone || defaultTimeZone}{category.calendarDate ? ` · ${category.calendarDate}${category.calendarTime ? ` ${category.calendarTime}` : ''}` : ''}</Text></View>
        <Pressable onPress={() => edit(category)}><Text style={styles.action}>Edit</Text></Pressable><Pressable onPress={() => void remove(category.id)}><Text style={styles.delete}>Delete</Text></Pressable>
      </View>)}
    </View>
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Assign Rabbi folders</Text>
      {categories.map((category) => <View key={category.id} style={styles.assignment}>
        <Text style={styles.rowTitle}>{categoryPath(category)}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.buttons}>
          {rabbis.map((rabbi) => <Pressable key={rabbi.id} onPress={() => void toggleFolder(category, rabbi.id)} style={[styles.button, (category.folderIds || []).includes(rabbi.id) && styles.selected]}><Text style={styles.buttonText}>{rabbi.name}</Text></Pressable>)}
        </ScrollView>
      </View>)}
    </View>
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Assign individual shiurim</Text>
      {recordings.map((recording) => <View key={recording.id} style={styles.assignment}>
        <Text style={styles.rowTitle}>{recording.title}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.buttons}>
          {categories.map((category) => <Pressable key={category.id} onPress={() => void assignRecording(recording.id, category.id)} style={[styles.button, recording.categoryId === category.id && styles.selected]}><Text style={styles.buttonText}>{categoryPath(category)}</Text></Pressable>)}
          {recording.categoryId && <Pressable onPress={() => void assignRecording(recording.id, null)}><Text style={styles.clear}>Clear</Text></Pressable>}
        </ScrollView>
      </View>)}
    </View>
  </AdminShell>;
}

const styles = StyleSheet.create({
  coverControls: { alignItems: 'flex-start', gap: 8, marginBottom: 12 },
  coverPreview: { width: 112, height: 112, borderRadius: 12, backgroundColor: '#30486b' },
  disabled: { opacity: 0.5 },
  panel: { backgroundColor: '#162544', borderColor: '#30486b', borderRadius: 12, borderWidth: 1, marginTop: 18, padding: 16 }, panelTitle: { color: '#F2F7FF', fontSize: 17, fontWeight: '700' }, muted: { color: '#a9bad2', fontSize: 12, lineHeight: 18, marginTop: 7 },
  input: { backgroundColor: '#101a2e', borderColor: '#30486b', borderRadius: 8, borderWidth: 1, color: '#F2F7FF', marginTop: 10, minHeight: 46, paddingHorizontal: 12 }, textarea: { minHeight: 78, paddingTop: 12 },
  toggle: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 }, label: { color: '#c5d6ee', fontSize: 12, fontWeight: '700' }, primary: { alignItems: 'center', backgroundColor: '#2d6cdf', borderRadius: 8, marginTop: 14, padding: 12 }, primaryText: { color: '#ffffff', fontWeight: '800' }, cancel: { color: '#8bbcff', marginTop: 12, textAlign: 'center' }, message: { color: '#92C9A5', marginTop: 12, textAlign: 'center' },
  row: { alignItems: 'center', borderBottomColor: '#30486b', borderBottomWidth: 1, flexDirection: 'row', gap: 12, paddingVertical: 14 }, copy: { flex: 1 }, rowTitle: { color: '#F2F7FF', fontSize: 14, fontWeight: '700' }, rowMeta: { color: '#a9bad2', fontSize: 11, marginTop: 5 }, action: { color: '#8bbcff', fontSize: 12, fontWeight: '700' }, delete: { color: '#ff9f9f', fontSize: 12, fontWeight: '700' },
  assignment: { borderBottomColor: '#30486b', borderBottomWidth: 1, paddingVertical: 14 }, buttons: { gap: 8, marginTop: 10 }, parentChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }, button: { borderColor: '#49678f', borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 7 }, selected: { backgroundColor: '#2d6cdf', borderColor: '#2d6cdf' }, buttonText: { color: '#F2F7FF', fontSize: 11, fontWeight: '700' }, clear: { color: '#ff9f9f', fontSize: 11, fontWeight: '700', padding: 8 },
});
