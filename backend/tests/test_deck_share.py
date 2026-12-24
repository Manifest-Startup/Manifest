"""Sharing an idea as a pitch deck by link (ADR 0032)."""

from unittest.mock import MagicMock, patch

import pytest
from app.db.database import InMemoryDatabaseClient
from app.graphql.schema import schema
from app.services.ideas.deck_share import DeckShareService, deck_from_note

IDEA, OWNER = "idea-1", "owner-1"
DECK = "# Slide 1: Pantry\n\nFills itself in.\n\n# Slide 2: Problem\n\n- Food is wasted"


@pytest.fixture
def db():
    db = InMemoryDatabaseClient()
    db._store["ideas"].append(
        {
            "idea_id": IDEA,
            "user_id": OWNER,
            "title": "Pantry",
            "description": "<p>Private note</p>",
            "pitch_deck": DECK,
        }
    )
    for role in ("editor", "viewer"):
        db._store["idea_collaborators"].append(
            {
                "collaborator_id": role,
                "idea_id": IDEA,
                "user_id": role,
                "role": role,
                "status": "accepted",
            }
        )
    return db


def _token(state):
    return state["url"].rsplit("/", 1)[1]


@pytest.mark.asyncio
async def test_a_deck_is_private_until_its_owner_shares_it(db):
    service = DeckShareService(db)
    assert (await service.get(IDEA, OWNER))["url"] is None

    state = await service.share(IDEA, OWNER)
    assert len(_token(state)) >= 32
    assert state["up_to_date"]
    assert service.open(_token(state)) == {"title": "Pantry", "deck": DECK}


@pytest.mark.asyncio
async def test_the_link_shows_the_shared_copy_until_the_owner_updates_it(db):
    service = DeckShareService(db)
    token = _token(await service.share(IDEA, OWNER))
    db._store["ideas"][0]["pitch_deck"] = DECK + "\n\n# Slide 3: Secret plan"

    assert "Secret" not in service.open(token)["deck"]
    assert not (await service.get(IDEA, OWNER))["up_to_date"]

    updated = await service.share(IDEA, OWNER)
    assert _token(updated) == token
    assert "Secret" in service.open(token)["deck"]


@pytest.mark.asyncio
async def test_a_link_that_was_turned_off_never_works_again(db):
    service = DeckShareService(db)
    old = _token(await service.share(IDEA, OWNER))
    assert (await service.stop(IDEA, OWNER))["url"] is None
    assert service.open(old) is None
    assert _token(await service.share(IDEA, OWNER)) != old
    assert service.open(old) is None


@pytest.mark.asyncio
@pytest.mark.parametrize("person", ["editor", "viewer", "stranger"])
async def test_only_the_owner_controls_or_sees_the_link(db, person):
    service = DeckShareService(db)
    await service.share(IDEA, OWNER)
    for action in (service.share, service.stop):
        with pytest.raises(PermissionError):
            await action(IDEA, person)
    if person == "stranger":
        with pytest.raises(PermissionError):
            await service.get(IDEA, person)
    else:
        state = await service.get(IDEA, person)
        assert state["deck"] == DECK
        assert state["url"] is None
        assert not state["can_share"]


@pytest.mark.parametrize("token", ["", "short", "x" * 40, "../../ideas", "%" * 40])
def test_a_wrong_link_opens_nothing(db, token):
    assert DeckShareService(db).open(token) is None


def test_slides_come_from_the_note_when_no_deck_is_written():
    deck = deck_from_note(
        "Pantry",
        "<p>Reads a <strong>receipt</strong>.</p><h2>Who it is for</h2><p>Busy families.</p>"
        "<ul><li><p>Scan</p></li><li><p>Plan with [[note|the list]]</p></li></ul>",
    )
    assert deck == (
        "## Slide 1: Pantry\n\nReads a receipt.\n\n## Slide 2: Who it is for\n\n"
        "Busy families.\n\n- Scan\n- Plan with the list"
    )


def test_a_long_section_continues_on_the_next_slide():
    deck = deck_from_note("Pantry", "<h2>Interviews</h2>" + "<p>Six words are in this one.</p>" * 8)
    assert deck.count(": Interviews") == 2


@pytest.mark.asyncio
async def test_the_public_field_needs_no_account_and_the_others_do(db):
    token = _token(await DeckShareService(db).share(IDEA, OWNER))
    context = {"request": MagicMock(headers={}, cookies={}), "response": MagicMock(), "db": db}
    with (
        patch("app.graphql.schema.get_current_user_id", side_effect=Exception("signed out")),
        patch("app.graphql.schema.get_current_user_id_optional", return_value=None),
    ):
        opened = await schema.execute(
            "query($t: String!) { sharedDeck(token: $t) { title deck } }",
            variable_values={"t": token},
            context_value=context,
        )
        refused = await schema.execute(
            "query($i: String!) { ideaDeckShare(ideaId: $i) { url } }",
            variable_values={"i": IDEA},
            context_value=context,
        )
    assert opened.data == {"sharedDeck": {"title": "Pantry", "deck": DECK}}
    assert refused.errors
