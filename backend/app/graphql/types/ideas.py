"""GraphQL types and mappers for ideas: list, read, create, update, delete, publish, votes, import and export."""

from datetime import datetime

import strawberry


@strawberry.type
class Idea:
    idea_id: str
    user_id: str
    title: str
    description: str | None
    created_at: datetime
    pitch_deck: str | None = None
    product_requirements_document: str | None = None
    provisional_patent: str | None = None
    business_model_canvas: str | None = None
    similar_ideas: str | None = None
    is_published: bool = False
    required_skills: list[str] = strawberry.field(default_factory=list)
    updated_at: datetime | None = strawberry.field(
        default=None, description="When the idea (note or documents) last changed."
    )


@strawberry.type
class IdeaSummary:
    """Lightweight row for workspace idea lists — avoids serializing large generated documents."""

    idea_id: str
    user_id: str
    title: str
    description: str | None
    has_description: bool = False
    created_at: datetime
    is_published: bool = False
    generated_asset_count: int = 0
    updated_at: datetime | None = None


@strawberry.type
class VoteResult:
    voted: bool
    idea_id: str
    vote_count: int


@strawberry.type
class PublishResult:
    idea_id: str
    is_published: bool


@strawberry.type
class SimilarIdeas:
    similar_ideas: str
    searched: bool = strawberry.field(
        default=True,
        description="False when nothing was searched (no OpenAI key, or the search failed): an "
        "empty similarIdeas then means unknown, not none.",
    )
    note: str | None = strawberry.field(
        default=None, description="Why nothing was searched, and what to do instead."
    )


@strawberry.type(description="One cited result in an idea's landscape.")
class LandscapeItem:
    kind: str = strawberry.field(
        description=(
            "product, research, discussion, concept, idea, funding, company, grant, complaint, "
            "regulation, patent, trial, market, signal or adoption."
        )
    )
    title: str
    source: str = strawberry.field(
        description="Where it came from, e.g. App Store, SEC EDGAR, OpenAlex or Hacker News."
    )
    url: str | None = None
    snippet: str | None = None
    year: int | None = None
    metric: str | None = strawberry.field(
        default=None, description="Ratings, stars, points, citations or the filing type."
    )
    idea_id: str | None = strawberry.field(default=None, description="Set for Manifest ideas.")


@strawberry.type(description="Whether one source answered and how many results it gave.")
class LandscapeSource:
    name: str
    ok: bool
    count: int


@strawberry.type(description="One summary sentence and the numbered sources it rests on.")
class LandscapeSentence:
    text: str
    citations: list[int] = strawberry.field(description="1-based positions in `items`.")
    quote: str | None = strawberry.field(
        default=None, description="The exact words in the first cited source it comes from."
    )


@strawberry.type(description="A paragraph of the summary, led by a short bold phrase.")
class LandscapeParagraph:
    lead: str
    sentences: list[LandscapeSentence]


@strawberry.type(description="Competitors, research and discussion around an idea, with sources.")
class IdeaLandscape:
    query: str = strawberry.field(description="The search that was run.")
    terms: list[str] = strawberry.field(description="Key terms taken from the note.")
    items: list[LandscapeItem]
    sources: list[LandscapeSource]
    ai_available: bool = strawberry.field(
        description="Whether an OpenAI key is set, so the summary is written by AI."
    )
    summary: list[LandscapeParagraph] = strawberry.field(default_factory=list)
    summary_by: str = strawberry.field(
        default="sources",
        description="ai (written with the founder's key) or sources (their own words).",
    )


@strawberry.type
class ExportResult:
    content: str
    format: str
    filename: str


@strawberry.type
class ImportResult:
    imported_count: int
    skipped_count: int
    errors: list[str]
