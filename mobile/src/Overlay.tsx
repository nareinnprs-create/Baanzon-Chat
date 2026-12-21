import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { BACKGROUND } from './config';

export function LoadingOverlay() {
  return (
    <View style={styles.overlay}>
      <ActivityIndicator size="large" color="#ffffff" />
    </View>
  );
}

interface ErrorOverlayProps {
  message: string;
  onRetry: () => void;
  onOpenInBrowser: () => void;
}

export function ErrorOverlay({ message, onRetry, onOpenInBrowser }: ErrorOverlayProps) {
  return (
    <View style={styles.overlay} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={styles.title}>Could not reach Baanzon Chat</Text>
      <Text style={styles.message}>{message}</Text>
      <Text style={styles.hint}>Check your internet connection, then try again.</Text>
      <Pressable
        onPress={onRetry}
        style={[styles.button, styles.primaryButton]}
        accessibilityRole="button"
        accessibilityLabel="Retry loading Baanzon Chat"
      >
        <Text style={styles.primaryText}>Retry</Text>
      </Pressable>
      <Pressable
        onPress={onOpenInBrowser}
        style={[styles.button, styles.secondaryButton]}
        accessibilityRole="button"
        accessibilityLabel="Open Baanzon Chat in browser"
      >
        <Text style={styles.secondaryText}>Open in browser</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: BACKGROUND,
  },
  title: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  message: {
    color: '#d1d5db',
    fontSize: 14,
    marginBottom: 8,
    textAlign: 'center',
  },
  hint: {
    color: '#9ca3af',
    fontSize: 13,
    marginBottom: 20,
    textAlign: 'center',
  },
  button: {
    borderRadius: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
    marginTop: 10,
    minWidth: 200,
    alignItems: 'center',
  },
  primaryButton: {
    backgroundColor: '#ffffff',
  },
  primaryText: {
    color: BACKGROUND,
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  secondaryText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '500',
  },
});
