---
name: manifest-guest-session-guard
description: Guard guest-session TTL, merge, and gating logic. Use whenever an edit touches `backend/app/services/identity/guest_workspace.py`, the guest gate `_require_full_account` (`backend/app/graphql/resolvers/shared.py`), guest permissions (`backend/app/security/permissions.py`), `frontend/src/features/auth/guest*` or `GuestSessionBanner.tsx`, or any code that distinguishes guest from authenticated users. Requires updated tests and confirmation that the guest→authenticated merge path still preserves data.
---

# Manifest Guest Session Guard

Manifest exposes a "try-before-signup" surface where a guest gets a real `users` row with a
TTL. On signup, that row is merged into the authenticated account. Bugs in this path lose
founder ideas — the worst possible outcome for the product.

## When to apply

Apply this skill whenever Edit/Write/MultiEdit touches:

- `backend/app/services/identity/guest_workspace.py` (guest sessions, TTL and the merge on sign-in)
- `backend/app/graphql/resolvers/shared.py` (`_require_full_account`, the gate for social actions)
  and `backend/app/graphql/resolvers/account.py` (`startGuestSession`)
- `backend/app/security/permissions.py` (what a guest session may do)
- `frontend/src/features/auth/guestSessionBootstrap.ts`, `guestIdentity.ts`,
  `components/GuestSessionBanner.tsx`, or any component that branches on `isGuest`
- The TTL job, the merge job, or any GraphQL/REST endpoint that gates by guest status

## What to verify before approving the change

1. **TTL** — confirm the guest TTL is still respected. If TTL behaviour changed, surface
   the new value in the PR description.
2. **Merge path** — confirm guest→authenticated merge still:
   - copies all guest-owned ideas, drafts, follows, and AI artifacts
   - does not drop any rows on conflict
   - is idempotent if signup retries
3. **Gating** — every `isGuest`-gated mutation still rejects guests where the original code
   did. Specifically: publishing, following, messaging, recording a contribution, liking,
   resharing or commenting on pitch shorts, inviting collaborators, and any payment-adjacent action.
4. **Tests** — `backend/tests/test_graphql/test_guest_session.py` covers the gate; there must be at least one test that exercises the merge path end-to-end on
   the changed surface. If none exists, write it.
5. **Frontend** — if a UI component now treats guests differently, confirm the empty state
   and CTA still nudge toward signup, not toward a dead screen.

## Why this matters

A guest losing their idea on signup is a silent retention killer. We do not detect this
in production until users complain on support. Local tests are the cheapest place to catch
it.
