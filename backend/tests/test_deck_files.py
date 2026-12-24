"""The deck as a PDF or PowerPoint file, and its short-lived download link (ADR 0032)."""

import io
from unittest.mock import MagicMock, patch

import pytest
from app.graphql.schema import schema
from app.services.documents.deck_files import build, filename, parse
from app.services.ideas.deck_share import DeckShareService
from pptx import Presentation
from pypdf import PdfReader

from tests.test_deck_share import IDEA, OWNER, db  # noqa: F401

DECK = """# Slide 1: Title Slide

Fills itself in.

# Slide 2: The problem

A **third** is [wasted](https://a.test).

- One
- Two

1. First

| App | Gap |
| --- | --- |
| Chow | |
"""


def _slides(deck, title="Pantry"):
    return list(Presentation(io.BytesIO(build("pptx", title, deck))).slides)


def test_the_cover_shows_the_idea_and_markdown_becomes_real_blocks():
    cover, problem = parse("Pantry", DECK)
    assert (cover.title, cover.cover) == ("Pantry", True)
    assert [b.kind for b in problem.blocks] == ["text", "bullet", "bullet", "number", "table"]
    assert problem.blocks[0].runs == [("A ", False), ("third", True), (" is wasted.", False)]
    assert problem.blocks[-1].rows[1] == [[("Chow", False)], []]


def test_powerpoint_has_real_titles_and_an_editable_table():
    cover, problem = _slides(DECK)
    assert (cover.shapes.title.text, problem.shapes.title.text) == ("Pantry", "The problem")
    table = next(s.table for s in problem.shapes if s.has_table)
    assert table.cell(0, 1).text == "Gap"


def test_a_long_slide_keeps_every_line_on_the_page():
    lines = "\n".join(f"- Point {i}: " + "words that wrap onto more lines " * 4 for i in range(14))
    deck = f"# Slide 1: A\n\n# Slide 2: B\n\n{lines}"
    page = PdfReader(io.BytesIO(build("pdf", "Pantry", deck))).pages[1]
    low = []
    page.extract_text(
        visitor_text=lambda t, cm, tm, *_: low.append(tm[5] + cm[5]) if "Point" in t else None
    )
    assert len(low) == 14 and min(low) > 40


def test_other_scripts_work_in_powerpoint_and_say_so_for_pdf():
    deck = "# Slide 1: पेंट्री 🚀\n\nसब कुछ"
    assert _slides(deck)[0].shapes.title.text.startswith("पेंट्री")
    with pytest.raises(ValueError, match="pptx"):
        build("pdf", "Pantry", deck)
    assert build("pdf", "Pantry", "# Slide 1: Up 🚀 → more").startswith(b"%PDF")


def test_unknown_formats_are_refused():
    with pytest.raises(ValueError, match="pdf or pptx"):
        build("exe", "Pantry", DECK)
    assert filename('Pantry "v2"\n', "pdf") == "pantry-v2-pitch-deck.pdf"


@pytest.mark.asyncio
async def test_the_link_opens_only_while_the_person_still_has_access(db):  # noqa: F811
    service = DeckShareService(db)
    link = await service.file_link(IDEA, "viewer", "pptx")
    token = link["url"].rsplit("/", 1)[1]
    name, _, content = await service.file_from_link(token)
    assert name == "pantry-pitch-deck.pptx" and content[:2] == b"PK"

    assert await service.file_from_link(token[:-2] + "xx") is None
    db._store["idea_collaborators"].clear()
    assert await service.file_from_link(token) is None
    with pytest.raises(PermissionError):
        await service.file_link(IDEA, "stranger", "pdf")


@pytest.mark.asyncio
async def test_an_expired_link_is_dead(db, monkeypatch):  # noqa: F811
    monkeypatch.setattr("app.services.ideas.deck_share.FILE_LINK_MINUTES", -1)
    service = DeckShareService(db)
    link = await service.file_link(IDEA, OWNER, "pdf")
    assert await service.file_from_link(link["url"].rsplit("/", 1)[1]) is None


@pytest.mark.asyncio
async def test_the_cli_and_plugin_get_a_working_link_through_graphql(db):  # noqa: F811
    context = {"request": MagicMock(headers={}, cookies={}), "response": MagicMock(), "db": db}
    with (
        patch("app.graphql.schema.get_current_user_id", return_value=OWNER),
        patch("app.graphql.resolvers.collaboration.get_current_user_id", return_value=OWNER),
    ):
        result = await schema.execute(
            'query($i: String!) { ideaDeckFile(ideaId: $i, format: "pptx") { filename url } }',
            variable_values={"i": IDEA},
            context_value=context,
        )
    assert not result.errors, result.errors
    token = result.data["ideaDeckFile"]["url"].rsplit("/", 1)[1]
    assert (await DeckShareService(db).file_from_link(token))[2][:2] == b"PK"
