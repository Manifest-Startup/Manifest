"""User-facing REST features that are not in GraphQL, as CLI commands.

Each entry is ``(group, name)`` → request. ``{placeholders}`` in the path become
positional arguments; ``body`` lists JSON body flags, ``query`` URL ones; ``body_input`` accepts a whole
JSON body via ``--input``. Anything else is reachable with ``manifest api``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class BodyFlag:
    name: str  # JSON key
    type: str = "string"  # string | int | bool | list | json
    required: bool = False
    help: str = ""


@dataclass(frozen=True)
class RestCommand:
    group: str
    name: str  # "" for a single-command group
    method: str
    path: str
    help: str
    body: tuple[BodyFlag, ...] = ()
    query: tuple[BodyFlag, ...] = ()
    body_input: bool = False
    upload: str | None = None  # multipart field name for a FILE positional
    destructive: bool = False
    extras: dict[str, Any] = field(default_factory=dict)

    @property
    def command(self) -> str:
        return f"{self.group} {self.name}".strip()


REST_COMMANDS: tuple[RestCommand, ...] = (
    # API keys and clients (Account → API access)
    RestCommand(
        "keys", "clients", "GET", "/api/keys/clients", "List your API clients and their keys."
    ),
    RestCommand(
        "keys",
        "create-client",
        "POST",
        "/api/keys/clients",
        "Create an API client.",
        body=(BodyFlag("name", required=True, help="Client name"),),
    ),
    RestCommand(
        "keys",
        "delete-client",
        "DELETE",
        "/api/keys/clients/{client_id}",
        "Delete an API client and every key it has (needs a recent sign-in).",
        destructive=True,
    ),
    RestCommand(
        "keys",
        "create",
        "POST",
        "/api/keys/keys",
        "Create an API key; the secret is shown once (needs a recent sign-in).",
        body=(
            BodyFlag("client_id", required=True, help="API client id"),
            BodyFlag("name", help="Key name"),
            BodyFlag("expires_days", "int", help="Days until it expires (1-365)"),
            BodyFlag("scopes", "list", help="Permission scope (repeat for several)"),
        ),
    ),
    RestCommand(
        "keys",
        "rotate",
        "POST",
        "/api/keys/keys/rotate",
        "Rotate an API key; the old one keeps working for the overlap (needs a recent sign-in).",
        body=(
            BodyFlag("key_id", required=True, help="Key id to rotate"),
            BodyFlag("overlap_seconds", "int", help="Seconds the old key keeps working"),
        ),
        destructive=True,
    ),
    RestCommand(
        "keys",
        "revoke",
        "DELETE",
        "/api/keys/keys/{key_id}",
        "Revoke an API key (needs a recent sign-in).",
        destructive=True,
    ),
    RestCommand("keys", "tiers", "GET", "/api/keys/tiers", "Show API billing tiers and limits."),
    RestCommand("keys", "usage", "GET", "/api/keys/usage", "Show your API usage this period."),
    # Privacy and data-subject rights
    RestCommand("privacy", "consent", "GET", "/api/privacy/consent", "Show your privacy choices."),
    RestCommand(
        "privacy",
        "set-consent",
        "POST",
        "/api/privacy/consent",
        "Update your privacy choices.",
        body=(
            BodyFlag("analytics_enabled", "bool"),
            BodyFlag("communications_enabled", "bool"),
            BodyFlag("marketing_enabled", "bool"),
            BodyFlag("ai_training_enabled", "bool"),
            BodyFlag("cookies_enabled", "bool"),
            BodyFlag("do_not_sell_or_share", "bool"),
        ),
        body_input=True,
    ),
    RestCommand(
        "privacy",
        "withdraw-consent",
        "POST",
        "/api/privacy/consent/withdraw",
        "Withdraw consent for some or all purposes.",
        body=(
            BodyFlag("purposes", "list", help="Purpose to withdraw (repeat; none = all)"),
            BodyFlag("reason"),
        ),
        destructive=True,
    ),
    RestCommand(
        "dsar", "access", "GET", "/api/dsar/access", "Everything Manifest holds about you."
    ),
    RestCommand(
        "dsar", "export", "GET", "/api/dsar/portability", "Export your data (portable JSON)."
    ),
    RestCommand(
        "dsar",
        "rectify",
        "POST",
        "/api/dsar/rectify",
        "Correct your personal data (needs a recent sign-in).",
        body=(
            BodyFlag("full_name"),
            BodyFlag("first_name"),
            BodyFlag("last_name"),
            BodyFlag("email"),
        ),
    ),
    RestCommand(
        "dsar",
        "object",
        "POST",
        "/api/dsar/object",
        "Object to processing (analytics, communications, sale or sharing).",
        body=(
            BodyFlag("analytics_enabled", "bool"),
            BodyFlag("communications_enabled", "bool"),
            BodyFlag("do_not_sell_or_share", "bool"),
            BodyFlag("reason"),
        ),
    ),
    RestCommand(
        "dsar",
        "erase",
        "POST",
        "/api/dsar/erase",
        "Permanently erase your account and data (needs a recent sign-in).",
        body=(BodyFlag("confirm_email", required=True, help="Your account email, to confirm"),),
        destructive=True,
        extras={"acknowledge_irreversible": True},
    ),
    RestCommand(
        "dsar",
        "erase-certificate",
        "GET",
        "/api/dsar/erase/certificate",
        "Show the certificate for a completed erasure.",
    ),
    RestCommand(
        "dsar",
        "retention-exceptions",
        "GET",
        "/api/dsar/retention/exceptions",
        "Data kept despite an erasure request, and why.",
    ),
    # Account and integrations that are REST-only
    RestCommand(
        "upload-profile-picture",
        "",
        "POST",
        "/api/account/profile-picture",
        "Upload a profile picture (PNG, JPEG, WebP or GIF).",
        upload="file",
    ),
    RestCommand(
        "github-bootstrap",
        "",
        "POST",
        "/api/integrations/github/bootstrap",
        "Create a GitHub repository for an idea (needs the GitHub integration).",
        body=(
            BodyFlag("idea_id", required=True),
            BodyFlag("repo_name", required=True),
        ),
    ),
    RestCommand(
        "voice-capabilities",
        "",
        "GET",
        "/api/voice-agent/capabilities",
        "The voice assistant's command catalog.",
    ),
    RestCommand("trust-center", "", "GET", "/api/trust-center", "Manifest's security posture."),
    # Platform administration (admins only)
    RestCommand(
        "admin",
        "dsar-requests",
        "GET",
        "/api/admin/dsar/requests",
        "The queue of people's data requests, with their legal deadlines.",
        query=(
            BodyFlag("status", help="open, in_progress, completed, escalated or rejected"),
            BodyFlag("overdue_only", "bool", help="Only requests past their deadline"),
            BodyFlag("limit", "int", help="Most requests to return (1-500)"),
        ),
    ),
    RestCommand(
        "admin",
        "dsar-overdue",
        "GET",
        "/api/admin/dsar/overdue",
        "Data requests past their legal deadline, or about to be.",
        query=(BodyFlag("within_hours", "int", help="Also those due in this many hours (0-168)"),),
    ),
    RestCommand(
        "admin",
        "open-dsar",
        "POST",
        "/api/admin/dsar/requests",
        "Open a data request for someone who asked outside the app.",
        body=(
            BodyFlag(
                "type",
                required=True,
                help="access, portability, rectification, objection, erasure, restriction or "
                "automated_decision_review",
            ),
            BodyFlag("subject_user_id", help="Their Manifest user id, if they have an account"),
            BodyFlag("subject_email", help="Their email address"),
            BodyFlag("jurisdiction", help="Whose law applies, which sets the deadline"),
            BodyFlag("notes", help="What they asked for"),
            BodyFlag(
                "sla_days", "int", help="Days to answer (1-120), instead of the legal default"
            ),
        ),
    ),
    RestCommand(
        "admin",
        "update-dsar",
        "POST",
        "/api/admin/dsar/requests/{request_id}/transition",
        "Move a data request on; completed and rejected can't be undone.",
        body=(
            BodyFlag(
                "new_status", required=True, help="in_progress, completed, escalated or rejected"
            ),
            BodyFlag("notes", help="Why"),
            BodyFlag("assignee", help="Who handles it"),
            BodyFlag("evidence_entry", "json", help="Proof of what was done, as a JSON object"),
        ),
        destructive=True,
    ),
    RestCommand(
        "admin",
        "breach-timers",
        "GET",
        "/api/admin/incidents/breach-timers",
        "Open breach-notification clocks and when each is due.",
        query=(BodyFlag("within_hours", "int", help="Due in this many hours (0-720)"),),
    ),
    RestCommand(
        "admin",
        "open-breach-timer",
        "POST",
        "/api/admin/incidents/breach-timers",
        "Start the legal notification clock for a data breach.",
        body=(
            BodyFlag("incident_id", required=True, help="Your incident's id"),
            BodyFlag("kind", required=True, help="gdpr, hipaa or ccpa"),
            BodyFlag("affected_count", "int", help="People affected"),
            BodyFlag("affected_jurisdiction", help="Where they are"),
            BodyFlag("regulator", help="Who must be told"),
            BodyFlag("notes", help="What happened"),
        ),
    ),
    RestCommand(
        "admin",
        "breach-notified",
        "POST",
        "/api/admin/incidents/breach-timers/{timer_id}/notify",
        "Record that the regulator was told about a breach; it sends nothing itself.",
        body=(BodyFlag("notes", help="How and when they were told"),),
        destructive=True,
    ),
    RestCommand(
        "admin",
        "close-breach-timer",
        "POST",
        "/api/admin/incidents/breach-timers/{timer_id}/close",
        "Close a breach-notification clock.",
        destructive=True,
    ),
    RestCommand(
        "admin",
        "sso-tenants",
        "GET",
        "/api/sso/admin/tenants",
        "Companies that sign in with their own identity provider.",
    ),
    RestCommand(
        "admin",
        "save-sso-tenant",
        "POST",
        "/api/sso/admin/tenants",
        "Add a company's single sign-on, or replace its settings (matched by slug).",
        body=(
            BodyFlag("slug", required=True, help="Short id used in its sign-in link"),
            BodyFlag("display_name", required=True, help="Company name"),
            BodyFlag("protocol", required=True, help="saml or oidc"),
            BodyFlag("email_domain", required=True, help="Its email domain, e.g. acme.com"),
            BodyFlag("idp_entity_id", help="SAML: the identity provider's entity id"),
            BodyFlag("idp_sso_url", help="SAML: the identity provider's sign-in URL"),
            BodyFlag("idp_x509_cert", help="SAML: the identity provider's public certificate"),
            BodyFlag("oidc_issuer", help="OIDC: issuer URL"),
            BodyFlag("oidc_client_id", help="OIDC: client id"),
            BodyFlag(
                "jit_provisioning", "bool", help="Create people on first sign-in (default true)"
            ),
            BodyFlag("require_mfa", "bool", help="Ask for a second factor (default true)"),
            BodyFlag("default_role", help="Role for new people (default member)"),
        ),
        destructive=True,
    ),
    RestCommand(
        "admin",
        "rotate-scim-token",
        "POST",
        "/api/sso/admin/tenants/{slug}/scim-token",
        "Issue a company's new user-sync (SCIM) token, shown once; the old one stops working.",
        destructive=True,
    ),
)


def groups() -> dict[str, list[RestCommand]]:
    result: dict[str, list[RestCommand]] = {}
    for cmd in REST_COMMANDS:
        result.setdefault(cmd.group, []).append(cmd)
    return result


def path_params(cmd: RestCommand) -> list[str]:
    import re

    return re.findall(r"{(\w+)}", cmd.path)
