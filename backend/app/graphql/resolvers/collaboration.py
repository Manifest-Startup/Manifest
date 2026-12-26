"""GraphQL resolvers for idea collaborators, invitations and versions."""

import asyncio
import datetime
from typing import Annotated, Optional

import strawberry
from app.auth.current_user import get_current_user_id
from app.graphql.resolvers.shared import _require_full_account
from app.graphql.types.collaboration import (
    AccessCheckResult,
    CollaborationInvitation,
    Collaborator,
    IdeaDeckFile,
    IdeaDeckShare,
    IdeaVersion,
    InviteCollaboratorInput,
    InviteResult,
    LiveNoteParticipant,
    SharedDeck,
    SharedIdea,
    live_note_participant_from_dict,
)
from app.services.ideas.deck_share import DeckShareService
from app.services.ideas.versioning_policy import VERSION_KIND_MANUAL


async def after_restore(
    db, request, idea_id: str, user_id: str, kept: frozenset[str] = frozenset()
) -> None:
    """What follows a restored version, however it was asked for: the live note and documents."""
    try:
        row = (
            db.table("ideas").select("description").eq("idea_id", idea_id).single().execute()
        ).data or {}
    except Exception:  # noqa: BLE001 — the restore already succeeded
        row = {}
    from app.graphql.resolvers.ideas import _announce_to_live_note

    await _announce_to_live_note(request, idea_id, user_id, row.get("description"))
    # The restored text is the idea now: draft only the documents the version didn't bring.
    from app.services.ideas import document_runs
    from app.services.ideas.collaboration import VERSION_DOCUMENTS

    if not kept.issuperset(VERSION_DOCUMENTS):
        await asyncio.to_thread(document_runs.start, idea_id, row.get("description"), skip=kept)


