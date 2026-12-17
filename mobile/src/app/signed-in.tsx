import { Redirect } from 'expo-router';

/**
 * `manifest://signed-in` also arrives as a deep link when the system sheet hands back
 * (Android Custom Tabs). The sheet's promise carries the code; this route only returns home.
 */
export default function SignedIn() {
  return <Redirect href="/" />;
}
