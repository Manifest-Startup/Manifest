"""GraphQL resolvers for generated documents (pitch deck, PRD, provisional patent) and generation jobs."""

import asyncio
import threading
import time

import strawberry
from app.auth.current_user import get_current_user_id
from app.graphql.types.documents import (
    DocumentGuide,
    EnqueueJobResult,
    GenerationJob,
    Patent,
    PitchDeckOutput,
    ProductRequirementsDocumentOutput,
    ProvisionalPatentOutput,
    SavedDocument,
    _to_generation_job,
)
from app.services.ai.credentials import MissingOpenAIKeyError, start_thread_with_current_key
from app.services.documents import authored
from app.services.documents.legacy_templates import without_template
from app.services.documents.patents import list_patent_drafts
from app.services.ideas import generation_jobs as job_service
from app.utils.logger import logger


def _generate_documents_for_idea(idea_id: str, description: str):
    """Generate all documents (BMC, pitch deck, PRD, patent) for an idea using AI and save to DB."""
    from app.services.ideas.document_generation import generate_background_tasks

    generate_background_tasks(description, idea_id)


# Latest edit wins: one generation runs per idea at a time, and saves made while it runs
# collapse into a single follow-up run with the newest description. Without this, every
# autosave started its own run and an older description could finish last and overwrite
# the documents with stale content.
#
# Autosave fires every few seconds while someone types, and a run regenerates every
# document with AI. So a run starts at most once per GENERATION_MIN_INTERVAL_SECONDS per
# idea: the first save starts at once (a new idea gets its documents straight away),
# later saves inside the window collapse into one trailing run with the newest text, and
# a description identical to the one last generated starts nothing.
GENERATION_MIN_INTERVAL_SECONDS = 60.0
_generation_lock = threading.Lock()
_pending_generation: dict[str, str] = {}
_running_generation: set[str] = set()
_last_generation_started: dict[str, float] = {}
_last_generated_description: dict[str, str] = {}
_sleep = time.sleep
_clock = time.monotonic


def _drain_generation(idea_id: str) -> None:
    while True:
        with _generation_lock:
            started = _last_generation_started.get(idea_id)
            wait = 0.0 if started is None else started + GENERATION_MIN_INTERVAL_SECONDS - _clock()
            if wait <= 0:
                description = _pending_generation.pop(idea_id, None)
                if description is None or description == _last_generated_description.get(idea_id):
                    _running_generation.discard(idea_id)
                    return
                if len(_last_generation_started) > 10_000:
                    _last_generation_started.clear()
                    _last_generated_description.clear()
                _last_generation_started[idea_id] = _clock()
                _last_generated_description[idea_id] = description
        if wait > 0:
            _sleep(wait)
            continue
        try:
            _generate_documents_for_idea(idea_id, description)
        except Exception as exc:  # noqa: BLE001 — keep draining newer edits
            logger.error(f"[documents] generation failed for idea {idea_id}: {exc}")
            with _generation_lock:  # let the next save retry the same text
                _last_generated_description.pop(idea_id, None)


def _start_background_generation(idea_id: str, description: str | None) -> bool:
    """Regenerate an idea's documents in the background when a description is present.

    Throttled per idea (see ``GENERATION_MIN_INTERVAL_SECONDS``); call it from a worker
    thread, since starting a run looks up the person's OpenAI key.
    """
    if not description or not description.strip():
        return False

    with _generation_lock:
        if idea_id not in _running_generation and description == _last_generated_description.get(
            idea_id
        ):
            return False  # nothing changed since the last run
        _pending_generation[idea_id] = description
        if idea_id in _running_generation:
            return True
        _running_generation.add(idea_id)
    try:
        start_thread_with_current_key(_drain_generation, idea_id)
    except Exception:
        with _generation_lock:
            _running_generation.discard(idea_id)
            _pending_generation.pop(idea_id, None)
        raise
    return True


def _ai_manager(description: str):
    """A per-call manager (no shared idea state); raises when there is no OpenAI key, so the
    app asks for one instead of saving a template that was never drafted for this idea."""
    from app.managers.manifest_manager import ManifestManager

    manifest_manager = ManifestManager.for_idea(description)
    if not manifest_manager.ai_layer.is_available():
        raise MissingOpenAIKeyError()
    return manifest_manager