@strawberry.type
class CollaborationQuery:
    @strawberry.field
    async def idea_collaborators(self, info: strawberry.Info, idea_id: str) -> list["Collaborator"]:
        """Get all collaborators for an idea including the owner"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        try:
            collaborators_data = await service.collaborators_for_viewer(idea_id, user_id)
        except PermissionError as exc:
            raise Exception(str(exc)) from None

        result = []
        for c in collaborators_data:
            invited_at = None
            accepted_at = None
            if c.get("invited_at"):
                invited_at = (
                    datetime.fromisoformat(c["invited_at"].replace("Z", "+00:00"))
                    if isinstance(c["invited_at"], str)
                    else c["invited_at"]
                )
            if c.get("accepted_at"):
                accepted_at = (
                    datetime.fromisoformat(c["accepted_at"].replace("Z", "+00:00"))
                    if isinstance(c["accepted_at"], str)
                    else c["accepted_at"]
                )

            result.append(
                Collaborator(
                    collaborator_id=c.get("collaborator_id"),
                    idea_id=c["idea_id"],
                    user_id=c["user_id"],
                    role=c["role"],
                    status=c.get("status", "accepted"),
                    user_email=c.get("user_email"),
                    user_name=c.get("user_name"),
                    user_avatar=c.get("user_avatar"),
                    invited_at=invited_at,
                    accepted_at=accepted_at,
                )
            )
        return result

    @strawberry.field
    async def idea_live_presence(
        self, info: strawberry.Info, idea_id: str
    ) -> list["LiveNoteParticipant"]:
        """Who is in the idea's note right now: people editing live in Manifest, plus
        anyone who just changed it through an AI agent, the CLI or another device."""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service
        from app.services.ideas.live_notes import live_notes

        service = create_collaboration_service(info.context["db"])
        if not await service.check_access(idea_id, user_id, "view"):
            raise Exception("You don't have access to this idea")
        return [live_note_participant_from_dict(row) for row in live_notes.presence(idea_id)]

    @strawberry.field
    async def my_shared_ideas(self, info: strawberry.Info) -> list["SharedIdea"]:
        """Get ideas shared with the current user"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        shared_data = await service.get_shared_ideas(user_id)

        result = []
        for idea in shared_data:
            result.append(
                SharedIdea(
                    idea_id=idea["idea_id"],
                    title=idea.get("title") or "Untitled Idea",
                    description=idea.get("description"),
                    user_role=idea["user_role"],
                    created_at=(
                        datetime.fromisoformat(idea["created_at"].replace("Z", "+00:00"))
                        if isinstance(idea["created_at"], str)
                        else idea["created_at"]
                    ),
                )
            )
        return result

    @strawberry.field
    async def my_collaboration_invitations(
        self, info: strawberry.Info
    ) -> list["CollaborationInvitation"]:
        """Get pending collaboration invitations for the current user"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        invitations_data = await service.get_pending_invitations(user_id)

        result = []
        for inv in invitations_data:
            invited_at = None
            if inv.get("invited_at"):
                invited_at = (
                    datetime.fromisoformat(inv["invited_at"].replace("Z", "+00:00"))
                    if isinstance(inv["invited_at"], str)
                    else inv["invited_at"]
                )

            result.append(
                CollaborationInvitation(
                    collaborator_id=inv["collaborator_id"],
                    idea_id=inv["idea_id"],
                    role=inv["role"],
                    status=inv["status"],
                    idea_title=inv.get("idea_title"),
                    idea_description=inv.get("idea_description"),
                    inviter_name=inv.get("inviter_name"),
                    invited_at=invited_at,
                )
            )
        return result

    @strawberry.field
    async def idea_deck_share(self, info: strawberry.Info, idea_id: str) -> "IdeaDeckShare":
        """The idea as a pitch deck, and its share link if the owner turned one on."""
        user_id = get_current_user_id(info.context["request"])
        return IdeaDeckShare(**await DeckShareService(info.context["db"]).get(idea_id, user_id))

    @strawberry.field
    async def idea_deck_file(
        self,
        info: strawberry.Info,
        idea_id: str,
        format: Annotated[str, strawberry.argument(description="pdf or pptx (PowerPoint)")] = "pdf",
    ) -> "IdeaDeckFile":
        """The idea's pitch deck as a PDF or PowerPoint file: a download link good for 10 minutes."""
        user_id = get_current_user_id(info.context["request"])
        service = DeckShareService(info.context["db"])
        return IdeaDeckFile(**await service.file_link(idea_id, user_id, format))

    @strawberry.field
    def shared_deck(self, info: strawberry.Info, token: str) -> Optional["SharedDeck"]:
        """The slides behind a deck link. No account needed; null when the link is off."""
        deck = DeckShareService(info.context["db"]).open(token)
        return SharedDeck(**deck) if deck else None

    @strawberry.field
    async def idea_versions(self, info: strawberry.Info, idea_id: str) -> list["IdeaVersion"]:
        """Get version history for an idea"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        versions_data = await service.get_versions(idea_id, user_id)

        result = []
        for v in versions_data:
            result.append(
                IdeaVersion(
                    version_id=v["version_id"],
                    idea_id=v["idea_id"],
                    version_number=v["version_number"],
                    title=v.get("title"),
                    description=v.get("description"),
                    created_by=v["created_by"],
                    created_at=(
                        datetime.fromisoformat(v["created_at"].replace("Z", "+00:00"))
                        if isinstance(v["created_at"], str)
                        else v["created_at"]
                    ),
                    change_summary=v.get("change_summary"),
                    creator_name=v.get("creator_name"),
                    creator_avatar=v.get("creator_avatar"),
                    version_kind=v.get("version_kind") or VERSION_KIND_MANUAL,
                )
            )
        return result

    @strawberry.field
    async def check_idea_access(self, info: strawberry.Info, idea_id: str) -> "AccessCheckResult":
        """Check if current user has access to an idea and get their role"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        owner = await service.get_idea_owner(idea_id)
        if user_id == owner:
            return AccessCheckResult(has_access=True, role="owner")

        role = await service.get_user_role(idea_id, user_id)
        return AccessCheckResult(has_access=role is not None, role=role)


