"""Share an idea as a pitch deck by link (ADR 0032).

The link opens a copy of the slides taken when the owner shared them. The note, the other
documents and later edits stay private until the owner updates the link; turning it off
deletes the copy, and a new link never reuses an old address.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from app.security.config import session_secret
from app.services.documents import deck_files
from app.services.ideas.collaboration import create_collaboration_service
from app.services.web.agent_content import SITE_ORIGIN

TABLE = "idea_deck_shares"
FILE_LINK_MINUTES = 10
FILE_AUDIENCE = "manifest-deck-file"
MAX_SLIDE_CHARS = 520
MAX_SLIDE_BLOCKS = 6
_SLIDE_HEADING = re.compile(r"^#{1,6}\s+Slide\s+\d+:", re.IGNORECASE | re.MULTILINE)
_WIKI_LINK = re.compile(r"\[\[([^\]|]+\|)?([^\]]+)\]\]")
_BLOCKS = ("h1", "h2", "h3", "h4", "p", "li", "pre")


def deck_from_note(title: str, html: str) -> str:
    """Slides made from the note itself: a title slide, then one per section.

    Used until the idea has a written pitch deck, so sharing never has to wait for one.
    """
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html or "", "html.parser")
    for line_break in soup.find_all("br"):
        line_break.replace_with(" ")
    slides: list[tuple[str, list[str]]] = [(title, [])]
    for el in soup.find_all(_BLOCKS):
        if el.find(_BLOCKS):
            continue
        text = _WIKI_LINK.sub(r"\2", " ".join(el.get_text().split()))
        if not text:
            continue
        if el.name.startswith("h"):
            slides.append((text, []))
            continue
        heading, blocks = slides[-1]
        full = len(blocks) >= MAX_SLIDE_BLOCKS or (
            blocks and sum(map(len, blocks)) + len(text) > MAX_SLIDE_CHARS
        )
        if full:
            blocks = []
            slides.append((heading, blocks))
        blocks.append(f"- {text}" if el.name == "li" or el.find_parent("li") else text)

    parts = []
    for number, (heading, blocks) in enumerate(slides, 1):
        body = ""
        previous = ""
        for block in blocks:
            in_list = block.startswith("- ") and previous.startswith("- ")
            body += ("\n" if in_list else "\n\n") + block
            previous = block
        parts.append(f"## Slide {number}: {heading}{body}")
    return "\n\n".join(parts)


def current_deck(idea: dict[str, Any]) -> tuple[str, str, bool]:
    """(title, deck Markdown, made from the note) for the idea as it is now."""
    title = " ".join(str(idea.get("title") or "").split()) or "Untitled idea"
    written = str(idea.get("pitch_deck") or "")
    if _SLIDE_HEADING.search(written):
        return title, written, False
    return title, deck_from_note(title, str(idea.get("description") or "")), True


def _origin() -> str:
    return (os.getenv("APP_BASE_URL") or "").strip().rstrip("/") or SITE_ORIGIN


def share_url(token: str) -> str:
    return f"{_origin()}/deck/{token}"


def _file_key() -> bytes:
    return hashlib.sha256(f"{session_secret()}:deck-file".encode()).digest()


class DeckShareService:
    def __init__(self, db):
        self.db = db

    def _idea(self, idea_id: str) -> dict[str, Any]:
        idea = (
            self.db.table("ideas")
            .select("idea_id, title, description, pitch_deck")
            .eq("idea_id", idea_id)
            .single()
            .execute()
        ).data
        if not idea:
            raise ValueError("Idea not found")
        return idea

    def _row(self, column: str, value: str) -> dict[str, Any] | None:
        rows = self.db.table(TABLE).select("*").eq(column, value).limit(1).execute().data or []
        if isinstance(rows, dict):
            return rows
        return rows[0] if rows else None

    async def _allowed(self, idea_id: str, user_id: str, permission: str) -> bool:
        return await create_collaboration_service(self.db).check_access(
            idea_id, user_id, permission
        )

    async def _require_owner(self, idea_id: str, user_id: str) -> None:
        if not await self._allowed(idea_id, user_id, "share"):
            raise PermissionError("Only the idea's owner can share its deck by link.")

    def _state(self, idea_id: str, can_share: bool) -> dict[str, Any]:
        title, deck, from_note = current_deck(self._idea(idea_id))
        # Only the owner is told the link: it is theirs to hand out.
        row = self._row("idea_id", idea_id) if can_share else None
        return {
            "idea_id": idea_id,
            "title": title,
            "deck": deck,
            "from_note": from_note,
            "can_share": can_share,
            "url": share_url(row["token"]) if row else None,
            "up_to_date": bool(row) and (row["title"], row["deck"]) == (title, deck),
        }

    async def get(self, idea_id: str, user_id: str) -> dict[str, Any]:
        if not await self._allowed(idea_id, user_id, "view"):
            raise PermissionError("You don't have access to this idea.")
        return self._state(idea_id, await self._allowed(idea_id, user_id, "share"))

    async def share(self, idea_id: str, user_id: str) -> dict[str, Any]:
        """Turn the link on, or bring its slides up to date. The address stays the same."""
        await self._require_owner(idea_id, user_id)
        title, deck, _ = current_deck(self._idea(idea_id))
        copy = {"title": title, "deck": deck, "updated_at": datetime.utcnow().isoformat()}
        if self._row("idea_id", idea_id):
            self.db.table(TABLE).update(copy).eq("idea_id", idea_id).execute()
        else:
            self.db.table(TABLE).insert(
                {
                    **copy,
                    "idea_id": idea_id,
                    "token": secrets.token_urlsafe(32),
                    "created_by": user_id,
                }
            ).execute()
        return self._state(idea_id, True)

    async def stop(self, idea_id: str, user_id: str) -> dict[str, Any]:
        await self._require_owner(idea_id, user_id)
        self.db.table(TABLE).delete().eq("idea_id", idea_id).execute()
        return self._state(idea_id, True)

    async def file(self, idea_id: str, user_id: str, file_format: str) -> tuple[str, str, bytes]:
        """(file name, media type, content) of the deck as it is now, for anyone who can view it."""
        state = await self.get(idea_id, user_id)
        content = await asyncio.to_thread(
            deck_files.build, file_format, state["title"], state["deck"]
        )
        name = deck_files.filename(state["title"], file_format)
        return name, deck_files.FORMATS[file_format], content

    async def file_link(self, idea_id: str, user_id: str, file_format: str) -> dict[str, Any]:
        """A download address that works for a few minutes without signing in.

        The file is made here too, so a deck that can't be made fails with a reason rather
        than a dead link.
        """
        name, _, _ = await self.file(idea_id, user_id, file_format)
        expires = datetime.now(UTC) + timedelta(minutes=FILE_LINK_MINUTES)
        claims = {
            "aud": FILE_AUDIENCE,
            "sub": user_id,
            "idea": idea_id,
            "fmt": file_format,
            "exp": expires,
        }
        token = jwt.encode(claims, _file_key(), algorithm="HS256")
        return {
            "filename": name,
            "url": f"{_origin()}/api/deck-files/{token}",
            "expires_at": expires.isoformat(),
        }

    async def file_from_link(self, token: str) -> tuple[str, str, bytes] | None:
        """The file behind a download address, if it is still good and so is the access."""
        try:
            claims = jwt.decode(token, _file_key(), algorithms=["HS256"], audience=FILE_AUDIENCE)
            return await self.file(claims["idea"], claims["sub"], claims["fmt"])
        except (jwt.PyJWTError, KeyError, PermissionError, ValueError):
            return None

    def open(self, token: str) -> dict[str, Any] | None:
        """The shared slides, for anyone holding the link."""
        if not re.fullmatch(r"[A-Za-z0-9_-]{32,64}", token or ""):
            return None
        row = self._row("token", token)
        return {"title": row["title"], "deck": row["deck"]} if row else None