def _get_pitch_deck(description: str) -> str:
    return _ai_manager(description).generate_pitch_deck()


def _get_product_requirements_document(description: str) -> str:
    return _ai_manager(description).generate_product_requirements_document()


def _get_provisional_patent(description: str) -> str:
    from app.services.documents.provisional_patent import ProvisionalPatent

    return ProvisionalPatent(_ai_manager(description)).generate()


def _update_idea_generated_field(
    db, idea_id: str, user_id: str | None, field_name: str, value: str
) -> None:
    if not user_id:
        return

    (
        db.table("ideas")
        .update({field_name: value})
        .eq("idea_id", idea_id)
        .eq("user_id", user_id)
        .execute()
    )
    from app.services.ideas.list_metadata import refresh_idea_list_metadata

    refresh_idea_list_metadata(db, idea_id, user_id)


async def _require_idea_editor(info: strawberry.Info, idea_id: str) -> str:
    """The caller must own or edit the idea; returns their user id."""
    from app.services.ideas.collaboration import create_collaboration_service

    user_id = str(get_current_user_id(info.context["request"]))
    if not await create_collaboration_service(info.context["db"]).check_access(
        idea_id, user_id, "edit"
    ):
        raise Exception("Idea not found or you don't have permission to edit it")
    return user_id


@strawberry.type
class DocumentsQuery:
    @strawberry.field
    async def document_guide(self, info: strawberry.Info, document_type: str) -> DocumentGuide:
        """Manifest's own instructions for writing a document yourself (business_model_canvas,
        pitch_deck, product_requirements_document, provisional_patent, similar_ideas). Use it when
        the person has no OpenAI key: write the document following it, then save_idea_document."""
        get_current_user_id(info.context["request"])
        try:
            return DocumentGuide(**authored.guide(document_type))
        except authored.DocumentError as exc:
            raise Exception(str(exc)) from exc

    @strawberry.field
    async def generation_job(self, info: strawberry.Info, job_id: str) -> GenerationJob | None:
        """Status of a document-generation job from ``enqueueBackgroundTasks``: queued, running,
        completed or failed. Poll every 10-20 seconds until it finishes.

        Only the job's owner can read it; returns null for a missing or
        not-owned job.
        """
        user_id = get_current_user_id(info.context["request"])
        job = job_service.get_job(info.context["db"], job_id)
        if not job:
            return None
        owner = job.get("user_id")
        if owner and owner != user_id:
            return None
        return _to_generation_job(job)

    @strawberry.field
    async def patents(self, info: strawberry.Info) -> list[Patent]:
        """List your provisional patent drafts: one per idea that has one, newest first."""
        user_id = get_current_user_id(info.context["request"])
        drafts = await asyncio.to_thread(list_patent_drafts, info.context["db"], user_id)
        return [
            Patent(
                patent_id=draft.patent_id,
                title=draft.title,
                description=draft.description,
                created_at=draft.created_at,
            )
            for draft in drafts
        ]

    @strawberry.field
    async def pitch_deck(self, info: strawberry.Info, idea_id: str) -> PitchDeckOutput:
        """Read the pitch deck generated for an idea."""
        user_id = get_current_user_id(info.context["request"])
        result = (
            info.context["db"]
            .table("ideas")
            .select("pitch_deck")
            .eq("idea_id", idea_id)
            .eq("user_id", user_id)
            .single()
            .execute()
        )
        pitch_deck = without_template("pitch_deck", (result.data or {}).get("pitch_deck"))
        if not pitch_deck:
            raise Exception("Pitch deck not found")
        return PitchDeckOutput(pitch_deck=pitch_deck)

    @strawberry.field
    async def product_requirements_document(
        self, info: strawberry.Info, idea_id: str
    ) -> ProductRequirementsDocumentOutput:
        """Read the product requirements document (PRD) generated for an idea."""
        user_id = get_current_user_id(info.context["request"])
        result = (
            info.context["db"]
            .table("ideas")
            .select("product_requirements_document")
            .eq("idea_id", idea_id)
            .eq("user_id", user_id)
            .single()
            .execute()
        )
        prd = without_template(
            "product_requirements_document",
            (result.data or {}).get("product_requirements_document"),
        )
        if not prd:
            raise Exception("Product requirements document not found")
        return ProductRequirementsDocumentOutput(product_requirements_document=prd)

    @strawberry.field
    async def provisional_patent(
        self, info: strawberry.Info, idea_id: str
    ) -> ProvisionalPatentOutput:
        # Try to get patent data from intellectual_properties table
        """Read the provisional patent draft generated for an idea."""
        user_id = get_current_user_id(info.context["request"])

        coversheet_pdf = None
        specification_pdf = None
        provisional_patent_text = None

        # First, try to get from intellectual_properties table (for PDFs)
        try:
            ip_response = (
                info.context["db"]
                .table("intellectual_properties")
                .select("*")
                .eq("idea_id", idea_id)
                .eq("user_id", user_id)
                .single()
                .execute()
            )

            if ip_response.data:
                # Get PDF URLs from intellectual_properties table
                pdf_url_data = ip_response.data.get("pdf_url")
                if pdf_url_data:
                    import json

                    try:
                        # Try to parse as JSON (new format with both PDFs)
                        pdf_urls = json.loads(pdf_url_data)
                        specification_pdf = pdf_urls.get("specification_pdf")
                        coversheet_pdf = pdf_urls.get("coversheet_pdf")
                    except (json.JSONDecodeError, TypeError):
                        # Fallback: if it's a plain string URL, assume it's the specification
                        specification_pdf = pdf_url_data
        except Exception:
            # If intellectual_properties query fails, continue to try ideas table
            pass

        # Also try to get text draft from ideas table
        idea_response = (
            info.context["db"]
            .table("ideas")
            .select("provisional_patent")
            .eq("idea_id", idea_id)
            .eq("user_id", user_id)
            .single()
            .execute()
        )
        provisional_patent_text = without_template(
            "provisional_patent", (idea_response.data or {}).get("provisional_patent")
        )

        if not provisional_patent_text and not coversheet_pdf and not specification_pdf:
            raise Exception("Provisional patent draft not found")

        return ProvisionalPatentOutput(
            provisional_patent=provisional_patent_text or "",
            coversheet_pdf=coversheet_pdf,
            specification_pdf=specification_pdf,
        )


