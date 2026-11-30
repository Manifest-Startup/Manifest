import { Stack } from 'expo-router';

import { useColors } from '@/design/tokens';

export default function TabStackLayout() {
  const colors = useColors();
  return (
    <Stack
      screenOptions={{
        headerLargeTitle: true,
        headerTransparent: true,
        headerTintColor: colors.accent,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
