import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, StyleSheet } from 'react-native';
import { WebView as NativeWebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview';
import type { ComponentType, RefAttributes } from 'react';

import { APP_URL, APP_VERSION, BACKGROUND } from './src/config';
import { AppSafeArea } from './src/safeArea';
import { ErrorOverlay, LoadingOverlay } from './src/Overlay';
import { syncDevice } from './src/devices';
import { fetchPushConfig, registerPushSubscription } from './src/push';
import { syncNativePush } from './src/nativePush';
import { BRIDGE_SCRIPT, bridgeCall, parseBridgeMessage, tokenNeedsRefresh } from './src/bridge';
import type { BridgeMessage } from './src/bridge';
import { isHandledScheme, isInlineLoadableUrl, mapAppLink, resolveDeepLink } from './src/links';

// react-native-webview 14.0.1 types its class as WebView<P = undefined>, which
// collapses JSX props to never under TypeScript 6; restore the intended props.
const WebView = NativeWebView as unknown as ComponentType<
  WebViewProps & RefAttributes<NativeWebView>
>;

interface BridgeState {
  deviceId: string;
  rowId: string | null;
  userAgent: string;
}

const PLATFORM: 'android' | 'ios' = Platform.OS === 'ios' ? 'ios' : 'android';
const OS_NAME = Platform.OS === 'ios' ? 'iOS' : 'Android';
const OS_LABEL = `${OS_NAME} ${String(Platform.Version)}`;
const DEVICE_NAME = `Baanzon Chat on ${OS_NAME}`;
const PAGE_CRASH_MESSAGE = 'The page stopped responding. Tap Retry to reload.';

export default function App() {
  const webViewRef = useRef<NativeWebView>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);

  const [token, setToken] = useState<string | null>(null);
  const [bridgeState, setBridgeState] = useState<BridgeState | null>(null);
  const [pushSupported, setPushSupported] = useState<boolean | null>(null);

  const tokenRef = useRef<string | null>(null);
  const bridgeRef = useRef<BridgeState | null>(null);
  const pushSupportedRef = useRef<boolean | null>(null);
  const deviceBusyRef = useRef(false);
  const deviceSyncedKeyRef = useRef<string | null>(null);
  const authRetriedForTokenRef = useRef<string | null>(null);
  const pushSyncedTokenRef = useRef<string | null>(null);
  const nativePushSyncedKeyRef = useRef<string | null>(null);

  const inject = useCallback((script: string) => {
    webViewRef.current?.injectJavaScript(script);
  }, []);

  const applyToken = useCallback((next: string | null) => {
    if (tokenRef.current === next) {
      return;
    }
    tokenRef.current = next;
    setToken(next);
  }, []);

  const applyBridgeState = useCallback((next: BridgeState) => {
    const previous = bridgeRef.current;
    if (
      previous &&
      previous.deviceId === next.deviceId &&
      previous.rowId === next.rowId &&
      previous.userAgent === next.userAgent
    ) {
      return;
    }
    bridgeRef.current = next;
    setBridgeState(next);
  }, []);

  const runDeviceSync = useCallback(
    async (checkHeartbeat = false) => {
      const currentToken = tokenRef.current;
      const current = bridgeRef.current;
      if (!currentToken || !current || deviceBusyRef.current) {
        return;
      }
      const key = `${currentToken}:${current.deviceId}`;
      if (!checkHeartbeat && deviceSyncedKeyRef.current === key) {
        return;
      }
      deviceBusyRef.current = true;
      try {
        const result = await syncDevice({
          token: currentToken,
          deviceId: current.deviceId,
          rowId: current.rowId,
          platform: PLATFORM,
          os: OS_LABEL,
          deviceName: DEVICE_NAME,
          appVersion: APP_VERSION,
          userAgent: current.userAgent,
        });
        if (result.status === 'unauthorized') {
          if (authRetriedForTokenRef.current !== currentToken) {
            authRetriedForTokenRef.current = currentToken;
            inject(bridgeCall('refreshToken', ['devices']));
          }
          return;
        }
        if (result.status !== 'failed') {
          deviceSyncedKeyRef.current = key;
        }
        if (result.rowId && result.rowId !== bridgeRef.current?.rowId) {
          applyBridgeState({ ...current, rowId: result.rowId });
          inject(bridgeCall('setRowId', [result.rowId]));
        }
      } finally {
        deviceBusyRef.current = false;
      }
    },
    [applyBridgeState, inject],
  );

  const finishPushSubscription = useCallback(
    async (message: Extract<BridgeMessage, { type: 'push-subscription' }>) => {
      const currentToken = tokenRef.current;
      if (!message.ok || !message.subscription || !currentToken) {
        pushSyncedTokenRef.current = null;
        return;
      }
      const status = await registerPushSubscription(
        currentToken,
        message.subscription,
        bridgeRef.current?.userAgent ?? '',
      );
      if (status === 'ok') {
        return;
      }
      pushSyncedTokenRef.current = null;
      if (status === 'unauthorized' && authRetriedForTokenRef.current !== currentToken) {
        authRetriedForTokenRef.current = currentToken;
        inject(bridgeCall('refreshToken', ['push']));
      }
    },
    [inject],
  );

  const runPushSync = useCallback(
    async (currentToken: string) => {
      if (!currentToken || pushSupportedRef.current !== true) {
        return;
      }
      if (pushSyncedTokenRef.current === currentToken) {
        return;
      }
      pushSyncedTokenRef.current = currentToken;
      const config = await fetchPushConfig(currentToken);
      if (!config.enabled || !config.publicKey) {
        return;
      }
      inject(bridgeCall('subscribePush', [config.publicKey]));
    },
    [inject],
  );

  const handleBridgeMessage = useCallback(
    (raw: string) => {
      const message = parseBridgeMessage(raw);
      if (!message) {
        return;
      }
      if (message.type === 'ready') {
        applyBridgeState({
          deviceId: message.deviceId,
          rowId: message.rowId,
          userAgent: message.userAgent ?? '',
        });
        inject(bridgeCall('probePush'));
        return;
      }
      if (message.type === 'token') {
        // Only an explicit refresh reports null; header sniffing never does.
        applyToken(message.token);
        return;
      }
      if (message.type === 'push-support') {
        pushSupportedRef.current = message.supported;
        setPushSupported(message.supported);
        return;
      }
      void finishPushSubscription(message);
    },
    [applyBridgeState, applyToken, finishPushSubscription, inject],
  );

  useEffect(() => {
    if (!token || !bridgeState) {
      return;
    }
    void runDeviceSync();
  }, [token, bridgeState, runDeviceSync]);

  useEffect(() => {
    if (!token || !bridgeState || pushSupported !== true) {
      return;
    }
    void runPushSync(token);
  }, [token, bridgeState, pushSupported, runPushSync]);

  const runNativePushSync = useCallback(
    async (currentToken: string, state: BridgeState) => {
      if (!state.rowId) {
        return;
      }
      const key = `${currentToken}:${state.rowId}`;
      if (nativePushSyncedKeyRef.current === key) {
        return;
      }
      nativePushSyncedKeyRef.current = key;
      const result = await syncNativePush({
        token: currentToken,
        rowId: state.rowId,
        platform: PLATFORM,
        appVersion: APP_VERSION,
        userAgent: state.userAgent,
      });
      if (result.status === 'ok') {
        return;
      }
      nativePushSyncedKeyRef.current = null;
      if (result.status === 'unauthorized' && authRetriedForTokenRef.current !== currentToken) {
        authRetriedForTokenRef.current = currentToken;
        inject(bridgeCall('refreshToken', ['nativePush']));
      }
    },
    [inject],
  );

  useEffect(() => {
    if (!token || !bridgeState || !bridgeState.rowId) {
      return;
    }
    void runNativePushSync(token, bridgeState);
  }, [token, bridgeState, runNativePushSync]);

  const handleForeground = useCallback(() => {
    const currentToken = tokenRef.current;
    if (!currentToken || tokenNeedsRefresh(currentToken)) {
      inject(bridgeCall('refreshToken', ['foreground']));
    }
    if (currentToken && bridgeRef.current) {
      void runDeviceSync(true);
    }
    pushSyncedTokenRef.current = null;
    if (currentToken && pushSupportedRef.current === true) {
      void runPushSync(currentToken);
    }
    nativePushSyncedKeyRef.current = null;
    if (currentToken && bridgeRef.current?.rowId) {
      void runNativePushSync(currentToken, bridgeRef.current);
    }
  }, [inject, runDeviceSync, runPushSync, runNativePushSync]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        handleForeground();
      }
    });
    return () => subscription.remove();
  }, [handleForeground]);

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

  const openDeepLink = useCallback((raw: string | null | undefined) => {
    const mapped = resolveDeepLink(raw);
    if (!mapped) {
      return false;
    }
    setError(null);
    setSourceUrl(mapped);
    return true;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Linking.getInitialURL()
      .then((url) => {
        if (cancelled) {
          return;
        }
        setSourceUrl((previous) => previous ?? resolveDeepLink(url) ?? APP_URL);
      })
      .catch(() => {
        if (!cancelled) {
          setSourceUrl((previous) => previous ?? APP_URL);
        }
      });
    const subscription = Linking.addEventListener('url', (event) => {
      openDeepLink(event.url);
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [openDeepLink]);

  const retry = useCallback(() => {
    setError(null);
    setSourceUrl((previous) => previous ?? APP_URL);
    setReloadKey((key) => key + 1);
  }, []);

  const openInBrowser = useCallback(() => {
    void Linking.openURL(sourceUrl ?? APP_URL).catch(() => undefined);
  }, [sourceUrl]);

  const source = useMemo(() => (sourceUrl ? { uri: sourceUrl } : null), [sourceUrl]);

  return (
    <AppSafeArea>
      {source ? (
        <WebView
          key={reloadKey}
          ref={webViewRef}
          source={source}
          style={styles.webview}
          containerStyle={styles.webview}
          originWhitelist={['https://*', 'http://*']}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          allowsInlineMediaPlayback
          allowsFullscreenVideo
          mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
          allowFileAccess
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          injectedJavaScriptBeforeContentLoaded={BRIDGE_SCRIPT}
          injectedJavaScript={BRIDGE_SCRIPT}
          onMessage={(event) => handleBridgeMessage(event.nativeEvent.data)}
          onShouldStartLoadWithRequest={(request) => {
            const url = request.url;
            // Keep web navigations (including auth/checkout redirects) in the
            // WebView; hand only mailto: and tel: links to the OS.
            if (isInlineLoadableUrl(url)) {
              return true;
            }
            if (mapAppLink(url)) {
              openDeepLink(url);
              return false;
            }
            if (isHandledScheme(url)) {
              void Linking.openURL(url).catch(() => undefined);
            }
            return false;
          }}
          onNavigationStateChange={(state) => setCanGoBack(state.canGoBack)}
          onError={(event) =>
            setError(event.nativeEvent.description || 'Unable to load Baanzon Chat.')
          }
          onHttpError={(event) => {
            const { statusCode, description } = event.nativeEvent;
            setError(
              `The server responded with HTTP ${statusCode}${
                description ? ` (${description})` : ''
              }.`,
            );
          }}
          onRenderProcessGone={() => setError(PAGE_CRASH_MESSAGE)}
          onContentProcessDidTerminate={() => setError(PAGE_CRASH_MESSAGE)}
          startInLoadingState
          renderLoading={() => <LoadingOverlay />}
        />
      ) : (
        <LoadingOverlay />
      )}
      {error ? (
        <ErrorOverlay message={error} onRetry={retry} onOpenInBrowser={openInBrowser} />
      ) : null}
    </AppSafeArea>
  );
}

const styles = StyleSheet.create({
  webview: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
});
