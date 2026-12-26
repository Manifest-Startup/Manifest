"""A saved OpenAI key that OpenAI refuses never keeps the person's own agent from answering."""

from __future__ import annotations

from typing import Any

import httpx
import openai
import pytest
from app.routes import voice_live_routes
from app.services.ai import credentials, user_keys
from app.services.voice.live import text as text_module
from fastapi import FastAPI
from fastapi.testclient import TestClient

REQUEST = httpx.Request("GET", "https://api.openai.com/v1/models")


def refused(code: str = "invalid_api_key") -> openai.AuthenticationError:
    return openai.AuthenticationError(
        "no", response=httpx.Response(401, request=REQUEST), body={"code": code}
    )


@pytest.fixture
def openai_says(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    state: dict[str, Any] = {"error": None, "checks": 0}

    class Client:
        def __init__(self, **_kw: Any) -> None:
            self.models = self

        def __enter__(self) -> Client:
            return self

        def __exit__(self, *_a: Any) -> None:
            return None

        def list(self) -> None:
            state["checks"] += 1
            if state["error"]:
                raise state["error"]

    monkeypatch.setattr(openai, "OpenAI", Client)
    monkeypatch.setattr(user_keys, "load_user_key", lambda *_a: "sk-saved")
    monkeypatch.setattr(credentials, "_accepted", {})
    monkeypatch.setattr(credentials, "_rejected", {})
    return state


def test_a_good_key_is_checked_once(openai_says: dict[str, Any]) -> None:
    assert credentials.working_user_key("u1") == "sk-saved"
    assert credentials.working_user_key("u1") == "sk-saved"
    assert openai_says["checks"] == 1


def test_a_refused_key_counts_as_no_key(openai_says: dict[str, Any]) -> None:
    openai_says["error"] = refused()
    assert credentials.working_user_key("u1") is None
    assert credentials.working_user_key("u1") is None
    assert openai_says["checks"] == 1


def test_trouble_reaching_openai_is_not_a_refusal(openai_says: dict[str, Any]) -> None:
    openai_says["error"] = openai.APIConnectionError(request=REQUEST)
    assert credentials.working_user_key("u1") == "sk-saved"


def test_a_key_refused_later_is_checked_again(openai_says: dict[str, Any]) -> None:
    credentials.working_user_key("u1")
    credentials.mark_key_rejected("sk-saved")
    assert credentials.working_user_key("u1") is None


def ask(monkeypatch: pytest.MonkeyPatch) -> Any:
    app = FastAPI()
    app.include_router(voice_live_routes.router)
    app.dependency_overrides[voice_live_routes.require_user_id] = lambda: "u1"
    monkeypatch.setattr(voice_live_routes, "_first_name", lambda _user: None)
    return TestClient(app).post(
        "/api/voice-agent/ask", json={"question": "hi"}, headers={"authorization": "Bearer t"}
    )


def test_ask_names_the_connected_agent(
    monkeypatch: pytest.MonkeyPatch, openai_says: dict[str, Any]
) -> None:
    openai_says["error"] = refused()
    monkeypatch.setattr(voice_live_routes, "connected_agent", lambda _user: "Claude Code")
    response = ask(monkeypatch)
    assert response.status_code == 402
    assert response.json()["agent"] == "Claude Code"
    assert voice_live_routes.live_status("u1").reason == "no_api_key"


@pytest.mark.parametrize(
    ("error", "written", "use_agent"),
    [
        (refused(), False, "true"),
        (refused(), True, "false"),
        (
            openai.RateLimitError(
                "spent",
                response=httpx.Response(429, request=REQUEST),
                body={"code": "insufficient_quota"},
            ),
            False,
            "true",
        ),
        (RuntimeError("other"), False, "false"),
    ],
)
def test_a_key_that_fails_mid_question_hands_over(
    monkeypatch: pytest.MonkeyPatch,
    openai_says: dict[str, Any],
    error: Exception,
    written: bool,
    use_agent: str,
) -> None:
    async def turn(**_kw: Any) -> Any:
        if written:
            yield {"type": "delta", "text": "He"}
        raise error

    monkeypatch.setattr(text_module, "run_text_turn", turn)
    assert f'"use_agent": {use_agent}' in ask(monkeypatch).text
