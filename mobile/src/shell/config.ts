import * as Application from 'expo-application';

/**
 * The app shows the web app (ADR 0030). `EXPO_PUBLIC_MANIFEST_URL` points a development
 * build at a local web app; every other build uses production.
 */
const DEFAULT_ORIGIN = 'https://manifeststartup.com';

function resolveOrigin(): string {
  const override = process.env.EXPO_PUBLIC_MANIFEST_URL;
  if (__DEV__ && override) return override.replace(/\/+$/, '');
  return DEFAULT_ORIGIN;
}

export const config = {
  origin: resolveOrigin(),
  /** Where the app opens. */
  startPath: '/ideas',
  /** The sign-in sheet returns here (`manifest` is the scheme in app.json). */
  signedInURL: 'manifest://signed-in',
  /** Added to the web view's user agent, so the web app knows it runs inside the app. */
  userAgentSuffix: `ManifestApp/${Application.nativeApplicationVersion ?? '1.0'}`,
} as const;
