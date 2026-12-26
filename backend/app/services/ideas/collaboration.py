"""
Collaboration Service
Handles team collaboration, access management (Google Docs-style), and version control for ideas
"""

import asyncio
from datetime import datetime, timedelta
from typing import Any
from uuid import uuid4

from app.services.documents.legacy_templates import without_template
from app.services.ideas.versioning_policy import (
    VERSION_KIND_AUTO,
    VERSION_KIND_MANUAL,
    VERSION_KIND_SYSTEM,
    VERSION_SNAPSHOT_FIELDS,
    auto_version_max_auto_per_idea,
    auto_version_min_interval_seconds,
    compute_content_hash,
    compute_content_hash_from_version_row,
)
from app.utils.logger import logger

VERSION_DOCUMENTS = (
    "business_model_canvas",
    "pitch_deck",
    "product_requirements_document",
    "provisional_patent",
)


class CollaborationService:
    """Service for managing idea collaboration, access control, and version history"""

    ROLE_OWNER = "owner"
    ROLE_EDITOR = "editor"
    ROLE_COMMENTER = "commenter"
    ROLE_VIEWER = "viewer"

    ROLE_PERMISSIONS = {
        "owner": {"view", "edit", "comment", "delete", "share", "manage_access"},
        "editor": {"view", "edit", "comment"},
        "commenter": {"view", "comment"},
        "viewer": {"view"},
    }

    def __init__(self, db):
        self.db = db
        self.collaborators_table = "idea_collaborators"
        self.versions_table = "idea_versions"
        self.ideas_table = "ideas"
        # Deprecated: use AUTO_VERSION_MIN_INTERVAL_SECONDS (see idea_versioning_policy).
        self.AUTO_VERSION_INTERVAL_MINUTES = 5

    def _idea_owner(self, idea_id: str) -> str | None:
        try:
            response = (
                self.db.table(self.ideas_table)
                .select("user_id")
                .eq("idea_id", idea_id)
                .single()
                .execute()
            )
            return response.data.get("user_id") if response.data else None
        except Exception as e:
            logger.error(f"[CollaborationService] Error getting idea owner: {e}")
            return None

    async def get_idea_owner(self, idea_id: str) -> str | None:
        """Get the owner user_id of an idea (the query runs off the event loop)."""
        return await asyncio.to_thread(self._idea_owner, idea_id)

    def _access(self, idea_id: str, user_id: str, permission: str) -> bool:
        try:
            if self._idea_owner(idea_id) == user_id:
                return True

            response = (
                self.db.table(self.collaborators_table)
                .select("role, status")
                .eq("idea_id", idea_id)
                .eq("user_id", user_id)
                .single()
                .execute()
            )

            if not response.data or response.data.get("status") != "accepted":
                return False

            role = response.data.get("role", "viewer")
            allowed_permissions = self.ROLE_PERMISSIONS.get(role, set())
            return permission in allowed_permissions

        except Exception as e:
            logger.error(f"[CollaborationService] Error checking access: {e}")
            return False

    async def check_access(self, idea_id: str, user_id: str, permission: str = "view") -> bool:
        """Check if a user has a specific permission on an idea (off the event loop)."""
        return await asyncio.to_thread(self._access, idea_id, user_id, permission)

    async def get_user_role(self, idea_id: str, user_id: str) -> str | None:
        """Get the user's role for an idea"""
        try:
            idea_owner = await self.get_idea_owner(idea_id)
            if idea_owner == user_id:
                return self.ROLE_OWNER

            response = (
                self.db.table(self.collaborators_table)
                .select("role")
                .eq("idea_id", idea_id)
                .eq("user_id", user_id)
                .eq("status", "accepted")
                .single()
                .execute()
            )

            return response.data.get("role") if response.data else None
        except Exception:
            return None

    async def invite_collaborator(
        self, idea_id: str, inviter_id: str, invitee_email: str, role: str = "viewer"
    ) -> dict[str, Any]:
        """Invite a user to collaborate on an idea"""
        if role not in self.ROLE_PERMISSIONS:
            raise ValueError(f"Invalid role: {role}")

        has_access = await self.check_access(idea_id, inviter_id, "share")
        if not has_access:
            raise PermissionError("You don't have permission to share this idea")

        try:
            user_response = (
                self.db.table("users")
                .select("user_id")
                .eq("email", invitee_email)
                .single()
                .execute()
            )

            if not user_response.data:
                raise ValueError("User not found with that email")

            invitee_id = user_response.data["user_id"]

            if invitee_id == inviter_id:
                raise ValueError("You cannot invite yourself")

            idea_owner = await self.get_idea_owner(idea_id)
            if invitee_id == idea_owner:
                raise ValueError("Cannot change the owner's access")

            collaborator_data = {
                "collaborator_id": str(uuid4()),
                "idea_id": idea_id,
                "user_id": invitee_id,
                "role": role,
                "invited_by": inviter_id,
                "invited_at": datetime.utcnow().isoformat(),
                "status": "pending",
            }

            response = (
                self.db.table(self.collaborators_table)
                .upsert(collaborator_data, on_conflict="idea_id,user_id")
                .execute()
            )

            if response.data:
                logger.info(
                    f"[CollaborationService] Invited {invitee_email} to idea {idea_id} as {role}"
                )
                return response.data
            raise Exception("Failed to invite collaborator")

        except Exception as e:
            logger.error(f"[CollaborationService] Error inviting collaborator: {e}")
            raise

    async def respond_to_invitation(
        self, idea_id: str, user_id: str, accept: bool
    ) -> dict[str, Any]:
        """Accept or decline a collaboration invitation"""
        try:
            status = "accepted" if accept else "declined"
            update_data = {
                "status": status,
                "accepted_at": datetime.utcnow().isoformat() if accept else None,
            }

            response = (
                self.db.table(self.collaborators_table)
                .update(update_data)
                .eq("idea_id", idea_id)
                .eq("user_id", user_id)
                .eq("status", "pending")
                .execute()
            )

            if response.data:
                logger.info(
                    f"[CollaborationService] User {user_id} {status} invitation for idea {idea_id}"
                )
                return response.data
            raise Exception("Invitation not found or already responded")

        except Exception as e:
            logger.error(f"[CollaborationService] Error responding to invitation: {e}")
            raise

    async def update_collaborator_role(
        self, idea_id: str, updater_id: str, target_user_id: str, new_role: str
    ) -> dict[str, Any]:
        """Update a collaborator's role"""
        if new_role not in self.ROLE_PERMISSIONS or new_role == "owner":
            raise ValueError(f"Invalid role: {new_role}")

        has_access = await self.check_access(idea_id, updater_id, "manage_access")
        if not has_access:
            raise PermissionError("You don't have permission to manage access")

        idea_owner = await self.get_idea_owner(idea_id)
        if target_user_id == idea_owner:
            raise ValueError("Cannot change the owner's role")

        try:
            response = (
                self.db.table(self.collaborators_table)
                .update({"role": new_role})
                .eq("idea_id", idea_id)
                .eq("user_id", target_user_id)
                .execute()
            )

            if response.data:
                logger.info(
                    f"[CollaborationService] Updated role for {target_user_id} to {new_role}"
                )
                return response.data
            raise Exception("Collaborator not found")

        except Exception as e:
            logger.error(f"[CollaborationService] Error updating role: {e}")
            raise

    async def remove_collaborator(self, idea_id: str, remover_id: str, target_user_id: str) -> bool:
        """Remove a collaborator from an idea"""
        has_access = await self.check_access(idea_id, remover_id, "manage_access")
        is_self_removal = remover_id == target_user_id

        if not has_access and not is_self_removal:
            raise PermissionError("You don't have permission to remove collaborators")

        idea_owner = await self.get_idea_owner(idea_id)
        if target_user_id == idea_owner:
            raise ValueError("Cannot remove the owner")

        try:
            self.db.table(self.collaborators_table).delete().eq("idea_id", idea_id).eq(
                "user_id", target_user_id
            ).execute()

            logger.info(
                f"[CollaborationService] Removed collaborator {target_user_id} from idea {idea_id}"
            )
            return True

        except Exception as e:
            logger.error(f"[CollaborationService] Error removing collaborator: {e}")
            raise

    def _collaborators(self, idea_id: str, owner_id: str | None = None) -> list[dict[str, Any]]:
        """Owner first, then every collaborator: three queries however many people there are."""
        try:
            idea_owner = owner_id if owner_id is not None else self._idea_owner(idea_id)

            collab_response = (
                self.db.table(self.collaborators_table).select("*").eq("idea_id", idea_id).execute()
            )
            collabs = collab_response.data or []
            if isinstance(collabs, dict):
                collabs = [collabs]

            user_ids = [str(u) for u in [idea_owner, *(c.get("user_id") for c in collabs)] if u]
            users_by_id: dict[str, dict[str, Any]] = {}
            if user_ids:
                users_response = (
                    self.db.table("users")
                    .select("user_id, email, username, first_name, last_name, profile_picture_url")
                    .in_("user_id", sorted(set(user_ids)))
                    .execute()
                )
                rows = users_response.data or []
                if isinstance(rows, dict):
                    rows = [rows]
                users_by_id = {str(u.get("user_id")): u for u in rows if u.get("user_id")}

            collaborators = []
            owner = users_by_id.get(str(idea_owner)) if idea_owner else None
            if owner:
                collaborators.append(
                    {
                        "collaborator_id": None,
                        "idea_id": idea_id,
                        "user_id": owner["user_id"],
                        "role": "owner",
                        "status": "accepted",
                        "user_email": owner.get("email"),
                        "user_name": _full_name(owner)
                        or owner.get("username")
                        or owner.get("email"),
                        "user_avatar": owner.get("profile_picture_url"),
                    }
                )

            for collab in collabs:
                user = users_by_id.get(str(collab.get("user_id"))) or {}
                collaborators.append(
                    {
                        **collab,
                        "user_email": user.get("email"),
                        "user_name": _full_name(user) or user.get("username") or user.get("email"),
                        "user_avatar": user.get("profile_picture_url"),
                    }
                )

            return collaborators

        except Exception as e:
            logger.error(f"[CollaborationService] Error getting collaborators: {e}")
            return []

    async def get_collaborators(
        self, idea_id: str, owner_id: str | None = None
    ) -> list[dict[str, Any]]:
        """Get all collaborators for an idea including the owner (off the event loop).

        Pass ``owner_id`` when the caller already looked the owner up.
        """
        return await asyncio.to_thread(self._collaborators, idea_id, owner_id)

    def _viewer_access(self, idea_id: str, user_id: str) -> tuple[bool, str | None]:
        """(may view, owner id) with the owner looked up once."""
        owner = self._idea_owner(idea_id)
        if owner == user_id:
            return True, owner
        try:
            response = (
                self.db.table(self.collaborators_table)
                .select("role, status")
                .eq("idea_id", idea_id)
                .eq("user_id", user_id)
                .single()
                .execute()
            )
        except Exception as e:
            logger.error(f"[CollaborationService] Error checking access: {e}")
            return False, owner
        data = response.data or {}
        allowed = data.get("status") == "accepted" and "view" in self.ROLE_PERMISSIONS.get(
            data.get("role", "viewer"), set()
        )
        return allowed, owner

    async def collaborators_for_viewer(self, idea_id: str, user_id: str) -> list[dict[str, Any]]:
        """Everyone on an idea, for someone allowed to view it; PermissionError otherwise.

        One owner lookup, one access check, one collaborators read and one batched users
        read, all in a worker thread.
        """

        def run() -> list[dict[str, Any]]:
            allowed, owner = self._viewer_access(idea_id, user_id)
            if not allowed:
                raise PermissionError("You don't have access to view collaborators")
            return self._collaborators(idea_id, owner_id=owner)

        return await asyncio.to_thread(run)

    async def get_shared_ideas(self, user_id: str) -> list[dict[str, Any]]:
        """Get all ideas shared with a user"""
        try:
            response = (
                self.db.table(self.collaborators_table)
                .select("idea_id, role, status")
                .eq("user_id", user_id)
                .eq("status", "accepted")
                .execute()
            )

            if not response.data:
                return []

            shared_ideas = []
            for collab in response.data:
                idea_response = (
                    self.db.table(self.ideas_table)
                    .select("*")
                    .eq("idea_id", collab["idea_id"])
                    .single()
                    .execute()
                )

                if idea_response.data:
                    shared_ideas.append(
                        {
                            **idea_response.data,
                            "user_role": collab["role"],
                        }
                    )

            return shared_ideas

        except Exception as e:
            logger.error(f"[CollaborationService] Error getting shared ideas: {e}")
            return []

    async def get_pending_invitations(self, user_id: str) -> list[dict[str, Any]]:
        """Get pending collaboration invitations for a user"""
        try:
            response = (
                self.db.table(self.collaborators_table)
                .select("*")
                .eq("user_id", user_id)
                .eq("status", "pending")
                .execute()
            )

            if not response.data:
                return []

            invitations = []
            for inv in response.data:
                idea_response = (
                    self.db.table(self.ideas_table)
                    .select("title, description")
                    .eq("idea_id", inv["idea_id"])
                    .single()
                    .execute()
                )

                inviter_response = (
                    self.db.table("users")
                    .select("email, username, first_name, last_name")
                    .eq("user_id", inv["invited_by"])
                    .single()
                    .execute()
                )

                idea = idea_response.data or {}
                inviter = inviter_response.data or {}

                invitations.append(
                    {
                        **inv,
                        "idea_title": idea.get("title"),
                        "idea_description": idea.get("description"),
                        "inviter_name": _full_name(inviter)
                        or inviter.get("username")
                        or inviter.get("email"),
                    }
                )

            return invitations

        except Exception as e:
            logger.error(f"[CollaborationService] Error getting invitations: {e}")
            return []

    async def create_version(
        self,
        idea_id: str,
        user_id: str,
        change_summary: str | None = None,
        *,
        version_kind: str = VERSION_KIND_MANUAL,
        content_hash: str | None = None,
        idea: dict[str, Any] | None = None,
        access_checked: bool = False,
    ) -> dict[str, Any]:
        """Create a new version snapshot of an idea.

        ``access_checked`` skips the edit check the caller has just made; ``idea`` is a
        row the caller already holds, so it is not read again.
        """
        if not access_checked:
            has_access = await self.check_access(idea_id, user_id, "edit")
            idea_owner = await self.get_idea_owner(idea_id)

            if not has_access and user_id != idea_owner:
                raise PermissionError("You don't have permission to create versions")

        return await asyncio.to_thread(
            self._insert_version,
            idea_id,
            user_id,
            change_summary,
            version_kind,
            content_hash,
            idea,
        )

    def _insert_version(
        self,
        idea_id: str,
        user_id: str,
        change_summary: str | None,
        version_kind: str,
        content_hash: str | None,
        idea: dict[str, Any] | None,
    ) -> dict[str, Any]:
        try:
            if not idea:
                idea_response = (
                    self.db.table(self.ideas_table)
                    .select("*")
                    .eq("idea_id", idea_id)
                    .single()
                    .execute()
                )

                if not idea_response.data:
                    raise ValueError("Idea not found")

                idea = idea_response.data
            snapshot_hash = content_hash or compute_content_hash(idea)

            latest_version = (
                self.db.table(self.versions_table)
                .select("version_number")
                .eq("idea_id", idea_id)
                .order("version_number", desc=True)
                .limit(1)
                .execute()
            )

            next_version = 1
            if latest_version.data:
                next_version = latest_version.data[0]["version_number"] + 1

            version_data = {
                "version_id": str(uuid4()),
                "idea_id": idea_id,
                "version_number": next_version,
                "title": idea.get("title"),
                "description": idea.get("description"),
                "business_model_canvas": idea.get("business_model_canvas"),
                "pitch_deck": idea.get("pitch_deck"),
                "product_requirements_document": idea.get("product_requirements_document"),
                "provisional_patent": idea.get("provisional_patent"),
                "created_by": user_id,
                "created_at": datetime.utcnow().isoformat(),
                "change_summary": change_summary or f"Version {next_version}",
                "version_kind": version_kind,
                "content_hash": snapshot_hash,
            }

            response = self.db.table(self.versions_table).insert(version_data).execute()

            if response.data:
                logger.info(
                    f"[CollaborationService] Created version {next_version} for idea {idea_id}"
                )
                out = response.data
                if isinstance(out, list) and len(out) > 0:
                    out = out[0]
                return out
            raise Exception("Failed to create version")

        except Exception as e:
            logger.error(f"[CollaborationService] Error creating version: {e}")
            raise

    async def get_versions(self, idea_id: str, user_id: str) -> list[dict[str, Any]]:
        """Get version history for an idea"""
        has_access = await self.check_access(idea_id, user_id, "view")
        idea_owner = await self.get_idea_owner(idea_id)

        if not has_access and user_id != idea_owner:
            raise PermissionError("You don't have permission to view versions")

        try:
            response = (
                self.db.table(self.versions_table)
                .select("*")
                .eq("idea_id", idea_id)
                .order("version_number", desc=True)
                .execute()
            )

            if not response.data:
                return []

            # One read for all the authors, however long the history is.
            people = (
                self.db.table("users")
                .select("user_id, email, username, first_name, last_name, profile_picture_url")
                .in_("user_id", sorted({str(ver["created_by"]) for ver in response.data}))
                .execute()
            ).data or []
            if isinstance(people, dict):
                people = [people]
            people_by_id = {str(person.get("user_id")): person for person in people}

            versions = []
            for ver in response.data:
                user = people_by_id.get(str(ver["created_by"])) or {}
                versions.append(
                    {
                        **ver,
                        "creator_name": _full_name(user)
                        or user.get("username")
                        or user.get("email"),
                        "creator_avatar": user.get("profile_picture_url"),
                    }
                )

            return versions

        except Exception as e:
            logger.error(f"[CollaborationService] Error getting versions: {e}")
            return []

    def _documents_after_restore(
        self, idea_id: str, version: dict[str, Any]
    ) -> tuple[dict[str, str], frozenset[str]]:
        """The documents a version brings back, and every document that is right afterwards.

        A version is saved before its documents are drafted, so it can lack some: those never
        blank what the idea has now, and the idea's own count when the note is the same.
        """
        carried = {
            column: text
            for column in VERSION_DOCUMENTS
            if (text := without_template(column, version.get(column)))
        }
        rows = self.db.table(self.ideas_table).select("*").eq("idea_id", idea_id).execute().data
        now = rows[0] if isinstance(rows, list) and rows else rows or {}
        same_note = now.get("description") == version.get("description")
        current = {c for c in VERSION_DOCUMENTS if same_note and without_template(c, now.get(c))}
        return carried, frozenset(carried) | current

    async def restore_version(self, idea_id: str, version_id: str, user_id: str) -> frozenset[str]:
        """Restore an idea to a previous version; returns the documents that needn't be drafted."""
        has_access = await self.check_access(idea_id, user_id, "edit")
        idea_owner = await self.get_idea_owner(idea_id)

        if not has_access and user_id != idea_owner:
            raise PermissionError("You don't have permission to restore versions")

        try:
            await self.create_version(
                idea_id,
                user_id,
                "Auto-saved before restore",
                version_kind=VERSION_KIND_SYSTEM,
            )

            version_response = (
                self.db.table(self.versions_table)
                .select("*")
                .eq("version_id", version_id)
                .eq("idea_id", idea_id)
                .single()
                .execute()
            )

            if not version_response.data:
                raise ValueError("Version not found")

            version = version_response.data
            carried, kept = self._documents_after_restore(idea_id, version)

            update_data = {
                "title": version.get("title"),
                "description": version.get("description"),
                **carried,
            }

            response = (
                self.db.table(self.ideas_table).update(update_data).eq("idea_id", idea_id).execute()
            )

            if response.data:
                await self.create_version(
                    idea_id,
                    user_id,
                    f"Restored to version {version.get('version_number')}",
                    version_kind=VERSION_KIND_SYSTEM,
                )
                logger.info(
                    f"[CollaborationService] Restored idea {idea_id} to version {version_id}"
                )
                return kept
            raise Exception("Failed to restore version")

        except Exception as e:
            logger.error(f"[CollaborationService] Error restoring version: {e}")
            raise

    @staticmethod
    def _parse_to_naive_utc(value) -> datetime | None:
        """Parse a datetime value into a naive UTC datetime for safe comparison."""
        if value is None:
            return None
        if isinstance(value, str):
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if hasattr(value, "tzinfo") and value.tzinfo is not None:
            value = value.replace(tzinfo=None)
        return value

    async def _prune_excess_auto_versions(self, idea_id: str) -> int:
        """Delete oldest auto snapshots when a per-idea cap is configured. Returns rows removed."""
        max_keep = auto_version_max_auto_per_idea()
        if max_keep <= 0:
            return 0
        deleted = 0
        try:
            resp = (
                self.db.table(self.versions_table)
                .select("version_id")
                .eq("idea_id", idea_id)
                .eq("version_kind", VERSION_KIND_AUTO)
                .order("created_at", desc=False)
                .execute()
            )
            rows = resp.data or []
            if isinstance(rows, dict):
                rows = [rows]
            excess = len(rows) - max_keep
            if excess <= 0:
                return 0
            for row in rows[:excess]:
                vid = row.get("version_id")
                if vid:
                    self.db.table(self.versions_table).delete().eq("version_id", vid).execute()
                    deleted += 1
            if deleted:
                logger.info(
                    f"[CollaborationService] Pruned {deleted} auto version(s) for idea {idea_id}"
                )
        except Exception as e:
            logger.warning(f"[CollaborationService] Auto-version prune skipped: {e}")
        return deleted

    def _auto_version_plan(
        self, idea_id: str, user_id: str, idea: dict[str, Any] | None
    ) -> tuple[dict[str, Any], str, str | None] | None:
        """What this save should do to the history: (idea row, content hash, version to update).

        None means the newest version already holds this content. A version id means the
        newest version is this person's own, still inside its time window, so it follows
        the save. Otherwise a new version starts. The first version after a pause is left
        as it is, so clearing a note right after a big paste can't erase the paste.
        ``idea`` is the row the save just wrote; without it the idea is read.
        """
        rows = (
            self.db.table(self.versions_table)
            .select("version_id,version_number,version_kind,content_hash,created_by,created_at")
            .eq("idea_id", idea_id)
            .order("version_number", desc=True)
            .limit(2)
            .execute()
        ).data or []
        if isinstance(rows, dict):
            rows = [rows]

        if not idea:
            idea = (
                self.db.table(self.ideas_table)
                .select("*")
                .eq("idea_id", idea_id)
                .single()
                .execute()
            ).data
            if not idea:
                return None
        current_hash = compute_content_hash(idea)
        if not rows:
            return idea, current_hash, None

        latest = rows[0]
        latest_hash = latest.get("content_hash")
        if not latest_hash:  # written before versions kept a hash
            old = (
                self.db.table(self.versions_table)
                .select("*")
                .eq("version_id", latest["version_id"])
                .single()
                .execute()
            ).data
            latest_hash = compute_content_hash_from_version_row(old or {})
        if latest_hash == current_hash:
            return None

        started = self._parse_to_naive_utc(latest.get("created_at"))
        before = self._parse_to_naive_utc(rows[1].get("created_at")) if len(rows) > 1 else None
        window = timedelta(seconds=auto_version_min_interval_seconds())
        follows_save = (
            latest.get("version_kind") == VERSION_KIND_AUTO
            and str(latest.get("created_by")) == str(user_id)
            and started is not None
            and before is not None
            and datetime.utcnow() - started < window
            and started - before < 2 * window
        )
        return idea, current_hash, latest["version_id"] if follows_save else None

    def _update_auto_version(
        self, version_id: str, idea: dict[str, Any], content_hash: str
    ) -> dict[str, Any] | None:
        content = {field: idea.get(field) for field in VERSION_SNAPSHOT_FIELDS}
        rows = (
            self.db.table(self.versions_table)
            .update({**content, "content_hash": content_hash})
            .eq("version_id", version_id)
            .execute()
        ).data
        if isinstance(rows, list):
            return rows[0] if rows else None
        return rows

    async def maybe_record_auto_version_after_user_edit(
        self,
        idea_id: str,
        user_id: str,
        *,
        idea: dict[str, Any] | None = None,
        access_checked: bool = False,
    ) -> dict[str, Any] | None:
        """
        After a successful user-driven save (GraphQL/REST), put the saved content in the
        history: in the newest auto version while its time window lasts, else in a new one.

        ``access_checked`` skips the edit check when the caller has just done it;
        ``idea`` is the saved row, so it is not read again.
        """
        if not access_checked:
            has_access = await self.check_access(idea_id, user_id, "edit")
            if not has_access:
                idea_owner = await self.get_idea_owner(idea_id)
                if user_id != idea_owner:
                    return None

        try:
            plan = await asyncio.to_thread(self._auto_version_plan, idea_id, user_id, idea)
            if plan is None:
                return None
            idea, current_hash, version_id = plan
            if version_id:
                return await asyncio.to_thread(
                    self._update_auto_version, version_id, idea, current_hash
                )

            created = await self.create_version(
                idea_id,
                user_id,
                "Auto-saved",
                version_kind=VERSION_KIND_AUTO,
                content_hash=current_hash,
                idea=idea,
                access_checked=True,
            )
            await self._prune_excess_auto_versions(idea_id)
            return created
        except Exception as e:
            logger.warning(f"[CollaborationService] maybe_record_auto_version_after_user_edit: {e}")
            return None

    async def prune_auto_versions_for_idea(self, idea_id: str) -> int:
        """Enforce auto-version cap for one idea (e.g. maintenance). Returns rows deleted."""
        return await self._prune_excess_auto_versions(idea_id)

    async def prune_excess_auto_versions_all_ideas(self) -> int:
        """Run auto-version retention across all ideas (optional cron / script)."""
        total = 0
        try:
            ideas_resp = self.db.table(self.ideas_table).select("idea_id").execute()
            rows = ideas_resp.data or []
            if isinstance(rows, dict):
                rows = [rows]
            for row in rows:
                iid = row.get("idea_id") if isinstance(row, dict) else None
                if iid:
                    total += await self._prune_excess_auto_versions(iid)
        except Exception as e:
            logger.warning(f"[CollaborationService] prune_excess_auto_versions_all_ideas: {e}")
        return total

    async def get_version_diff(
        self, idea_id: str, version_id_a: str, version_id_b: str, user_id: str
    ) -> dict[str, Any]:
        """Get the differences between two versions"""
        has_access = await self.check_access(idea_id, user_id, "view")
        idea_owner = await self.get_idea_owner(idea_id)

        if not has_access and user_id != idea_owner:
            raise PermissionError("You don't have permission to view versions")

        try:
            version_a = (
                self.db.table(self.versions_table)
                .select("*")
                .eq("version_id", version_id_a)
                .single()
                .execute()
            )

            version_b = (
                self.db.table(self.versions_table)
                .select("*")
                .eq("version_id", version_id_b)
                .single()
                .execute()
            )

            if not version_a.data or not version_b.data:
                raise ValueError("One or both versions not found")

            diff = {
                "version_a": version_a.data,
                "version_b": version_b.data,
                "changes": {},
            }

            fields = [
                "title",
                "description",
                "business_model_canvas",
                "pitch_deck",
                "product_requirements_document",
                "provisional_patent",
            ]

            for field in fields:
                val_a = version_a.data.get(field)
                val_b = version_b.data.get(field)
                if val_a != val_b:
                    diff["changes"][field] = {
                        "old": val_a,
                        "new": val_b,
                    }

            return diff

        except Exception as e:
            logger.error(f"[CollaborationService] Error getting version diff: {e}")
            raise


def _full_name(user: dict) -> str:
    """First and last name; never "None None" when the profile has no name yet."""
    return " ".join(part for part in (user.get("first_name"), user.get("last_name")) if part)


def create_collaboration_service(db) -> CollaborationService:
    """Factory function to create a CollaborationService instance"""
    return CollaborationService(db)
