"""GraphQL types and mappers for generated documents (pitch deck, PRD, provisional patent) and generation jobs."""

from datetime import datetime
from typing import Any

import strawberry


@strawberry.type
class PitchDeckOutput:
    pitch_deck: str


@strawberry.type
class ProductRequirementsDocumentOutput:
    product_requirements_document: str


@strawberry.type
class ProvisionalPatentOutput:
    provisional_patent: str
    coversheet_pdf: str | None = None
    specification_pdf: str | None = None


@strawberry.type
class GenerationJob:
    """Status of an async document-generation job (Phase 3 queue)."""

    id: str
    status: str
    document_types: list[str]
    idea_id: str | None = None
    error_message: str | None = None
    created_at: str | None = None
    updated_at: str | None = None
    saved_documents: list[str] = strawberry.field(
        default_factory=list, description="Documents of this run that are drafted and saved."
    )
    failed_documents: list[str] = strawberry.field(
        default_factory=list, description="Documents that couldn't be drafted; see errorMessage."
    )


@strawberry.type
class EnqueueJobResult:
    job_id: str
    status: str


def _text(value: Any) -> str | None:
    return value.isoformat() if isinstance(value, datetime) else str(value) if value else None


def _to_generation_job(job: dict[str, Any]) -> GenerationJob:
    result = job.get("result") if isinstance(job.get("result"), dict) else {}
    return GenerationJob(
        id=str(job.get("id") or ""),
        status=str(job.get("status") or ""),
        document_types=list(job.get("document_types") or []),
        idea_id=_text(job.get("idea_id")),
        error_message=job.get("error_message"),
        created_at=_text(job.get("created_at")),
        updated_at=_text(job.get("updated_at")),
        saved_documents=list(result.get("saved") or []),
        failed_documents=list(result.get("failed") or []),
    )


@strawberry.type
class Patent:
    patent_id: str
    title: str
    description: str | None
    created_at: datetime


@strawberry.type
class DocumentGuide:
    """Manifest's own instructions for a document, for the person's AI agent to follow."""

    document_type: str
    title: str
    system: str
    instructions: str
    save_with: str


@strawberry.type
class SavedDocument:
    idea_id: str
    document_type: str
    title: str
    characters: int
