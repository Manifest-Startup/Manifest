"""Documents follow the idea: no key never means a template, old stored templates are hidden,
and canvas sections saved on their own reach the whole canvas the app and the vault show."""

from __future__ import annotations

from contextlib import contextmanager
from unittest.mock import MagicMock, patch

import pytest
from app.db.database import InMemoryDatabaseClient
from app.services.canvas import orchestrator as bmc
from app.services.documents.legacy_templates import (
    TEMPLATE_SIGNATURES,
    is_template,
    without_template,
)
from app.services.ideas import document_generation, vault

COLUMNS = (
    "business_model_canvas",
    "similar_ideas",
    "pitch_deck",
    "product_requirements_document",
    "provisional_patent",
)


@contextmanager
def _patched_manager():
    """Make every ``ManifestManager.for_idea(...)`` return one mock manager."""
    manager = MagicMock()

    def for_idea(description, connected_partners=None):
        manager.set_idea(description)
        manager.set_connected_partners(connected_partners)
        return manager

    with patch("app.managers.manifest_manager.ManifestManager.for_idea", side_effect=for_idea):
        yield manager


def _old_template(column: str) -> str:
    """A stored document as older keyless versions wrote it (signature line included)."""
    return f"# Something generic\n- cohort operators\n{TEMPLATE_SIGNATURES[column]}\n"


def test_old_templates_are_hidden_and_written_documents_are_not():
    for column in COLUMNS:
        assert is_template(column, _old_template(column)), column
        assert without_template(column, _old_template(column)) is None, column
        written = "# Key Partners\n- City water departments"
        assert not is_template(column, written) and without_template(column, written) == written
    assert without_template("pitch_deck", None) is None
    assert without_template("pitch_deck", "  ") is None


@pytest.fixture
def db():
    client = InMemoryDatabaseClient()
    client.table("ideas").insert(
        {
            "idea_id": "idea-1",
            "user_id": "u1",
            "description": "Flood sensors",
            "business_model_canvas": "# Key Partners\n- City water departments",
            "pitch_deck": _old_template("pitch_deck"),
        }
    ).execute()
    with patch.object(document_generation, "create_database_client", return_value=client):
        yield client


def test_keyless_regeneration_writes_no_templates(db):
    saved = {}
    with (
        _patched_manager() as manager,
        patch.object(document_generation, "_get_idea_owner_profile", return_value={"user_id": "u1"}),
        patch.object(
            document_generation, "_update_idea_documents", lambda i, data: saved.update(data)
        ),
        patch.object(document_generation, "_upsert_generated_document") as upsert,
    ):
        manager.ai_layer.is_available.return_value = False
        document_generation.generate_background_tasks("Flood sensors for insurers", "idea-1")

    assert saved == {}
    upsert.assert_not_called()


def test_vault_and_knowledge_graph_never_show_an_old_template():
    idea = {"pitch_deck": _old_template("pitch_deck"), "similar_ideas": "# Rivals\n- Acme"}
    assert vault._document_text(idea, [], "pitch_deck") is None
    assert vault._document_text(idea, [], "similar_ideas") == "# Rivals\n- Acme"


def test_merge_replaces_one_section_in_place():
    canvas = "# Key Partners\n- a\n# Channels\n- b\n# Cost Structure\n- c"
    merged = bmc.merge_section_into_canvas(canvas, "channels", "- newsletters")
    assert merged.index("# Key Partners") < merged.index("- newsletters") < merged.index("# Cost")
    assert "- b" not in merged and "- a" in merged and "- c" in merged


def test_merge_adds_a_missing_section_and_keeps_heading_level():
    assert bmc.merge_section_into_canvas(None, "channels", "- x") == "# Channels\n- x"
    merged = bmc.merge_section_into_canvas("## Key Partners\n- a", "key_partners", "- p")
    assert merged == "## Key Partners\n- p"
    assert bmc.merge_section_into_canvas("# Key Partners\n- a", "channels", "- x").endswith(
        "# Channels\n- x"
    )


