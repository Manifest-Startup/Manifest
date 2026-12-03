import '@/core/auth/oauth';

import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { SessionProvider, useSession } from '@/core/auth/session';
import { persistOptions, queryClient } from '@/core/query/client';
import { palettes } from '@/design/tokens';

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
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="idea/[id]/index" options={{ title: '', headerTransparent: true }} />
        <Stack.Screen name="idea/[id]/doc/[kind]" options={{ title: '' }} />
        <Stack.Screen name="idea/[id]/canvas" options={{ title: 'Business Model Canvas' }} />
        <Stack.Screen name="idea/[id]/team" options={{ title: 'Team & Equity' }} />
        <Stack.Screen name="idea/[id]/history" options={{ title: 'History' }} />
        <Stack.Screen name="conversation/[id]" options={{ title: '' }} />
        <Stack.Screen name="new-idea" options={{ ...sheet, sheetAllowedDetents: [0.62, 1] }} />
        <Stack.Screen name="pressure-test" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="account" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="comments/[reelId]" options={{ ...sheet, sheetAllowedDetents: [0.6, 1] }} />
        <Stack.Screen name="edit-section" options={{ ...sheet, sheetAllowedDetents: [0.7, 1] }} />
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
    colors: { ...base.colors, primary: colors.accent, background: colors.background, card: colors.surface, text: colors.text, border: colors.hairline },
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
