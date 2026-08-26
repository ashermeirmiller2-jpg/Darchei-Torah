import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAudioPlayer } from 'expo-audio';

const testAudio = require('../../assets/audio/test.mp3');

export default function HomeScreen() {
  const player = useAudioPlayer(testAudio);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Darchei Torah</Text>
      <Text style={styles.subtitle}>Recordings</Text>

      <TouchableOpacity
        style={styles.recording}
        onPress={() => {
          if (player.playing) {
            player.pause();
          } else {
            player.play();
          }
        }}
      >
        <View>
          <Text style={styles.recordingTitle}>Test Recording</Text>
          <Text style={styles.speaker}>Darchei Torah</Text>
        </View>

        <Text style={styles.play}>
          {player.playing ? '⏸' : '▶'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    backgroundColor: '#ffffff',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    marginTop: 40,
  },
  subtitle: {
    fontSize: 20,
    marginTop: 4,
    marginBottom: 30,
  },
  recording: {
    padding: 18,
    borderRadius: 12,
    backgroundColor: '#f1f1f1',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recordingTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  speaker: {
    fontSize: 14,
    marginTop: 5,
    color: '#666666',
  },
  play: {
    fontSize: 22,
  },
});