def test_a_saved_section_reaches_the_whole_canvas(db):
    bmc.save_user_section(db=db, idea_id="idea-1", section_name="channels", content="- Local news")
    canvas = db.table("ideas").select("business_model_canvas").eq("idea_id", "idea-1").execute()
    text = canvas.data[0]["business_model_canvas"]
    assert "# Key Partners\n- City water departments" in text and "# Channels\n- Local news" in text


def test_an_old_template_canvas_shows_only_sections_saved_on_their_own():
    idea = {"business_model_canvas": _old_template("business_model_canvas")}
    canvas = vault._document_text(
        idea, [{"section_name": "channels", "content": "- Local news"}], "business_model_canvas"
    )
    assert canvas == "## Channels\n- Local news"
    assert vault._document_text(idea, [], "business_model_canvas") is None


def _drafting_manager(manager):
    manager.ai_layer.is_available.return_value = True
    manager.bmc.summary = "# Key Partners\n- Insurers"
    manager.generate_pitch_deck.return_value = "# Slide 1\n- Deck"
    manager.generate_product_requirements_document.return_value = "# PRD"


def _idea(db):
    return db.table("ideas").select("*").eq("idea_id", "idea-1").execute().data[0]


def test_each_document_is_saved_the_moment_it_is_written(db):
    """A restart halfway keeps everything drafted so far."""

    class ServerStopped(BaseException):
        pass

    with _patched_manager() as manager:
        _drafting_manager(manager)
        manager.generate_product_requirements_document.side_effect = ServerStopped
        with pytest.raises(ServerStopped):
            document_generation.generate_background_tasks("Flood sensors", "idea-1")
    idea = _idea(db)
    assert idea["business_model_canvas"].endswith("- Insurers")
    assert idea["pitch_deck"] == "# Slide 1\n- Deck"


def test_a_failed_document_keeps_the_saved_one_and_says_why(db):
    from app.services.ai.agent_link import AgentLinkError

    with _patched_manager() as manager:
        _drafting_manager(manager)
        manager.bmc.summary = None
        manager.bmc.last_error = AgentLinkError("Your computer isn't answering.")
        failed = document_generation.generate_background_tasks(
            "Flood sensors", "idea-1", only=["business_model_canvas", "pitch_deck"]
        )
    assert failed == {"business_model_canvas": "Your computer isn't answering."}
    assert _idea(db)["business_model_canvas"] == "# Key Partners\n- City water departments"
    manager.generate_product_requirements_document.assert_not_called()


def test_versions_of_the_same_note_get_the_documents_too(db):
    for number, text in ((1, "An older note"), (2, "Flood sensors")):
        db.table("idea_versions").insert(
            {
                "version_id": f"v{number}",
                "idea_id": "idea-1",
                "version_number": number,
                "description": text,
                "pitch_deck": None,
            }
        ).execute()
    with _patched_manager() as manager:
        _drafting_manager(manager)
        document_generation.generate_background_tasks(
            "Flood sensors", "idea-1", only=["pitch_deck"]
        )
    decks = {
        v["version_id"]: v["pitch_deck"] for v in db.table("idea_versions").select("*").execute().data
    }
    assert decks == {"v1": None, "v2": "# Slide 1\n- Deck"}


@pytest.mark.parametrize("same_note", [True, False])
def test_restoring_a_version_never_blanks_documents(db, same_note):
    import asyncio

    from app.services.ideas.collaboration import CollaborationService

    db.table("idea_versions").insert(
        {
            "version_id": "v1",
            "idea_id": "idea-1",
            "version_number": 1,
            "title": "Sensors",
            "description": "Flood sensors" if same_note else "An older note",
            "business_model_canvas": None,
            "pitch_deck": "# The version's deck",
        }
    ).execute()
    kept = asyncio.new_event_loop().run_until_complete(
        CollaborationService(db).restore_version("idea-1", "v1", "u1")
    )
    idea = _idea(db)
    assert idea["pitch_deck"] == "# The version's deck"
    assert idea["business_model_canvas"] == "# Key Partners\n- City water departments"
    # The canvas belongs to the note only when the note is the same; otherwise it is redrafted.
    assert kept == {"pitch_deck"} | ({"business_model_canvas"} if same_note else set())
