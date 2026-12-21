"""GraphQL resolvers for the idea guide (idea-qualification conversations)."""

import asyncio

import strawberry
from app.auth.current_user import get_current_user_id
from app.graphql.types.qualification import (
    IdeaGuideBrief,
    IdeaQualificationSession,
    _map_qualification_session,
)
from strawberry.scalars import JSON


@strawberry.type
class QualificationQuery:
    @strawberry.field
    async def idea_qualification_session(
        self, info: strawberry.Info, session_id: str
    ) -> IdeaQualificationSession | None:
        """Read one idea-qualification interview: questions, answers and verdict."""
        from app.services.ai import idea_qualification as qs

        user_id = get_current_user_id(info.context["request"])
        row = qs.get_session(db=info.context["db"], session_id=session_id, user_id=user_id)
        if row is None:
            return None
        return _map_qualification_session(row)

    @strawberry.field
    async def my_idea_qualification_sessions(
        self, info: strawberry.Info
    ) -> list[IdeaQualificationSession]:
        """List your idea-qualification interviews."""
        from app.services.ai import idea_qualification as qs

        user_id = get_current_user_id(info.context["request"])
        rows = qs.list_sessions(db=info.context["db"], user_id=user_id)
        return [_map_qualification_session(r) for r in rows]

    @strawberry.field
    async def idea_guide_brief(
        self,
        info: strawberry.Info,
        session_id: str | None = None,
        user_message: str | None = None,
        idea_id: str | None = None,
        initial_idea_text: str | None = None,
    ) -> IdeaGuideBrief:
        """For AI agents: write the idea guide's next message with your own model, no OpenAI
        key needed. To start, pass ideaId (or initialIdeaText); to reply, pass sessionId and the
        founder's userMessage. Follow instructions, write the reply in replyFormat, then send it
        as guideReply to start_idea_qualification or continue_idea_qualification (with the same
        userMessage). Saves nothing."""
        from app.services.ai import idea_qualification as qs

        db = info.context["db"]
        user_id = get_current_user_id(info.context["request"])
        try:
            idea = await qs.editable_idea(db, user_id, idea_id) if idea_id else None
            brief = await asyncio.to_thread(
                qs.guide_brief,
                db,
                user_id,
                session_id=session_id,
                user_message=user_message,
                initial_idea_text=initial_idea_text or "",
                idea=idea,
            )
        except qs.QualificationError as exc:
            raise Exception(str(exc)) from exc
        return IdeaGuideBrief(**brief)


@strawberry.type
class QualificationMutation:
    @strawberry.mutation
    async def start_idea_qualification(
        self,
        info: strawberry.Info,
        initial_idea_text: str | None = None,
        idea_id: str | None = None,
        guide_reply: JSON | None = None,
    ) -> IdeaQualificationSession:
        """Start a conversation with the idea guide, which helps you think an idea through
        (market research, founder fit, honest read). Pass ideaId to tie it to an idea you can
        edit; its title and description are used when initialIdeaText is empty. Returns the
        guide's first message as nextQuestion. AI agents: write that message yourself (see
        idea_guide_brief) and pass it as guideReply; then no OpenAI key is used. Without
        guideReply it uses the person's OpenAI key."""
        from app.services.ai import idea_qualification as qs
        from app.services.ai.layer import shared_ai_layer

        db = info.context["db"]
        user_id = get_current_user_id(info.context["request"])
        if guide_reply is None:
            _enforce_cap(db, user_id)
        try:
            idea = await qs.editable_idea(db, user_id, idea_id) if idea_id else None
            row = await asyncio.to_thread(
                qs.start_session,
                db=db,
                ai_layer=shared_ai_layer(),
                user_id=user_id,
                initial_idea_text=initial_idea_text or "",
                idea=idea,
                guide_reply=guide_reply,
            )
        except qs.QualificationError as exc:
            raise Exception(str(exc)) from exc
        return _map_qualification_session(row)

    @strawberry.mutation
    async def continue_idea_qualification(
        self,
        info: strawberry.Info,
        session_id: str,
        user_message: str,
        guide_reply: JSON | None = None,
    ) -> IdeaQualificationSession:
        """Send the founder's reply to the idea guide; returns its answer as nextQuestion. AI
        agents: write the answer yourself (see idea_guide_brief) and pass it as guideReply; then
        no OpenAI key is used. Without guideReply it uses the person's OpenAI key, and if that
        fails you get an error and nothing is saved."""
        from app.services.ai import idea_qualification as qs
        from app.services.ai.layer import shared_ai_layer

        db = info.context["db"]
        user_id = get_current_user_id(info.context["request"])
        if guide_reply is None:
            _enforce_cap(db, user_id)
        try:
            row = await asyncio.to_thread(
                qs.continue_session,
                db=db,
                ai_layer=shared_ai_layer(),
                session_id=session_id,
                user_id=user_id,
                user_message=user_message,
                guide_reply=guide_reply,
            )
        except qs.QualificationError as exc:
            raise Exception(str(exc)) from exc
        return _map_qualification_session(row)

    @strawberry.mutation
    async def link_idea_qualification(
        self, info: strawberry.Info, session_id: str, idea_id: str
    ) -> IdeaQualificationSession:
        """Tie an idea-guide conversation to an idea you can edit, so its fields, score and
        memories belong to that idea."""
        from app.services.ai import idea_qualification as qs

        db = info.context["db"]
        user_id = get_current_user_id(info.context["request"])
        try:
            idea = await qs.editable_idea(db, user_id, idea_id)
            row = await asyncio.to_thread(
                qs.link_session, db=db, session_id=session_id, user_id=user_id, idea=idea
            )
        except qs.QualificationError as exc:
            raise Exception(str(exc)) from exc
        return _map_qualification_session(row)


def _enforce_cap(db, user_id: str) -> None:
    from app.services.ai import cost_tracking as cost_tracking_service

    try:
        cost_tracking_service.enforce_cap_or_raise(
            db=db, user_id=user_id, agent_kind="qualification"
        )
    except cost_tracking_service.CapBlockedError as exc:
        raise Exception(str(exc)) from exc
