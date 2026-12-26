"""What an AI call runs on: the person's OpenAI key, or their own agent (no key).

Resolution order for the current request or job:

1. a key pinned explicitly with :func:`use_openai_key` (background jobs);
2. the signed-in user's own key (looked up lazily, only when an AI call
   happens, then cached on the request);
3. no key, or one OpenAI just rejected (:func:`mark_key_rejected`), but ``manifest bridge`` runs on their computer: their own Claude Code or
   Codex answers (:func:`current_agent_user`, ``agent_link``, ADR 0033);
4. the platform key ``OPENAI_API_KEY`` if the operator set one (local dev);
5. none: AI features raise :class:`MissingOpenAIKeyError`, whose message is
   shown to the user.

``AIRequestContextMiddleware`` binds each HTTP request so step 2 works from
anywhere in the call stack, including ``asyncio.to_thread`` workers.
"""

from __future__ import annotations

import contextvars
import hashlib
import os
import threading
import time
from collections.abc import Callable, Generator
from contextlib import contextmanager
from typing import Any

from app.utils.logger import logger

MISSING_KEY_MESSAGE = (
    "Add your OpenAI API key in Account → AI settings to use AI features, or use Claude Code "
    "or Codex on your computer instead: no key needed. Both are in Account → AI settings."
)

_pinned_key: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "manifest_openai_key", default=None
)
_pinned_agent_user: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "manifest_agent_user", default=None
)
_request: contextvars.ContextVar[Any] = contextvars.ContextVar("manifest_ai_request", default=None)
_UNSET = object()


class MissingOpenAIKeyError(RuntimeError):
    def __init__(self) -> None:
        super().__init__(MISSING_KEY_MESSAGE)


class KeyRejectedError(RuntimeError):
    def __init__(self) -> None:
        super().__init__(
            "OpenAI didn't accept your key (401). Check it in Account → AI settings, or use "
            "Claude Code or Codex on your computer instead."
        )


# Keys OpenAI answered 401 for, by hash, and when to try them again.
_REJECTED_SECONDS = 600
_rejected: dict[str, float] = {}


def _key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def mark_key_rejected(key: str) -> None:
    now = time.monotonic()
    for old in [k for k, until in list(_rejected.items()) if until <= now]:
        _rejected.pop(old, None)
    _rejected[_key_hash(key)] = now + _REJECTED_SECONDS
    _accepted.pop(_key_hash(key), None)


def _usable(key: str | None) -> bool:
    return bool(key) and _rejected.get(_key_hash(key), 0) <= time.monotonic()


# Keys OpenAI accepted, by hash, and when to check them again.
_ACCEPTED_SECONDS = 600
_accepted: dict[str, float] = {}


def working_user_key(user_id: str) -> str | None:
    """The person's own key if OpenAI accepts it, else None (none saved, or refused).

    For live voice and ⌘K, which choose between the key and the person's own agent before
    they start: a saved key that OpenAI refuses must not keep the agent from answering. Asks
    OpenAI (a models list, no cost) at most once in ten minutes for a key; trouble reaching
    OpenAI is not a refusal. Blocking: call it from a worker thread.
    """
    from app.services.ai.user_keys import load_user_key

    key = load_user_key(user_id)
    if not key or not _usable(key):
        return None
    now = time.monotonic()
    if _accepted.get(_key_hash(key), 0) > now:
        return key
    from openai import AuthenticationError, OpenAI, OpenAIError

    try:
        with OpenAI(api_key=key, timeout=5.0, max_retries=0) as client:
            client.models.list()
    except AuthenticationError:
        mark_key_rejected(key)
        return None
    except OpenAIError as exc:
        logger.warning("[byok] could not check the key: %s", type(exc).__name__)
        return key
    for old in [k for k, until in list(_accepted.items()) if until <= now]:
        _accepted.pop(old, None)
    _accepted[_key_hash(key)] = now + _ACCEPTED_SECONDS
    return key


def platform_key() -> str | None:
    return (os.getenv("OPENAI_API_KEY") or "").strip() or None


def _user_key_for_request(request: Any) -> str | None:
    cached = getattr(request.state, "openai_key", _UNSET)
    if cached is not _UNSET:
        return cached if isinstance(cached, str) else None
    key = None
    try:
        from app.auth.current_user import get_current_user_id_optional
        from app.services.ai.user_keys import load_user_key

        user_id = get_current_user_id_optional(request)
        if user_id:
            key = load_user_key(str(user_id))
    except Exception as exc:  # never break the request because the key lookup failed
        logger.warning("[byok] user key lookup failed: %s", type(exc).__name__)
    request.state.openai_key = key
    return key


def current_openai_key() -> str | None:
    pinned = _pinned_key.get()
    if pinned:
        return pinned
    request = _request.get()
    if request is not None:
        key = _user_key_for_request(request)
        if key:
            return key
    return platform_key()


def ai_user_id() -> str | None:
    """The person this AI work is for."""
    user_id = _pinned_agent_user.get()
    request = _request.get()
    if not user_id and request is not None:
        from app.auth.current_user import get_current_user_id_optional

        try:
            user_id = get_current_user_id_optional(request)
        except Exception:  # noqa: BLE001 - same as a failed key lookup: carry on without
            return None
    return str(user_id) if user_id else None


def current_agent_user() -> str | None:
    """The person whose own agent should do this AI work: their computer is connected now, and
    they have no key of their own that works. A working key they saved wins (their choice)."""
    from app.services.ai.agent_link import connected_agent

    if _usable(_pinned_key.get()):
        return None
    user_id = ai_user_id()
    if not user_id or not connected_agent(user_id):
        return None
    request = _request.get()
    if (
        not _pinned_agent_user.get()
        and request is not None
        and _usable(_user_key_for_request(request))
    ):
        return None
    return user_id


def ai_available() -> bool:
    """Whether AI work can run for the current person: a key, or their own agent."""
    return current_agent_user() is not None or bool(current_openai_key())


def require_openai_key() -> str:
    key = current_openai_key()
    if not key:
        raise MissingOpenAIKeyError()
    return key


@contextmanager
def use_openai_key(key: str | None) -> Generator[None, None, None]:
    """Pin ``key`` for AI calls made inside the block (e.g. a background job)."""
    token = _pinned_key.set(key)
    try:
        yield
    finally:
        _pinned_key.reset(token)


@contextmanager
def use_agent_of(user_id: str | None) -> Generator[None, None, None]:
    """Let ``user_id``'s own agent do AI calls inside the block when no key is pinned."""
    token = _pinned_agent_user.set(user_id)
    try:
        yield
    finally:
        _pinned_agent_user.reset(token)


def start_thread_with_current_key(target: Callable[..., Any], *args: Any) -> threading.Thread:
    """Start a daemon thread that keeps using the caller's OpenAI key, or their agent.

    Plain threads do not inherit context variables, and the request may be
    finished by the time the thread runs, so the key is resolved now.
    """
    agent_user = ai_user_id()
    key = None if current_agent_user() else current_openai_key()

    def run() -> None:
        with use_openai_key(key), use_agent_of(agent_user):
            target(*args)

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    return thread


class AIRequestContextMiddleware:
    """Pure ASGI middleware: make the current request visible to the AI layer."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return
        from starlette.requests import Request

        token = _request.set(Request(scope, receive))
        try:
            await self.app(scope, receive, send)
        finally:
            _request.reset(token)
