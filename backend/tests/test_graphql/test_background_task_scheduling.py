from unittest.mock import patch

import pytest
from app.graphql.resolvers import documents
from app.graphql.schema import _start_background_generation


def _clear():
    documents._pending_generation.clear()
    documents._running_generation.clear()
    documents._last_generation_started.clear()
    documents._last_generated_description.clear()


class _Clock:
    def __init__(self):
        self.now = 1000.0
        self.slept: list[float] = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    _clear()
    fake = _Clock()
    monkeypatch.setattr(documents, "_clock", fake)
    monkeypatch.setattr(documents, "_sleep", fake.sleep)
    yield fake
    _clear()


def test_start_background_generation_starts_one_thread_with_the_callers_key():
    with patch("app.graphql.resolvers.documents.start_thread_with_current_key") as mock_start:
        result = _start_background_generation("idea-1", "Test idea")

    assert result is True
    # The thread inherits the caller's OpenAI key (BYOK) via start_thread_with_current_key.
    mock_start.assert_called_once_with(documents._drain_generation, "idea-1")
    assert documents._pending_generation == {"idea-1": "Test idea"}


def test_empty_description_starts_nothing():
    with patch("app.graphql.resolvers.documents.start_thread_with_current_key") as mock_start:
        assert _start_background_generation("idea-1", "  ") is False
    mock_start.assert_not_called()


def test_saves_during_a_run_collapse_into_one_run_with_the_newest_text():
    """Autosaves while documents generate must not start parallel runs; the last edit wins."""
    with patch("app.graphql.resolvers.documents.start_thread_with_current_key") as mock_start:
        _start_background_generation("idea-1", "first")
        _start_background_generation("idea-1", "second")
        _start_background_generation("idea-1", "third")
    mock_start.assert_called_once()

    generated = []
    with patch.object(
        documents, "_generate_documents_for_idea", lambda i, d: generated.append((i, d))
    ):
        documents._drain_generation("idea-1")

    assert generated == [("idea-1", "third")]
    assert "idea-1" not in documents._running_generation


def test_an_edit_made_mid_run_gets_its_own_follow_up_run():
    generated = []

    def fake_generate(idea_id, description):
        generated.append(description)
        if description == "first":  # the person keeps typing while this run works
            _start_background_generation(idea_id, "newer")

    with patch("app.graphql.resolvers.documents.start_thread_with_current_key"):
        _start_background_generation("idea-1", "first")
        with patch.object(documents, "_generate_documents_for_idea", fake_generate):
            documents._drain_generation("idea-1")

    assert generated == ["first", "newer"]


def test_autosaves_regenerate_at_most_once_per_interval(clock):
    """Typing autosaves every few seconds; documents regenerate once per window, newest text."""
    generated = []
    starts = 0

    def fake_start(target, idea_id):
        nonlocal starts
        starts += 1

    with (
        patch("app.graphql.resolvers.documents.start_thread_with_current_key", fake_start),
        patch.object(
            documents, "_generate_documents_for_idea", lambda i, d: generated.append((clock.now, d))
        ),
    ):
        _start_background_generation("idea-1", "v1")
        documents._drain_generation("idea-1")  # first save: generates at once
        for n in range(2, 12):  # ten more autosaves, 3 s apart
            clock.now += 3
            _start_background_generation("idea-1", f"v{n}")
        documents._drain_generation("idea-1")

    assert [d for _, d in generated] == ["v1", "v11"]
    assert generated[1][0] - generated[0][0] >= documents.GENERATION_MIN_INTERVAL_SECONDS
    assert starts == 2


def test_an_unchanged_description_starts_nothing():
    generated = []
    with (
        patch("app.graphql.resolvers.documents.start_thread_with_current_key") as start,
        patch.object(documents, "_generate_documents_for_idea", lambda i, d: generated.append(d)),
    ):
        _start_background_generation("idea-1", "same")
        documents._drain_generation("idea-1")
        assert _start_background_generation("idea-1", "same") is False
    assert generated == ["same"]
    start.assert_called_once()


def test_a_failed_run_does_not_block_later_edits():
    def boom(idea_id, description):
        raise RuntimeError("model down")

    with patch("app.graphql.resolvers.documents.start_thread_with_current_key"):
        _start_background_generation("idea-1", "text")
        with patch.object(documents, "_generate_documents_for_idea", boom):
            documents._drain_generation("idea-1")
    with patch("app.graphql.resolvers.documents.start_thread_with_current_key") as again:
        _start_background_generation("idea-1", "more")
    again.assert_called_once()
