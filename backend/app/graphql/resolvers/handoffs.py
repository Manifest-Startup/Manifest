"""Hand-offs: the steps an agent asks the person to do in their own browser.

Each mutation returns a ``HandoffLink`` (see ``app/services/identity/handoffs.py``) instead of
refusing, so agents can finish every task: they give the person the link and continue once
it's done. Plus ``setProfilePictureFromUrl``, which needs no hand-off at all.
"""

from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime

import strawberry
from app.auth.current_user import get_current_session_id_optional, get_current_user_id
from app.graphql.types.integrations import HandoffLink
from app.services.identity import handoffs, profile_picture


def _origin() -> str:
    from app.services.web.agent_content import SITE_ORIGIN

    return os.getenv("PUBLIC_SITE_ORIGIN", SITE_ORIGIN)


def _link(info: strawberry.Info, action: str, params: dict | None = None) -> HandoffLink:
    request = info.context["request"]
    try:
        link = handoffs.create(
            user_id=str(get_current_user_id(request)),
            session_id=get_current_session_id_optional(request),
            action=action,
            site_origin=_origin(),
            params=params,
        )
    except handoffs.HandoffError as exc:
        raise Exception(str(exc)) from None
    return HandoffLink(
        action=link.action,
        url=link.url,
        message=link.message,
        check_with=link.check_with,
        expires_at=datetime.fromtimestamp(link.expires_at, UTC),
    )


@strawberry.type
class HandoffsMutation:
    @strawberry.mutation
    def request_step_up(self, info: strawberry.Info) -> HandoffLink:
        """When a tool answers that a fresh sign-in (step-up) is required: get a link where the
        person confirms it's them; then this session can do sensitive actions (API keys,
        export, erasure, admin changes) for five minutes. Retry the tool after they confirm."""
        return _link(info, handoffs.STEP_UP)

    @strawberry.mutation
    def request_standing_authorization(
        self,
        info: strawberry.Info,
        recipients: list[str],
        max_per_week: int = 3,
        days: int = 30,
        note: str = "",
        action: str = "message.send",
    ) -> HandoffLink:
        """Prepare a standing approval ("don't ask again") for messages to people on the
        person's contact list (outreach_contacts; never other handles), up to maxPerWeek a week
        for `days` days (max 90). Only the person can give it: this returns the link where they
        check it and choose Allow. Check standing_authorizations afterwards."""
        from app.services.goals import consent, policy

        try:
            params = policy.check_grant(action, recipients, max_per_week, days, note)
            consent.require_listed(
                info.context["db"], str(get_current_user_id(info.context["request"])), recipients
            )
        except (policy.ApprovalError, consent.ConsentError) as exc:
            raise Exception(str(exc)) from None
        return _link(info, handoffs.STANDING_APPROVAL, params)

    @strawberry.mutation
    def request_profile_picture_upload(self, info: strawberry.Info) -> HandoffLink:
        """Get a link where the person picks a picture file from their device to use as their
        profile picture. With a public image URL, use set_profile_picture_from_url instead."""
        return _link(info, handoffs.PROFILE_PICTURE)

    @strawberry.mutation
    def request_api_key(
        self,
        info: strawberry.Info,
        client_id: str | None = None,
        rotate_key_id: str | None = None,
        name: str | None = None,
        expires_days: int | None = None,
        scopes: list[str] | None = None,
    ) -> HandoffLink:
        """Get a link where the person creates an API key for one of their API clients
        (clientId), or replaces one (rotateKeyId; the old key keeps working for a day). The key
        is shown only to them, once, on that page; it never comes back to you. Check keys_clients
        afterwards."""
        from app.services.identity.api_keys import KeyRequestError, check_key_request

        user_id = str(get_current_user_id(info.context["request"]))
        try:
            check_key_request(
                user_id, client_id=client_id, rotate_key_id=rotate_key_id, expires_days=expires_days
            )
        except KeyRequestError as exc:
            raise Exception(str(exc)) from None
        params = {
            "client_id": client_id,
            "rotate_key_id": rotate_key_id,
            "name": (name or "").strip()[:100] or None,
            "expires_days": expires_days,
            "scopes": list(scopes or []),
        }
        return _link(info, handoffs.API_KEY, params)

    @strawberry.mutation
    async def set_profile_picture_from_url(self, info: strawberry.Info, image_url: str) -> str:
        """Set your profile picture from a public https image URL (PNG, JPEG, WebP or GIF, up
        to 3 MB). Returns the new picture's URL."""
        user_id = str(get_current_user_id(info.context["request"]))
        try:
            return await asyncio.to_thread(profile_picture.store_from_url, user_id, image_url)
        except profile_picture.ProfilePictureError as exc:
            raise Exception(str(exc)) from None
