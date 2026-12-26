"""GraphQL types and mappers for third-party integrations and your own OpenAI key."""

from datetime import datetime

import strawberry


@strawberry.type
class Integration:
    integration_id: str
    user_id: str
    service_name: str
    service_id: str
    access_token: str | None = None
    refresh_token: str | None = None
    expires_at: datetime | None = None
    connected_at: datetime
    metadata: str | None = None  # JSON string for additional service-specific data
    # True when the partner's own sign-in (OAuth) completed and Manifest holds
    # credentials; False for partners added by name or before OAuth is set up.
    linked: bool = False


@strawberry.type
class AiKeyStatus:
    """What the AI runs on. ``source``: "user" (your OpenAI key), "agent" (your own Claude Code
    or Codex through ``manifest bridge``, no key), "platform" or "none"."""

    configured: bool
    source: str
    last4: str | None = None
    agent: str | None = None


@strawberry.input
class ConnectIntegrationInput:
    service_id: str
    access_token: str | None = None
    refresh_token: str | None = None
    expires_at: datetime | None = None
    metadata: str | None = None


@strawberry.type
class IntegrationConnection:
    """Result of starting a connection. ``status``: "connected", "already_connected"
    or "needs_browser" (open ``connectUrl`` to approve it on the provider's page)."""

    service_id: str
    status: str
    message: str
    connect_url: str | None = None


@strawberry.type
class IntegrationHealth:
    """Whether a connection works right now: verified (just used), connected (stored, not
    checked live), authentication_required, degraded or disconnected. Say ``detail``."""

    service: str
    name: str
    state: str
    detail: str
    checked_at: str


@strawberry.type
class Connector:
    """One thing Manifest can connect to. ``kind``: sign_in (the provider's page), key (the
    person pastes a key on Manifest's page) or partner. Credentials are never returned."""

    service_id: str
    name: str
    kind: str
    connected: bool
    unlocks: str
    tools: list[str]
    how_to_connect: str
    install: str | None = None


@strawberry.type
class HandoffLink:
    """A link for the one step the person does in their own browser (confirm it's them,
    paste a key, give a standing approval, choose a picture). Give ``url`` to the person with
    ``message``; when they say it's done, check with ``checkWith``. Expires at ``expiresAt``."""

    action: str
    url: str
    message: str
    check_with: str
    expires_at: datetime
