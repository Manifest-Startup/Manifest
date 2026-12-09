import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

let lastReceived = 0;

/** Small, consistent feedback. Failures are ignored (no haptic engine on some devices). */
export const haptics = {
  tap: () => void Haptics.selectionAsync().catch(() => undefined),
  light: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined),
  medium: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warning: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
  /** A message left: a soft, rounded tap (Android's own "confirm"). */
  sent: () =>
    void (Platform.OS === 'android'
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm)
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)
    ).catch(() => undefined),
  /** A message arrived in the chat on screen: the faintest tick, at most once every 1.5 s. */
  received: () => {
    const now = Date.now();
    if (now - lastReceived < 1500) return;
    lastReceived = now;
    void Haptics.selectionAsync().catch(() => undefined);
  },
  error: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined),
};
