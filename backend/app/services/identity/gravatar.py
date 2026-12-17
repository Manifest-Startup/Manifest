"""Turn whatever a person pastes as their Gravatar into the hash Gravatar serves images by.

Accepted: an avatar link (gravatar.com/avatar/<hash>), a profile link
(gravatar.com/<name>), a bare profile name, an email address, or a raw MD5
(32 hex) or SHA-256 (64 hex) hash. Gravatar serves `/avatar/<hash>` for both
hash kinds; a profile name only resolves through Gravatar's public profile API.
"""

from __future__ import annotations

import hashlib
import re
from urllib.parse import quote, unquote, urlparse

from app.utils.logger import logger

PROFILE_API = "https://api.gravatar.com/v3/profiles/"
_HASH = re.compile(r"^(?:[0-9a-f]{32}|[0-9a-f]{64})$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PROFILE_NAME = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


class GravatarError(ValueError):
    """The value can't be turned into a Gravatar; the message says why."""


def _lookup_profile(name: str) -> str:
    from app.security.safe_http import safe_get

    try:
        response = safe_get(PROFILE_API + quote(name), timeout=8, max_response_bytes=256 * 1024)
    except Exception as exc:  # noqa: BLE001 - unreachable and blocked read the same
        logger.warning("Gravatar profile lookup failed for %r: %s", name, type(exc).__name__)
        raise GravatarError("Couldn't reach Gravatar to look up that profile. Try again.") from None
    if response.status_code == 404:
        raise GravatarError(f"No Gravatar profile called “{name}”.")
    if response.status_code != 200:
        raise GravatarError(
            f"Couldn't look up that Gravatar profile (HTTP {response.status_code})."
        )
    try:
        found = str(response.json().get("hash") or "").lower()
    except ValueError:
        found = ""
    if not _HASH.match(found):
        raise GravatarError("Gravatar didn't return a picture for that profile.")
    return found


def resolve_gravatar_hash(value: str | None) -> str:
    """Return the Gravatar hash for ``value``, or "" to clear it."""
    raw = (value or "").strip()
    if not raw:
        return ""
    if _HASH.match(raw.lower()):
        return raw.lower()
    if _EMAIL.match(raw):
        return hashlib.sha256(raw.lower().encode()).hexdigest()

    candidate = (
        raw
        if "://" in raw
        else f"https://{raw}"
        if raw.lower().startswith(("gravatar.com", "www.gravatar.com"))
        else ""
    )
    if candidate:
        parsed = urlparse(candidate)
        host = (parsed.hostname or "").lower()
        if host != "gravatar.com" and not host.endswith(".gravatar.com"):
            raise GravatarError(
                "That link isn't a Gravatar link. Paste a gravatar.com link, your Gravatar email or its hash."
            )
        segments = [unquote(s) for s in parsed.path.split("/") if s]
        if segments and segments[0] == "avatar":
            avatar = (segments[1] if len(segments) > 1 else "").split(".")[0].lower()
            if _HASH.match(avatar):
                return avatar
            raise GravatarError("That Gravatar image link has no valid hash in it.")
        if not segments:
            raise GravatarError("That Gravatar link has no profile name in it.")
        raw = segments[0]

    if _PROFILE_NAME.match(raw):
        return _lookup_profile(raw)
    raise GravatarError("Paste a Gravatar link, your Gravatar email, profile name or hash.")