@strawberry.type
class CollaborationMutation:
    @strawberry.mutation
    async def invite_collaborator(
        self, info: strawberry.Info, input: "InviteCollaboratorInput"
    ) -> "InviteResult":
        """Invite a user to collaborate on an idea"""
        user_id = _require_full_account(info.context["db"], info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        try:
            await service.invite_collaborator(
                idea_id=input.idea_id,
                inviter_id=user_id,
                invitee_email=input.email,
                role=input.role,
            )
            return InviteResult(success=True, message=f"Invitation sent to {input.email}")
        except ValueError as e:
            return InviteResult(success=False, message=str(e))
        except PermissionError as e:
            return InviteResult(success=False, message=str(e))
        except Exception as e:
            return InviteResult(success=False, message=f"Failed to send invitation: {str(e)}")

    @strawberry.mutation
    async def respond_to_invitation(
        self, info: strawberry.Info, idea_id: str, accept: bool
    ) -> bool:
        """Accept or decline a collaboration invitation"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        await service.respond_to_invitation(idea_id, user_id, accept)
        return True

    @strawberry.mutation
    async def update_collaborator_role(
        self, info: strawberry.Info, idea_id: str, target_user_id: str, new_role: str
    ) -> bool:
        """Update a collaborator's role"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        await service.update_collaborator_role(idea_id, user_id, target_user_id, new_role)
        return True

    @strawberry.mutation
    async def remove_collaborator(
        self, info: strawberry.Info, idea_id: str, target_user_id: str
    ) -> bool:
        """Remove a collaborator from an idea"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        return await service.remove_collaborator(idea_id, user_id, target_user_id)

    @strawberry.mutation
    async def share_idea_deck(self, info: strawberry.Info, idea_id: str) -> "IdeaDeckShare":
        """Turn on the link to an idea's pitch deck, or update the slides it shows. Anyone with
        the link can see those slides without an account; the note stays private."""
        user_id = _require_full_account(info.context["db"], info.context["request"])
        return IdeaDeckShare(**await DeckShareService(info.context["db"]).share(idea_id, user_id))

    @strawberry.mutation
    async def stop_sharing_idea_deck(self, info: strawberry.Info, idea_id: str) -> "IdeaDeckShare":
        """Turn off the link to an idea's pitch deck. The old link stops working for good."""
        user_id = _require_full_account(info.context["db"], info.context["request"])
        return IdeaDeckShare(**await DeckShareService(info.context["db"]).stop(idea_id, user_id))

    @strawberry.mutation
    async def create_idea_version(
        self, info: strawberry.Info, idea_id: str, change_summary: str | None = None
    ) -> "IdeaVersion":
        """Create a new version snapshot of an idea"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        version_data = await service.create_version(
            idea_id, user_id, change_summary, version_kind=VERSION_KIND_MANUAL
        )

        return IdeaVersion(
            version_id=version_data["version_id"],
            idea_id=version_data["idea_id"],
            version_number=version_data["version_number"],
            title=version_data.get("title"),
            description=version_data.get("description"),
            created_by=version_data["created_by"],
            created_at=(
                datetime.fromisoformat(version_data["created_at"].replace("Z", "+00:00"))
                if isinstance(version_data["created_at"], str)
                else version_data["created_at"]
            ),
            change_summary=version_data.get("change_summary"),
            version_kind=version_data.get("version_kind") or VERSION_KIND_MANUAL,
        )

    @strawberry.mutation
    async def restore_idea_version(
        self, info: strawberry.Info, idea_id: str, version_id: str
    ) -> bool:
        """Restore an idea to a previous version"""
        user_id = get_current_user_id(info.context["request"])
        from app.services.ideas.collaboration import create_collaboration_service

        service = create_collaboration_service(info.context["db"])

        kept = await service.restore_version(idea_id, version_id, user_id)
        await after_restore(info.context["db"], info.context["request"], idea_id, user_id, kept)
        return True
