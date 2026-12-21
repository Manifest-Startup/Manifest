import '@/core/auth/oauth';

import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { SessionProvider, useSession } from '@/core/auth/session';
import { persistOptions, queryClient } from '@/core/query/client';
import { EmptyState } from '@/design/components';
import { palettes } from '@/design/tokens';

/** A render error shows a way back instead of a blank screen. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const scheme = useColorScheme();
  const colors = scheme === 'dark' ? palettes.dark : palettes.light;
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
      <EmptyState symbol="exclamationmark.triangle" title="Something went wrong" message="Manifest hit a problem showing this screen." action="Try again" onAction={() => void retry()} />
    </View>
  );
}

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 250, fade: true });

function RootNavigator() {
  const { phase } = useSession();
  const scheme = useColorScheme();
  const colors = scheme === 'dark' ? palettes.dark : palettes.light;

  useEffect(() => {
    if (phase !== 'launching') void SplashScreen.hideAsync();
  }, [phase]);

  if (phase === 'launching') return null;

  const signedIn = phase === 'signedIn';
  const sheet = {
    presentation: 'formSheet',
    sheetGrabberVisible: true,
    headerShown: false,
    contentStyle: { backgroundColor: colors.background },
  } as const;

  return (
    <Stack
      screenOptions={{
        headerBackButtonDisplayMode: 'minimal',
        headerTransparent: true,
        headerTintColor: colors.accent,
        headerTitleStyle: { color: colors.text },
        contentStyle: { backgroundColor: colors.background },
      }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false, animation: 'fade' }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Back' }} />
        <Stack.Screen name="idea/[id]/index" options={{ title: '', headerTransparent: false, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background } }} />
        {/* Solid header: an inverted chat list can't inset itself under a transparent one, so old
            messages would slide under the status bar and the back button. */}
        <Stack.Screen name="conversation/[id]" options={{ title: '', headerTransparent: false, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background } }} />
        <Stack.Screen name="new-message" options={{ title: 'New Message', headerTransparent: false, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background } }} />
        <Stack.Screen name="account" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="guide/[ideaId]" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="memory" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="spend" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="comments/[reelId]" options={{ ...sheet, sheetAllowedDetents: [0.6, 1] }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = scheme === 'dark' ? palettes.dark : palettes.light;
  const theme = {
    ...base,
    colors: { ...base.colors, primary: colors.accent, background: colors.background, card: colors.background, text: colors.text, border: colors.hairline },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
        <SessionProvider>
          <ThemeProvider value={theme}>
            <StatusBar style="auto" />
            <RootNavigator />
          </ThemeProvider>
        </SessionProvider>
      </PersistQueryClientProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
