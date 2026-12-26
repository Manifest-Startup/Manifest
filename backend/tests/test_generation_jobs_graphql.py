"""GraphQL wiring for the Phase 3 generation-job queue: enqueueBackgroundTasks
mutation + generationJob status query (mocked auth, in-memory DB)."""

from unittest.mock import MagicMock, patch

import pytest
from app.db.database import InMemoryDatabaseClient


def _db(**owners):
    db = InMemoryDatabaseClient()
    for idea_id, user_id in owners.items():
        db.table("ideas").insert(
            {"idea_id": idea_id.replace("_", "-"), "user_id": user_id}
        ).execute()
    return db


def _info(db):
    info = MagicMock()
    info.context = {"db": db, "request": MagicMock()}
    return info


@pytest.mark.asyncio
async def test_enqueue_then_poll_status():
    db = _db(idea_1="user-1")
    info = _info(db)
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="user-1"):
        from app.graphql.schema import Mutation, Query

        result = await Mutation().enqueue_background_tasks(
            info, idea_id="idea-1", document_types=["pitch_deck", "prd"]
        )
        assert result.status == "queued"
        assert result.job_id

        job = await Query().generation_job(info, job_id=result.job_id)
        assert job is not None
        assert job.status == "queued"
        assert job.document_types == ["pitch_deck", "prd"]
        assert job.idea_id == "idea-1"


@pytest.mark.asyncio
async def test_enqueue_is_idempotent():
    db = _db(i1="user-1")
    info = _info(db)
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="user-1"):
        from app.graphql.schema import Mutation

        r1 = await Mutation().enqueue_background_tasks(
            info, idea_id="i1", document_types=["prd"], idempotency_key="dedupe-key"
        )
        r2 = await Mutation().enqueue_background_tasks(
            info, idea_id="i1", document_types=["prd"], idempotency_key="dedupe-key"
        )
    assert r1.job_id == r2.job_id


@pytest.mark.asyncio
async def test_generation_job_ownership_enforced():
    db = _db(i1="owner")
    info = _info(db)
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="owner"):
        from app.graphql.schema import Mutation

        created = await Mutation().enqueue_background_tasks(
            info, idea_id="i1", document_types=["prd"]
        )
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="intruder"):
        from app.graphql.schema import Query

        assert await Query().generation_job(info, job_id=created.job_id) is None


@pytest.mark.asyncio
async def test_generation_job_missing_returns_none():
    db = InMemoryDatabaseClient()
    info = _info(db)
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="u"):
        from app.graphql.schema import Query

        assert await Query().generation_job(info, job_id="does-not-exist") is None


@pytest.mark.asyncio
async def test_only_owners_and_editors_can_generate():
    db = _db(i1="owner")
    info = _info(db)
    from app.graphql.schema import Mutation

    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="intruder"):
        for call in (
            lambda: Mutation().enqueue_background_tasks(info, idea_id="i1", document_types=["prd"]),
            lambda: Mutation().run_background_tasks(info, idea_id="i1", description="x"),
            lambda: Mutation().generate_pitch_deck(info, idea_id="i1", description="x"),
            lambda: Mutation().generate_product_requirements_document(
                info, idea_id="i1", description="x"
            ),
            lambda: Mutation().generate_provisional_patent(info, idea_id="i1", description="x"),
        ):
            with pytest.raises(Exception, match="permission"):
                await call()


@pytest.mark.asyncio
async def test_document_generation_says_how_it_is_going_to_people_with_access():
    from app.graphql.schema import Query
    from app.services.ideas import generation_jobs as jobs

    db = _db(i1="owner")
    info = _info(db)
    job = jobs.create_job(
        db, user_id="owner", idea_id="i1", document_types=["pitch_deck"], status="running"
    )
    jobs.update_job(db, job["id"], {"result": {"saved": ["pitch_deck"], "failed": []}})
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="owner"):
        run = await Query().document_generation(info, idea_id="i1")
    assert (run.status, run.saved_documents, run.failed_documents) == ("running", ["pitch_deck"], [])
    with patch("app.graphql.resolvers.documents.get_current_user_id", return_value="intruder"):
        assert await Query().document_generation(info, idea_id="i1") is None
