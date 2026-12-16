"""Messages to the Manifest team from the contact form (web, apps and agents)."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Any

from app.services.shared.rate_limit import rate_limit_service

MAX_NAME = 100
MAX_EMAIL = 254
MAX_MESSAGE = 5000
PER_SENDER_PER_HOUR = 5
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ContactError(ValueError):
    """The message can't be sent as written, or too many were sent."""


def submit_contact(
    db: Any, *, first_name: str, last_name: str, email: str, message: str, sender_key: str
) -> None:
    """Store one contact message. ``sender_key`` (the caller's IP) limits how many per hour."""
    first, last = first_name.strip()[:MAX_NAME], last_name.strip()[:MAX_NAME]
    email, message = email.strip().lower(), message.strip()
    if not first:
        raise ContactError("Add your first name.")
    if len(email) > MAX_EMAIL or not _EMAIL.match(email):
        raise ContactError("Add an email address we can reply to.")
    if not message:
        raise ContactError("Write a message.")
    if len(message) > MAX_MESSAGE:
        raise ContactError(f"Keep the message under {MAX_MESSAGE} characters.")
    if not rate_limit_service.allow(
        f"contact:{sender_key}", limit=PER_SENDER_PER_HOUR, window_seconds=3600
    ):
        raise ContactError("That's a lot of messages in an hour; please try again later.")
    db.table("customers").insert(
        {
            "first_name": first,
            "last_name": last,
            "email": email,
            "summary": message,
            "source": "contact_form",
            "created_at": datetime.now(UTC).isoformat(),
        }
    ).execute()
