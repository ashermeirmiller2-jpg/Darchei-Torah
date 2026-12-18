import { Platform, View, Text, StyleSheet } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { CategoryBrowser } from '@/components/category-browser';

export default function PrintableCategoryPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (Platform.OS !== 'web') {
    return (
      <View style={styles.nativeFallback}>
        <Text style={styles.text}>Printable Shiurim with full transcripts are available on the web app.</Text>
      </View>
    );
  }
  return (
    <CategoryBrowser
      id={id}
      onlyTranscripts
      basePath="/printable"
      rootTitle="Printable Shiurim"
      rootDescription=" · Shiurim with full transcripts & printable editions, organized by category."
    />
  );
}

const styles = StyleSheet.create({
  nativeFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  text: { fontSize: 15, textAlign: 'center' },
});
