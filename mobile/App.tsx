import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView as NativeWebView, type WebViewProps } from 'react-native-webview';

const APP_URL = 'https://baanzonchat.opraiz.com';
const BACKGROUND = '#303438';

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);
const isHandledScheme = (url: string) => /^(mailto|tel):/i.test(url);

// react-native-webview 14.0.1 types its class as WebView<P = undefined>, which
// collapses JSX props to never under TypeScript 6; restore the intended props.
const WebView = NativeWebView as unknown as ComponentType<
  WebViewProps & RefAttributes<NativeWebView>
>;

export default function App() {
  const webViewRef = useRef<NativeWebView>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) {
        webViewRef.current?.goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [canGoBack]);

  const retry = () => {
    setError(null);
    setReloadKey((key) => key + 1);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar style="light" />
        <WebView
          key={reloadKey}
          ref={webViewRef}
          source={{ uri: APP_URL }}
          style={styles.webview}
          containerStyle={styles.webview}
          originWhitelist={['https://*', 'http://*']}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          onShouldStartLoadWithRequest={(request) => {
            // Keep web navigations (including auth/checkout redirects) in the
            // WebView; hand only mailto: and tel: links to the OS.
            if (
              isWebUrl(request.url) ||
              request.url.startsWith('about:') ||
              request.url.startsWith('blob:') ||
              request.url.startsWith('data:')
            ) {
              return true;
            }
            if (isHandledScheme(request.url)) {
              void Linking.openURL(request.url).catch(() => undefined);
            }
            return false;
          }}
          onNavigationStateChange={(state) => setCanGoBack(state.canGoBack)}
          onError={(event) =>
            setError(event.nativeEvent.description || 'Unable to load Baanzon Chat.')
          }
          startInLoadingState
          renderLoading={() => (
            <View style={styles.overlay}>
              <ActivityIndicator size="large" color="#ffffff" />
            </View>
          )}
        />
        {error ? (
          <View style={styles.overlay}>
            <Text style={styles.errorTitle}>Could not reach Baanzon Chat</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={retry} style={styles.button} accessibilityRole="button">
              <Text style={styles.buttonText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
  webview: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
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
  errorTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorText: {
    color: '#d1d5db',
    fontSize: 14,
    marginBottom: 20,
    textAlign: 'center',
  },
  button: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  buttonText: {
    color: BACKGROUND,
    fontSize: 16,
    fontWeight: '600',
  },
});
