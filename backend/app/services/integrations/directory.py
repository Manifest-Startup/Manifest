"""Every connector Manifest can use: whether it's connected, what it unlocks, how to connect it.

Agents call ``connectors`` (GraphQL) whenever a task needs something the person hasn't
connected yet, then ``startIntegrationConnection(serviceId)``: it connects the partner at
once, or returns the link where the person finishes it (a provider's sign-in, or the page
where they paste a key). Nothing here is ever a dead end; credentials are never returned.

Cheap by design: nothing is called live (``integrationHealth`` does that for Open Media).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

OPEN_MEDIA_PLUGIN = (
    "For the rest of your Open Media inbox and feed in your AI app, install the Open Media "
    "plugin from https://github.com/Manifest-Startup/open-media (it runs on the same account)."
)


@dataclass(frozen=True)
class Connector:
    service_id: str
    name: str
    unlocks: str
    tools: list[str] = field(default_factory=list)
    kind: str = (
        "sign_in"  # sign_in (provider page) · key (paste a key on Manifest's page) · partner
    )
    install: str | None = None


CATALOG: list[Connector] = [
    Connector(
        "open_media",
        "Open Media",
        "Founder messages, pitch shorts, goals that reach people and hear back.",
        ["my_conversations", "send_message", "create_goal", "pitch_reels_feed"],
        install=OPEN_MEDIA_PLUGIN,
    ),
    Connector(
        "openai",
        "OpenAI key",
        "Manifest's own generation: documents, canvases, voice. Without it the agent writes "
        "documents itself (document_guide, save_idea_document).",
        ["generate_pitch_deck", "regenerate_all_bmc_sections", "voice_capabilities"],
        kind="key",
    ),
    Connector(
        "github",
        "GitHub",
        "Your repositories, issues, pull requests, branches, files, Actions and releases; a "
        "repository for each idea.",
        ["github_repos", "github_bootstrap", "github_create_issue", "github_workflow_runs"],
    ),
    Connector(
        "gmail",
        "Gmail",
        "Customer-discovery emails saved as drafts in your Gmail (you send them).",
        ["create_outreach_email_drafts"],
    ),
    Connector(
        "apollo",
        "Apollo.io",
        "Prospects with verified contacts from your Apollo.io account (otherwise web search). "
        "Connect by signing in with Apollo where that's switched on, or with your API key.",
        ["find_prospects"],
        kind="key",
    ),
    Connector(
        "google",
        "Google",
        "Google sign-in and Drive files for your ideas.",
        ["integration"],
    ),
]
PARTNER_NOTE = (
    "Any other service (Notion, Stripe, Figma, a supplier…) can be connected as a "
    "partner with startIntegrationConnection(serviceId); it then shows under Key Partners on "
    "your canvases. Social and chat networks (Slack, LinkedIn, X, Meta, WhatsApp…) are "
    "connected in Open Media, which is linked to this account: startIntegrationConnection "
    "returns that link."
)


def _stored(db: Any, user_id: str) -> dict[str, dict[str, Any]]:
    rows = (
        db.table("integrations")
        .select("service_id, access_token, refresh_token")
        .eq("user_id", user_id)
        .execute()
    ).data or []
    return {str(r.get("service_id") or ""): r for r in rows}


def _status(service_id: str, user_id: str, stored: dict[str, dict[str, Any]]) -> bool:
    if service_id == "open_media":
        from app.services.integrations.open_media import identity, settings

        return settings.enabled() and bool(identity.link_status(user_id).get("linked"))
    if service_id == "github":
        from app.services.integrations.github_account import github_identity

        return github_identity(user_id) is not None
    if service_id == "openai":
        from app.services.ai.user_keys import key_last4

        return bool(key_last4(user_id))
    if service_id == "apollo":
        from app.services.integrations.discovery_connectors import (
            apollo_key_last4,
            apollo_signed_in,
        )

        return apollo_signed_in(user_id) or bool(apollo_key_last4(user_id))
    row = stored.get(service_id)
    return bool(row and row.get("access_token"))


def directory(db: Any, user_id: str) -> list[dict[str, Any]]:
    """The catalog with this person's status, then their other connected partners."""
    stored = _stored(db, user_id)
    out: list[dict[str, Any]] = []
    for c in CATALOG:
        try:
            connected = _status(c.service_id, user_id, stored)
        except Exception:  # noqa: BLE001 - one broken lookup must not hide the rest
            connected = False
        out.append(
            {
                "service_id": c.service_id,
                "name": c.name,
                "kind": c.kind,
                "connected": connected,
                "unlocks": c.unlocks,
                "tools": list(c.tools),
                "how_to_connect": (
                    "Connected."
                    if connected
                    else f"Call start_integration_connection with serviceId '{c.service_id}' "
                    "and give the person the connectUrl it returns."
                ),
                "install": c.install,
            }
        )
    known = {c.service_id for c in CATALOG}
    from app.services.integrations.connections import display_name

    for service_id in sorted(stored):
        if service_id and service_id not in known:
            out.append(
                {
                    "service_id": service_id,
                    "name": display_name(service_id),
                    "kind": "partner",
                    "connected": True,
                    "unlocks": "Shown under Key Partners on your canvases.",
                    "tools": ["disconnect_integration"],
                    "how_to_connect": "Connected.",
                    "install": None,
                }
            )
    return out
