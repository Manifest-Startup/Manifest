import * as Application from 'expo-application';
import { Platform } from 'react-native';

/**
 * Build-time facts. `EXPO_PUBLIC_MANIFEST_API_URL` points a development build
 * at a local backend; every other build talks to production.
 */
const DEFAULT_BASE_URL = 'https://manifeststartup.com';

function resolveBaseURL(): string {
  const override = process.env.EXPO_PUBLIC_MANIFEST_API_URL;
  if (__DEV__ && override) return override.replace(/\/+$/, '');
  return DEFAULT_BASE_URL;
}

export const config = {
  baseURL: resolveBaseURL(),
  get graphQLURL() {
    return `${this.baseURL}/graphql`;
  },
  /** Private-use URI scheme (RFC 8252), registered in app.config.ts. */
  callbackScheme: 'com.manifeststartup.app',
  get redirectURI() {
    return `${this.callbackScheme}:/oauth/callback`;
  },
  appVersion: `${Application.nativeApplicationVersion ?? '1.0'} (${Application.nativeBuildVersion ?? '1'})`,
  /** Shown on the consent page and under Account → Signed-in devices. */
  deviceName: Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : 'Android',
  /** AI generation can take a couple of minutes on a cold model. */
  generationTimeoutMs: 210_000,
  requestTimeoutMs: 30_000,
} as const;
