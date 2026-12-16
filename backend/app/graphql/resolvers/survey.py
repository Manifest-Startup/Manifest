"""GraphQL resolvers for the survey and the contact form."""

import json
import uuid
from datetime import datetime

import strawberry
from app.auth.current_user import (
    get_current_user_id,
    get_current_user_id_optional,
)
from app.graphql.types.survey import (
    ContactFormInput,
    FeedbackCandidate,
    FeedbackReport,
    ReportFeedbackInput,
    SubmitSurveyInput,
    SurveyInsights,
    _build_survey_insights,
)
from app.services.operations.survey_ops import survey_ops_service
from app.services.operations.user_feedback import FeedbackError, user_feedback_service
from app.utils.logger import logger


@strawberry.type
class SurveyQuery:
    @strawberry.field
    async def survey_insights(self, info: strawberry.Info, window_days: int = 90) -> SurveyInsights:
        """Admins only: aggregated survey results (research and product feedback) over the last windowDays days."""
        get_current_user_id(info.context["request"])
        summary = survey_ops_service.get_summary(info.context["db"], window_days=window_days)
        return _build_survey_insights(summary)


@strawberry.type
class SurveyMutation:
    @strawberry.mutation
    async def submit_contact_form(self, info: strawberry.Info, input: ContactFormInput) -> bool:
        """Send a message to the Manifest team (up to 5 an hour)."""
        from app.security.rate_limit_policies import client_ip
        from app.services.operations.contact import ContactError, submit_contact

        try:
            submit_contact(
                info.context["db"],
                first_name=input.first_name,
                last_name=input.last_name,
                email=input.email,
                message=input.message,
                sender_key=client_ip(info.context["request"]),
            )
        except ContactError as exc:
            raise Exception(str(exc)) from None
        return True

    @strawberry.mutation
    async def report_feedback(
        self, info: strawberry.Info, input: ReportFeedbackInput
    ) -> FeedbackReport:
        """File a bug, enhancement, improvement or feedback about Manifest as a GitHub issue in
        Manifest's public repository. Never duplicates: a matching open issue gets this person
        added (counted once) with their words as a comment; partial matches come back as
        possible_duplicates for you to choose from. Tell the person it's posted publicly."""
        user_id = get_current_user_id(info.context["request"])
        try:
            result = await user_feedback_service.report(
                user_id=str(user_id),
                kind=input.kind,
                title=input.title,
                details=input.details,
                source=input.source,
                duplicate_of=input.duplicate_of,
                force_new=input.force_new,
            )
        except FeedbackError as exc:
            raise Exception(str(exc)) from exc
        return FeedbackReport(
            status=result.status,
            message=result.message,
            issue_number=result.issue_number,
            issue_url=result.issue_url,
            issue_title=result.issue_title,
            reporters=result.reporters,
            candidates=[FeedbackCandidate(**c) for c in result.candidates],
        )

    @strawberry.mutation
    async def submit_survey(self, info: strawberry.Info, input: SubmitSurveyInput) -> bool:
        """Persist research (public) or product-feedback (authenticated) survey answers to Postgres."""
        raw_type = (input.survey_type or "").strip().lower()
        if raw_type not in ("research", "product_feedback"):
            raise Exception("Invalid survey type")

        payload = (input.answers_json or "").strip()
        if len(payload) > 120_000:
            raise Exception("Survey answers are too large")

        try:
            answers = json.loads(payload if payload else "{}")
        except json.JSONDecodeError as exc:
            raise Exception("Invalid answers JSON") from exc

        if not isinstance(answers, dict):
            raise Exception("Answers must be a JSON object")

        answers_payload = json.dumps(answers)

        if raw_type == "research":
            if not answers.get("consent_required"):
                raise Exception("You must agree before submitting")
        else:
            user_required = get_current_user_id_optional(info.context["request"])
            if not user_required:
                raise Exception("Sign in to submit product feedback")

        user_id = get_current_user_id_optional(info.context["request"])
        email = (input.contact_email or "").strip() or None

        row = {
            "response_id": str(uuid.uuid4()),
            "survey_type": raw_type,
            "user_id": user_id,
            "contact_email": email,
            "answers": answers_payload,
            "created_at": datetime.utcnow().isoformat(),
        }
        try:
            info.context["db"].table("survey_responses").insert(row).execute()
        except Exception as exc:
            logger.error(
                "[submit_survey] Failed to save survey response (survey_type=%s, user_id=%s): %s",
                raw_type,
                user_id,
                exc,
            )
            raise Exception("Could not save survey response") from exc
        return True
