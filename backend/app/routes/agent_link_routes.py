"""The person's own agent as Manifest's model (ADR 0033): what ``manifest bridge`` talks to.

``GET  /api/agent-link/stream``              one JSON line per model call to run
``POST /api/agent-link/jobs/{id}/accept``    "this computer has it"
``POST /api/agent-link/jobs/{id}``           the answer, or why there isn't one

Plumbing for the bridge, so not an agent tool: only a ``manifest login`` (CLI) session in the
Authorization header is accepted, never a browser cookie or another app's token.
"""

from __future__ import annotations

from app.auth.current_user import decode_session_token, require_user_id
from app.services.ai import agent_link
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/agent-link", tags=["agent-link"])


def cli_user(request: Request, user_id: str = Depends(require_user_id)) -> str:
    scheme, _, token = (request.headers.get("authorization") or "").partition(" ")
    claims = decode_session_token(token) if scheme.lower() == "bearer" else None
    # The header's own person, too: a cookie on the same request must not decide who this is.
    if not claims or claims.get("kind") != "cli" or str(claims.get("sub")) != str(user_id):
        raise HTTPException(status_code=403, detail="Run `manifest login` on this computer.")
    return str(user_id)


class JobAnswer(BaseModel):
    text: str = Field(default="", max_length=agent_link.MAX_RESULT_CHARS)
    sources: list[str] = Field(default_factory=list, max_length=200)
    error: str = Field(default="", max_length=2000)


@router.get("/stream")
async def stream(
    user_id: str = Depends(cli_user),
    agent: str = Query(default="Your agent", min_length=1, max_length=60),
) -> StreamingResponse:
    return StreamingResponse(
        agent_link.stream(user_id, agent),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"},
    )


@router.post("/jobs/{job_id}/accept", status_code=204)
def accept(job_id: str, user_id: str = Depends(cli_user)) -> Response:
    if not agent_link.accept(user_id, job_id):
        raise HTTPException(status_code=404, detail="This work is no longer needed.")
    return Response(status_code=204)


@router.post("/jobs/{job_id}", status_code=204)
def answer(job_id: str, body: JobAnswer, user_id: str = Depends(cli_user)) -> Response:
    if not agent_link.complete(
        user_id, job_id, text=body.text, sources=body.sources, error=body.error
    ):
        raise HTTPException(status_code=404, detail="This work is no longer needed.")
    return Response(status_code=204)