@strawberry.type
class DocumentsMutation:
    @strawberry.mutation
    async def save_idea_document(
        self, info: strawberry.Info, idea_id: str, document_type: str, content: str
    ) -> SavedDocument:
        """Save a document you wrote for an idea (Markdown), replacing the current one: the
        canvas, pitch deck, PRD, provisional patent draft or similar ideas. Owners and editors only.
        Snapshot the idea with create_idea_version first if a version already exists."""
        from app.services.ideas.collaboration import CollaborationService

        user_id = str(get_current_user_id(info.context["request"]))
        db = info.context["db"]
        role = await CollaborationService(db).get_user_role(idea_id, user_id)
        if role not in ("owner", "editor"):
            raise Exception("Idea not found or you don't have permission to edit it")
        owner = db.table("ideas").select("user_id").eq("idea_id", idea_id).limit(1).execute()
        owner_id = str((owner.data or [{}])[0].get("user_id") or user_id)
        try:
            kind = await asyncio.to_thread(
                authored.save,
                idea_id=idea_id,
                owner_id=owner_id,
                document_type=document_type,
                content=content,
            )
        except authored.DocumentError as exc:
            raise Exception(str(exc)) from exc
        return SavedDocument(
            idea_id=idea_id,
            document_type=kind.key,
            title=kind.title,
            characters=len(content.strip()),
        )

    @strawberry.mutation
    async def generate_pitch_deck(
        self, info: strawberry.Info, idea_id: str, description: str
    ) -> PitchDeckOutput:
        # Offload the blocking LLM generation to a worker thread so the 10-30s
        # call doesn't stall the event loop. Each call builds its own manager,
        # so concurrent generations no longer queue behind one another.
        """Generate (or regenerate) the pitch deck for an idea. Uses your OpenAI key."""
        await _require_idea_editor(info, idea_id)

        pitch_deck = await asyncio.to_thread(_get_pitch_deck, description)
        idea_row = (
            info.context["db"]
            .table("ideas")
            .select("user_id")
            .eq("idea_id", idea_id)
            .single()
            .execute()
        )
        user_id = idea_row.data["user_id"] if idea_row.data else None
        _update_idea_generated_field(info.context["db"], idea_id, user_id, "pitch_deck", pitch_deck)
        if user_id:
            info.context["db"].table("pitch_decks").upsert(
                {
                    "idea_id": idea_id,
                    "user_id": user_id,
                    "description": pitch_deck,
                },
                on_conflict=["idea_id"],
            ).execute()
        return PitchDeckOutput(pitch_deck=pitch_deck)

    @strawberry.mutation
    async def generate_product_requirements_document(
        self, info: strawberry.Info, idea_id: str, description: str
    ) -> ProductRequirementsDocumentOutput:
        """Generate (or regenerate) the PRD for an idea. Uses your OpenAI key."""
        await _require_idea_editor(info, idea_id)

        prd = await asyncio.to_thread(_get_product_requirements_document, description)
        idea_row = (
            info.context["db"]
            .table("ideas")
            .select("user_id")
            .eq("idea_id", idea_id)
            .single()
            .execute()
        )
        user_id = idea_row.data["user_id"] if idea_row.data else None
        _update_idea_generated_field(
            info.context["db"], idea_id, user_id, "product_requirements_document", prd
        )
        if user_id:
            info.context["db"].table("product_requirements_documents").upsert(
                {
                    "idea_id": idea_id,
                    "user_id": user_id,
                    "description": prd,
                },
                on_conflict=["idea_id"],
            ).execute()
        return ProductRequirementsDocumentOutput(product_requirements_document=prd)

    @strawberry.mutation
    async def generate_provisional_patent(
        self, info: strawberry.Info, idea_id: str, description: str
    ) -> ProvisionalPatentOutput:
        """Draft a provisional patent for an idea. A draft, not legal advice. Uses your OpenAI key."""
        await _require_idea_editor(info, idea_id)

        draft = await asyncio.to_thread(_get_provisional_patent, description)
        idea_row = (
            info.context["db"]
            .table("ideas")
            .select("user_id")
            .eq("idea_id", idea_id)
            .single()
            .execute()
        )
        user_id = idea_row.data["user_id"] if idea_row.data else None
        _update_idea_generated_field(
            info.context["db"], idea_id, user_id, "provisional_patent", draft
        )

        spec_pdf_url = None
        coversheet_pdf_url = None
        try:
            from app.services.ideas.document_generation import generate_patent_pdfs

            spec_pdf_url, coversheet_pdf_url = generate_patent_pdfs(idea_id, user_id, draft)
        except Exception as exc:
            logger.warning(f"[GraphQL] Patent PDF generation failed: {exc}")

        return ProvisionalPatentOutput(
            provisional_patent=draft,
            specification_pdf=spec_pdf_url,
            coversheet_pdf=coversheet_pdf_url,
        )

    @strawberry.mutation
    async def run_background_tasks(
        self, info: strawberry.Info, idea_id: str, description: str
    ) -> bool:
        """Trigger asynchronous background tasks that were previously exposed via REST (POST /api/idea/{idea_id}/background-tasks)."""
        await _require_idea_editor(info, idea_id)
        return _start_background_generation(idea_id, description)

    @strawberry.mutation
    async def enqueue_background_tasks(
        self,
        info: strawberry.Info,
        idea_id: str,
        document_types: list[str],
        idempotency_key: str | None = None,
    ) -> EnqueueJobResult:
        """Generate documents for an idea with the person's own OpenAI key, as a background job
        that returns at once (documentTypes: business_model_canvas, pitch_deck,
        product_requirements_document, provisional_patent). Poll ``generationJob`` for status.
        Check ``myCostPreflight`` first. A repeat with the same ``idempotencyKey`` returns the
        job already in flight instead of starting another.
        """
        user_id = await _require_idea_editor(info, idea_id)
        job = job_service.create_job(
            info.context["db"],
            user_id=user_id,
            idea_id=idea_id,
            document_types=document_types,
            idempotency_key=idempotency_key,
        )
        return EnqueueJobResult(job_id=str(job["id"]), status=str(job["status"]))
