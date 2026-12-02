/**
 * Try-before-signup guests get a real user row with a placeholder address
 * (`guest+<uuid>@guest.manifest`, see backend `start_guest_session`). That address is
 * internal: the UI calls the person "Guest" and never shows it.
 */
export const GUEST_LABEL = "Guest";

const GUEST_EMAIL_SUFFIX = "@guest.manifest";

export function isGuestEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase().endsWith(GUEST_EMAIL_SUFFIX));
}

/** True for a guest session, whether the flag or only the placeholder address says so. */
export function isGuestIdentity(isGuest?: boolean | null, email?: string | null): boolean {
  return Boolean(isGuest) || isGuestEmail(email);
}

/** The address to show people, or null when there is none worth showing (guests). */
export function visibleEmail(email?: string | null): string | null {
  const trimmed = email?.trim();
  return trimmed && !isGuestEmail(trimmed) ? trimmed : null;
}
