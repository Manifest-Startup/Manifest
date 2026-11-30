import { Stack } from 'expo-router';

/** Full-bleed video: no header. A layout makes the tab route `shorts`. */
export default function ShortsLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#000' } }} />;
}
