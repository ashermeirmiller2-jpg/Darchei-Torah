import { Link } from 'expo-router';
import { Platform, Text, type StyleProp, type TextStyle } from 'react-native';
import { recordingFolderLabel, type RecordingFolderMetadata } from '@/lib/public-recordings';

export type RecordingBrowseMetadata = RecordingFolderMetadata & {
  rabbiId?: string | null;
  rabbiName?: string | null;
  categoryId?: string | null;
  categoryPath?: readonly { id: string; name: string }[];
  folderPath?: readonly { id?: string; name: string }[];
};

type PublicBrowseKind = 'rabbis' | 'categories';
type LabelProps = { recording: RecordingBrowseMetadata; style?: StyleProp<TextStyle>; onNavigate?: () => void };

export function recordingBrowseHref(kind: PublicBrowseKind, id?: string | null) {
  const target = id?.trim();
  return target && target !== '.' && target !== '..' ? `/${kind}/${encodeURIComponent(target)}` as const : undefined;
}

export function RecordingRabbiLabel({ recording, style, onNavigate, fallback = 'Shivti', suffix = '' }: LabelProps & { fallback?: string; suffix?: string }) {
  const name = recording.rabbiName?.trim();
  const href = name && Platform.OS === 'web' ? recordingBrowseHref('rabbis', recording.rabbiId) : undefined;
  return <Text style={style}>{href ? <Link href={href as never} onPress={onNavigate} style={{ textDecorationLine: 'underline' }}>{name}</Link> : (name || fallback)}{suffix}</Text>;
}

export function RecordingTopicLabel({ recording, style, onNavigate }: LabelProps) {
  const folder = recordingFolderLabel(recording);
  const leaf = recording.categoryPath?.[recording.categoryPath.length - 1];
  const name = recording.category?.trim() || leaf?.name?.trim();
  const href = name && Platform.OS === 'web' ? recordingBrowseHref('categories', recording.categoryId || leaf?.id) : undefined;
  if (!href) {
    // Only link a known child recording folder; the first entry is the rabbi’s library.
    const tree = recording.folderPath;
    const folderId = tree && tree.length > 1 ? tree[tree.length - 1].id : undefined;
    const folderHref = Platform.OS === 'web' && folderId && /^[a-zA-Z0-9_-]+$/.test(folderId) ? `/?folder=${encodeURIComponent(folderId)}` : undefined;
    return folderHref ? <Text style={style}><Link href={folderHref as never} onPress={onNavigate} style={{ textDecorationLine: 'underline' }}>{folder}</Link></Text> : <Text style={style}>{folder}</Text>;
  }
  return <Text style={style}><Link href={href as never} onPress={onNavigate} style={{ textDecorationLine: 'underline' }}>{name}</Link>{folder === name ? '' : ` · ${folder}`}</Text>;
}
