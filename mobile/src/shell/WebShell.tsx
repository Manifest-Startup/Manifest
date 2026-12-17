import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation, type WebViewProps } from 'react-native-webview';
import type { ShouldStartLoadRequest, WebViewOpenWindowEvent, WebViewSource } from 'react-native-webview/lib/WebViewTypes';

import { config } from './config';
import { routeFor } from './routing';
import { signIn } from './signIn';

/**
 * react-native-webview 14 types its class as `Component<WebViewProps & P>` with `P = undefined`,
 * which TypeScript 6 reduces to `never`. Same component, honest props.
 */
const ShellWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

/** The web theme's page colours, so nothing flashes white or black while a page loads. */
const PAGE = { light: '#ffffff', dark: '#000000' } as const;

/**
 * The whole app: Manifest's web app in a native web view (ADR 0030). Every screen, feature
 * and fix is the web app's own; the shell adds what only native code can do: passkey sign-in
 * in the system sheet, links to other sites in the browser, the microphone for voice, the
 * Android back button, and a calm screen when the network is gone.
 */
export function WebShell() {
  const scheme = useColorScheme();
  const background = scheme === 'dark' ? PAGE.dark : PAGE.light;
  const web = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const signingIn = useRef(false);
  const [source, setSource] = useState<WebViewSource>({ uri: `${config.origin}${config.startPath}` });

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  const startSignIn = useCallback(async (next: string) => {
    if (signingIn.current) return;
    signingIn.current = true;
    try {
      const request = await signIn(next);
      if (request) setSource(request);
    } catch {
      setSource({ uri: `${config.origin}/login?error=failed` });
    } finally {
      signingIn.current = false;
    }
  }, []);

  const onShouldStartLoadWithRequest = useCallback(
    (request: ShouldStartLoadRequest) => {
      const route = routeFor(request.url, config.origin);
      if (route.kind === 'web') return true;
      if (route.kind === 'sign-in') void startSignIn(route.next);
      else if (route.kind === 'external' && request.isTopFrame !== false) void Linking.openURL(request.url);
      return false;
    },
    [startSignIn],
  );

  const onNavigationStateChange = useCallback((state: WebViewNavigation) => {
    canGoBack.current = state.canGoBack;
  }, []);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.fill, { backgroundColor: background }]}>
      <ShellWebView
        ref={web}
        source={source}
        style={[styles.fill, { backgroundColor: background }]}
        applicationNameForUserAgent={config.userAgentSuffix}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        onNavigationStateChange={onNavigationStateChange}
        onOpenWindow={(event: WebViewOpenWindowEvent) => {
          // window.open / target=_blank: Manifest's pages load here, websites open outside.
          const target = event.nativeEvent.targetUrl;
          const route = routeFor(target, config.origin);
          if (route.kind === 'external') void Linking.openURL(target);
          else if (route.kind === 'web' && target.startsWith(config.origin)) setSource({ uri: target });
        }}
        onLoadEnd={() => void SplashScreen.hideAsync()}
        // The shell keeps the page clear of the notch and home indicator.
        contentInsetAdjustmentBehavior="never"
        allowsBackForwardNavigationGestures
        pullToRefreshEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        // Voice and dictation: the microphone for Manifest's own pages only.
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        webviewDebuggingEnabled={__DEV__}
        renderError={() => <Offline background={background} onRetry={() => web.current?.reload()} />}
      />
    </SafeAreaView>
  );
}

function Offline({ background, onRetry }: { background: string; onRetry: () => void }) {
  const dark = background === PAGE.dark;
  return (
    <View style={[styles.offline, { backgroundColor: background }]}>
      <Text style={[styles.title, { color: dark ? '#f5f5f7' : '#1d1d1f' }]}>{"You're offline"}</Text>
      <Text style={[styles.body, { color: dark ? '#a1a1a6' : '#6e6e73' }]}>{"Manifest opens again when you're back online."}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  offline: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  title: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 15, textAlign: 'center' },
  retry: { marginTop: 16, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, backgroundColor: '#0071e3' },
  retryText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
});
