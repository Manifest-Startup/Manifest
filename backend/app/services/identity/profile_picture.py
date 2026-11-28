"""Store a person's profile picture: from an upload (app, CLI, hand-off page) or a URL (agents)."""

from __future__ import annotations

import uuid

from app.db.database import create_database_client
from app.services.ideas.document_generation import (
    GENERATED_PDF_ROOT,
    _supabase_configured,
    upload_bytes_to_supabase,
)
from app.utils.logger import logger

MAX_BYTES = 3 * 1024 * 1024
ALLOWED_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


class ProfilePictureError(ValueError):
    """The image can't be used; the message says why."""


def _sniff(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    return None


def store(user_id: str, data: bytes, content_type: str | None) -> str:
    """Save ``data`` as ``user_id``'s picture and return its public path."""
    declared = (content_type or "").split(";")[0].strip().lower()
    if not data:
        raise ProfilePictureError("Empty file")
    if len(data) > MAX_BYTES:
        raise ProfilePictureError("Image too large (max 3MB)")
    kind = declared if declared in ALLOWED_TYPES else None
    if kind is None:
        raise ProfilePictureError("Unsupported or missing image type")
    if _sniff(data) != kind:
        raise ProfilePictureError("The file isn't the image type it says it is")
    safe_user = "".join(c for c in str(user_id) if c.isalnum() or c in "-_")
    if not safe_user:
        raise ProfilePictureError("Invalid user id")

    filename = f"{uuid.uuid4().hex}{ALLOWED_TYPES[kind]}"
    if _supabase_configured():
        public_path = upload_bytes_to_supabase(
            data, "profile-pictures", f"{safe_user}/{filename}", kind
        )
        logger.info("Stored profile picture in Supabase Storage for user %s", safe_user)
    else:
        relative = f"profile-pictures/{safe_user}/{filename}"
        dest = GENERATED_PDF_ROOT / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        logger.info("Stored profile picture at %s", dest)
        public_path = f"/generated/pdfs/{relative}"
    response = (
        create_database_client()
        .table("users")
        .update({"profile_picture_url": public_path})
        .eq("user_id", user_id)
        .execute()
    )
    if not response.data or (isinstance(response.data, list) and len(response.data) == 0):
        raise RuntimeError("Failed to update profile")
    return public_path


def store_from_url(user_id: str, image_url: str) -> str:
    """Fetch a public https image (SSRF-safe, size-capped) and save it as the picture."""
    from app.security.safe_http import safe_get

    url = (image_url or "").strip()
    if not url.lower().startswith("https://"):
        raise ProfilePictureError("imageUrl must be a public https:// link to an image")
    try:
        response = safe_get(url, timeout=10, max_response_bytes=MAX_BYTES)
    except Exception as exc:  # noqa: BLE001 - blocked, too big or unreachable read the same
        raise ProfilePictureError(f"Couldn't fetch that image ({type(exc).__name__})") from None
    if response.status_code != 200:
        raise ProfilePictureError(f"Couldn't fetch that image (HTTP {response.status_code})")
    data = response.content
    declared = (response.headers.get("content-type") or "").split(";")[0].strip().lower()
    return store(user_id, data, declared if declared in ALLOWED_TYPES else _sniff(data))
