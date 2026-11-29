"""Stage 12 of #102: one ManifestManager per call, no process-wide lock.

The old singleton held the idea description, connected partners and generated
summaries, so every generation had to queue behind one lock. These tests pin
the replacement: managers never share idea state, and concurrent generations
for different ideas run side by side and each get their own idea's result.
"""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import app.managers.manifest_manager as manager_module
from app.managers.manifest_manager import ManifestManager


class _FakeAILayer:
    def is_available(self):
        return True


def test_managers_never_share_idea_state():
    with patch.object(manager_module, "shared_ai_layer", _FakeAILayer):
        first = ManifestManager.for_idea("Idea one", ["Stripe"])
        second = ManifestManager.for_idea("Idea two")

    assert first.idea.description == "Idea one"
    assert second.idea.description == "Idea two"
    assert first.connected_partners == ["Stripe"]
    assert second.connected_partners == []
    second.connected_partners.append("Notion")
    assert first.connected_partners == ["Stripe"]
    assert ManifestManager().connected_partners == []


def test_the_process_wide_singleton_and_its_locks_are_gone():
    import app.graphql.resolvers.shared as resolver_shared
    import app.services.ideas.document_generation as document_generation

    assert not hasattr(manager_module, "manifest_manager")
    assert not hasattr(document_generation, "_manifest_manager_lock")
    assert not hasattr(resolver_shared, "_ai_request_lock")


def test_concurrent_generations_overlap_and_keep_their_own_idea():
    """Two pitch decks at once: both run together and neither sees the other's idea."""
    from app.graphql.resolvers.documents import _get_pitch_deck

    in_flight = 0
    peak = 0
    guard = threading.Lock()

    class SlowPitchDeck:
        def __init__(self, manager):
            self.manager = manager

        def generate(self):
            nonlocal in_flight, peak
            with guard:
                in_flight += 1
                peak = max(peak, in_flight)
            description = self.manager.idea.description
            time.sleep(0.2)  # the LLM call; another request may set its idea meanwhile
            with guard:
                in_flight -= 1
            return f"deck for {description} / {self.manager.idea.description}"

    with (
        patch.object(manager_module, "shared_ai_layer", _FakeAILayer),
        patch.object(manager_module, "PitchDeck", SlowPitchDeck),
    ):
        with ThreadPoolExecutor(max_workers=2) as pool:
            started = time.perf_counter()
            decks = list(pool.map(_get_pitch_deck, ["Idea A", "Idea B"]))
            elapsed = time.perf_counter() - started

    assert decks == ["deck for Idea A / Idea A", "deck for Idea B / Idea B"]
    assert peak == 2  # they ran side by side instead of queueing behind a lock
    assert elapsed < 0.35
