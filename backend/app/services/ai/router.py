"""
AIRouter - Unified AI API wrapper backed by OpenAI.

This keeps a single backend interface for chat, JSON-mode responses,
streaming, embeddings, text-to-speech, and web search so web and future
mobile clients all consume the same capability boundary.
"""

import asyncio
import functools
import inspect
import json
import os
import time
from collections.abc import Callable, Generator
from typing import Any

from app.services.ai import agent_link
from app.services.ai.credentials import (
    KeyRejectedError,
    MissingOpenAIKeyError,
    current_agent_user,
    current_openai_key,
    mark_key_rejected,
)
from app.utils.logger import logger
from openai import AsyncOpenAI, OpenAI

_MAX_CACHED_CLIENTS = 64  # one OpenAI client per active customer key
_pending_closes: set[asyncio.Task] = set()  # keeps evicted async clients alive until closed


def _agent_if_key_rejected(method: Callable[..., Any]) -> Callable[..., Any]:
    """When OpenAI rejects the key, ask once more: the person's own agent answers if connected."""

    @functools.wraps(method)
    def call(self: "AIRouter", *args: Any, **kwargs: Any) -> Any:
        try:
            return method(self, *args, **kwargs)
        except KeyRejectedError:
            if self._agent_user() is None:
                raise
            return method(self, *args, **kwargs)

    return call


def _discard_client(client: Any) -> None:
    """Close an evicted client; an async client's close is scheduled on the running loop."""
    try:
        result = client.close()
        if inspect.isawaitable(result):
            try:
                task = asyncio.get_running_loop().create_task(result)
            except RuntimeError:  # no running loop: nothing left to await it
                if inspect.iscoroutine(result):
                    result.close()
                return
            _pending_closes.add(task)
            task.add_done_callback(_pending_closes.discard)
    except Exception as exc:
        logger.debug("[AIRouter] Error while closing OpenAI client: %s", exc)


class AIRouter:
    """
    Unified AI router using the native OpenAI API.

    The class name stays the same to avoid churn across the backend while the
    provider implementation underneath has been simplified to OpenAI only.
    """

    DEFAULT_CHAT_MODEL = "gpt-4o-mini"
    DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small"
    DEFAULT_TRANSCRIBE_MODEL = "gpt-4o-transcribe"
    DEFAULT_TTS_MODEL = "gpt-4o-mini-tts"
    DEFAULT_WEB_SEARCH_MODEL = "gpt-4o-mini-search-preview"

    # Only the steerable GPT-4o TTS models accept the `instructions` field.
    # The low-latency `tts-1` / `tts-1-hd` models reject it with a 400, so we
    # drop instructions for any model outside this set. This keeps the fast
    # path usable as a drop-in latency win (see VOICE_AGENT_TTS_MODEL).
    INSTRUCTION_CAPABLE_TTS_MODELS = frozenset(
        {
            "gpt-4o-mini-tts",
            "gpt-4o-mini-tts-2025-12-15",
            "gpt-4o-mini-tts-2025-03-20",
            "gpt-4o-tts",
        }
    )
    DEFAULT_TTS_INSTRUCTIONS = (
        "Speak in a warm, female-presenting voice with an executive-assistant quality: "
        "polished, courteous, and easy to listen to. "
        "Use a calm, steady pace, clear articulation, natural intonation, and no slang or hype."
    )

    FALLBACK_MODELS = [
        DEFAULT_CHAT_MODEL,
        "gpt-4.1-mini",
    ]

    TRANSCRIBE_FALLBACK_MODELS = [
        DEFAULT_TRANSCRIBE_MODEL,
        "gpt-4o-mini-transcribe",
        "whisper-1",
    ]

    WEB_SEARCH_FALLBACK_MODELS = [
        DEFAULT_WEB_SEARCH_MODEL,
        "gpt-4o-search-preview",
    ]

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        max_retries: int = 3,
        timeout: float = 60.0,
    ):
        """
        Initialize AIRouter with OpenAI credentials.

        Args:
            api_key: Pin a specific OpenAI key; by default the current user's own key is used
            model: Default model to use
            max_retries: Number of retries on failure
            timeout: Request timeout in seconds
        """
        # An explicit key pins this router (tests, scripts). Otherwise the key is
        # resolved per call: the signed-in user's own key, else the platform key.
        self._explicit_key = api_key
        env_model = (os.getenv("AI_MODEL") or "").strip()
        self.model = model or (env_model or self.DEFAULT_CHAT_MODEL)
        self.max_retries = max_retries
        self.timeout = timeout

        self._clients: dict[str, OpenAI] = {}
        self._client: OpenAI | None = None  # injected client (tests, scripts) wins
        # Async clients are bound to the event loop they were made on, so each
        # cached entry remembers its loop and is rebuilt when the loop changes.
        self._async_clients: dict[str, tuple[asyncio.AbstractEventLoop, AsyncOpenAI]] = {}
        self._async_client: AsyncOpenAI | None = None  # injected async client wins

    @property
    def api_key(self) -> str | None:
        return self._explicit_key or current_openai_key()

    @api_key.setter
    def api_key(self, value: str | None) -> None:
        self._explicit_key = value

    def _resolve_key(self) -> str:
        """The key in effect for this call (BYOK via credentials), or MissingOpenAIKeyError."""
        key = self.api_key
        if not key:
            raise MissingOpenAIKeyError()
        return key

    @property
    def client(self) -> OpenAI:
        """OpenAI client for the key in effect (one cached client per key)."""
        if self._client is not None:
            return self._client
        key = self._resolve_key()
        client = self._clients.get(key)
        if client is None:
            if len(self._clients) >= _MAX_CACHED_CLIENTS:
                _discard_client(self._clients.pop(next(iter(self._clients))))
            client = OpenAI(api_key=key, timeout=self.timeout, max_retries=0)
            self._clients[key] = client
        return client

    async def _aresolve_key(self) -> str:
        """:meth:`_resolve_key` off the event loop.

        The first lookup in a request may read the user's saved key from the
        database (then it is cached on the request), so it runs in a thread.
        """
        if self._explicit_key:
            return self._explicit_key
        key = await asyncio.to_thread(lambda: self.api_key)
        if not key:
            raise MissingOpenAIKeyError()
        return key

    def _async_client_for(self, key: str) -> AsyncOpenAI:
        """AsyncOpenAI client for ``key`` (one cached client per key and event loop).

        Call it inside a running event loop. Same timeout and retry settings as
        :attr:`client`; retries and model fallbacks stay in this class.
        """
        if self._async_client is not None:
            return self._async_client
        loop = asyncio.get_running_loop()
        cached = self._async_clients.get(key)
        if cached is not None and cached[0] is loop:
            return cached[1]
        if cached is not None:
            # Made on another (now likely closed) loop: its connections are unusable here.
            self._async_clients.pop(key)
        elif len(self._async_clients) >= _MAX_CACHED_CLIENTS:
            _discard_client(self._async_clients.pop(next(iter(self._async_clients)))[1])
        client = AsyncOpenAI(api_key=key, timeout=self.timeout, max_retries=0)
        self._async_clients[key] = (loop, client)
        return client

    def is_available(self) -> bool:
        """True when AI work can run: the person's own agent, or an OpenAI key."""
        return self._agent_user() is not None or self.has_key()

    def has_key(self) -> bool:
        """True when an OpenAI key can be used: speech and embeddings need one."""
        return bool(self.api_key)

    def _agent_user(self) -> str | None:
        """Whose own agent answers instead of OpenAI (no key; ADR 0033), or None.

        Text and web research only: speech and embeddings need OpenAI, and the async
        methods (⌘K search, which must answer at once) stay on the key.
        """
        if self._explicit_key or self._client is not None:
            return None
        return current_agent_user()

    @_agent_if_key_rejected
    def chat(
        self,
        prompt: str | list[dict[str, str]],
        model: str | None = None,
        system_prompt: str | None = None,
        temperature: float = 0.7,
        max_tokens: int = 2000,
        response_format: dict[str, str] | None = None,
    ) -> str:
        """
        Send a chat completion request.

        Args:
            prompt: User message string or list of messages
            model: Model to use (overrides default)
            system_prompt: Optional system message
            temperature: Creativity (0-1)
            max_tokens: Maximum response length
            response_format: Optional format specification

        Returns:
            AI response text
        """
        agent_user = self._agent_user()
        if agent_user:
            return agent_link.ask_messages(
                agent_user, self._prepare_messages(prompt, system_prompt)
            )["text"]

        if not self.is_available():
            raise MissingOpenAIKeyError()

        messages = self._prepare_messages(prompt, system_prompt)
        last_error: Exception | None = None

        for attempt, current_model in self._attempts(model or self.model, self.FALLBACK_MODELS):
            try:
                payload = self._chat_payload(
                    current_model, messages, temperature, max_tokens, response_format
                )
                logger.info(
                    "[AIRouter] Chat request to %s (attempt %s)", current_model, attempt + 1
                )
                result = self.client.chat.completions.create(**payload)
                return self._chat_text(result, current_model)

            except Exception as exc:
                last_error = exc
                delay = self._retry_delay("Chat", attempt, exc)
                if delay is not None:
                    time.sleep(delay)

        raise self._exhausted("Chat request", last_error)

    def chat_json(
        self,
        prompt: str | list[dict[str, str]],
        model: str | None = None,
        system_prompt: str | None = None,
        temperature: float = 0.3,
    ) -> dict[str, Any]:
        """
        Chat with JSON response format.

        Args:
            prompt: User message or messages
            model: Model to use
            system_prompt: Optional system prompt
            temperature: Creativity level

        Returns:
            Parsed JSON response
        """
        response = self.chat(
            prompt=prompt,
            model=model,
            system_prompt=self._json_system_prompt(system_prompt),
            temperature=temperature,
            response_format={"type": "json_object"},
        )
        return self._parse_json_content(response)

    async def achat(
        self,
        prompt: str | list[dict[str, str]],
        model: str | None = None,
        system_prompt: str | None = None,
        temperature: float = 0.7,
        max_tokens: int = 2000,
        response_format: dict[str, str] | None = None,
    ) -> str:
        """Native async :meth:`chat` on :class:`AsyncOpenAI`.

        Same key resolution, model fallback, retries with backoff, usage tap and
        errors as :meth:`chat`, without a worker thread: the event loop keeps
        serving while the request is in flight, and the usage tap is written in
        the caller's own context, so cost tracking around the awaited call sees it.
        """
        key = await self._aresolve_key()
        messages = self._prepare_messages(prompt, system_prompt)
        last_error: Exception | None = None

        for attempt, current_model in self._attempts(model or self.model, self.FALLBACK_MODELS):
            try:
                payload = self._chat_payload(
                    current_model, messages, temperature, max_tokens, response_format
                )
                logger.info(
                    "[AIRouter] Async chat request to %s (attempt %s)", current_model, attempt + 1
                )
                result = await self._async_client_for(key).chat.completions.create(**payload)
                return self._chat_text(result, current_model)

            except Exception as exc:
                last_error = exc
                delay = self._retry_delay("Chat", attempt, exc)
                if delay is not None:
                    await asyncio.sleep(delay)

        raise self._exhausted("Chat request", last_error)

    async def achat_json(
        self,
        prompt: str | list[dict[str, str]],
        model: str | None = None,
        system_prompt: str | None = None,
        temperature: float = 0.3,
    ) -> dict[str, Any]:
        """Native async :meth:`chat_json` (see :meth:`achat`)."""
        response = await self.achat(
            prompt=prompt,
            model=model,
            system_prompt=self._json_system_prompt(system_prompt),
            temperature=temperature,
            response_format={"type": "json_object"},
        )
        return self._parse_json_content(response)

    def chat_stream(
        self,
        prompt: str | list[dict[str, str]],
        model: str | None = None,
        system_prompt: str | None = None,
        temperature: float = 0.55,
        max_tokens: int = 400,
    ) -> Generator[str, None, None]:
        """
        Stream a chat completion response.

        Args:
            prompt: User message or messages
            model: Model to use
            system_prompt: Optional system prompt
            temperature: Creativity level
            max_tokens: Maximum response length

        Yields:
            Response text chunks
        """
        agent_user = self._agent_user()
        if agent_user:  # whole at once: the agent's answer arrives when it is finished
            yield agent_link.ask_messages(
                agent_user, self._prepare_messages(prompt, system_prompt)
            )["text"]
            return

        if not self.is_available():
            raise MissingOpenAIKeyError()

        messages = self._prepare_messages(prompt, system_prompt)
        last_error: Exception | None = None

        for attempt, current_model in self._attempts(model or self.model, self.FALLBACK_MODELS):
            logger.info(
                "[AIRouter] Stream request to %s (attempt %s, temperature=%s, max_tokens=%s)",
                current_model,
                attempt + 1,
                temperature,
                max_tokens,
            )

            try:
                stream = self.client.chat.completions.create(
                    model=current_model,
                    messages=messages,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    stream=True,
                    stream_options={"include_usage": True},
                )

                for chunk in stream:
                    # The terminal usage chunk has no choices but does carry
                    # `usage` (only when stream_options.include_usage is set).
                    if not chunk.choices:
                        usage = getattr(chunk, "usage", None)
                        if usage is not None:
                            self._record_usage(usage, current_model)
                        continue

                    delta = chunk.choices[0].delta
                    content = self._extract_message_text(getattr(delta, "content", None))
                    if content:
                        yield content
                return
            except Exception as exc:
                last_error = exc
                try:
                    delay = self._retry_delay("Stream", attempt, exc)
                except KeyRejectedError:
                    if self._agent_user() is None:
                        raise
                    yield self.chat(prompt, model, system_prompt, temperature, max_tokens)
                    return
                if delay is not None:
                    time.sleep(delay)

        raise self._exhausted("Streaming chat request", last_error)

    def embed(
        self,
        text: str | list[str],
        model: str | None = None,
    ) -> list[list[float]]:
        """
        Generate embeddings for text.

        Args:
            text: Single string or list of strings to embed
            model: Embedding model to use

        Returns:
            List of embedding vectors
        """
        if not self.has_key():
            raise MissingOpenAIKeyError()

        inputs = [text] if isinstance(text, str) else text
        current_model = model or self.DEFAULT_EMBEDDING_MODEL

        logger.info("[AIRouter] Embedding %s text(s) with %s", len(inputs), current_model)
        result = self.client.embeddings.create(model=current_model, input=inputs)
        embeddings = [item.embedding for item in result.data]

        logger.info("[AIRouter] Generated %s embeddings", len(embeddings))
        return embeddings

    def tts(
        self,
        text: str,
        voice: str = "nova",
        model: str = DEFAULT_TTS_MODEL,
        response_format: str = "mp3",
        instructions: str | None = None,
    ) -> bytes | None:
        """
        Convert text to speech.

        Args:
            text: Text to convert
            voice: Voice to use
            model: TTS model
            response_format: Audio format
            instructions: Optional voice delivery instructions

        Returns:
            Audio bytes or None if failed
        """
        if not self.has_key():
            logger.warning("[AIRouter] TTS unavailable - no API key")
            return None

        if not text or len(text.strip()) == 0:
            logger.warning("[AIRouter] Empty text for TTS")
            return None

        if len(text) > 4096:
            text = text[:4096]
            logger.warning("[AIRouter] TTS text truncated to 4096 chars")

        try:
            logger.info(
                "[AIRouter] TTS request: %s chars, voice=%s, model=%s", len(text), voice, model
            )

            payload: dict[str, Any] = {
                "model": model,
                "voice": voice,
                "input": text,
                "response_format": response_format,
            }

            # `instructions` is only honored by the steerable GPT-4o TTS models.
            # Forwarding it to tts-1/tts-1-hd raises a 400, so skip it there and
            # let the low-latency models run with their native delivery.
            if instructions and model in self.INSTRUCTION_CAPABLE_TTS_MODELS:
                payload["instructions"] = instructions

            response = self.client.audio.speech.create(**payload)
            audio_bytes = response.content

            logger.info("[AIRouter] TTS generated %s bytes", len(audio_bytes))
            return audio_bytes

        except Exception as exc:
            logger.error("[AIRouter] TTS error: %s", exc)
            return None

    def transcribe_audio(
        self,
        audio_bytes: bytes,
        filename: str = "voice-input.webm",
        mime_type: str | None = None,
        model: str | None = None,
        language: str | None = "en",
    ) -> str | None:
        """
        Convert recorded audio into plain text.

        Args:
            audio_bytes: Binary audio payload
            filename: File name sent to the API
            mime_type: Optional content type
            model: Optional transcription model override
            language: Optional BCP-47 language hint

        Returns:
            Transcript text or None if transcription failed
        """
        if not self.has_key():
            logger.warning("[AIRouter] Transcription unavailable - no API key")
            return None

        if not audio_bytes:
            logger.warning("[AIRouter] Empty audio payload for transcription")
            return None

        candidate_models = self._candidate_models(
            model or os.getenv("VOICE_AGENT_TRANSCRIBE_MODEL", self.DEFAULT_TRANSCRIBE_MODEL),
            self.TRANSCRIBE_FALLBACK_MODELS,
        )
        last_error: Exception | None = None

        for attempt in range(max(self.max_retries, 1)):
            current_model = candidate_models[min(attempt, len(candidate_models) - 1)]

            try:
                logger.info(
                    "[AIRouter] Transcription request to %s (attempt %s, %s bytes)",
                    current_model,
                    attempt + 1,
                    len(audio_bytes),
                )
                result = self.client.audio.transcriptions.create(
                    model=current_model,
                    file=(filename, audio_bytes, mime_type or "application/octet-stream"),
                    language=language or "en",
                    response_format="text",
                )

                transcript = str(result).strip()
                if transcript:
                    logger.info("[AIRouter] Transcription completed (%s chars)", len(transcript))
                    return transcript

                raise RuntimeError("OpenAI transcription response was empty.")

            except Exception as exc:
                last_error = exc
                logger.error("[AIRouter] Transcription error (attempt %s): %s", attempt + 1, exc)
                if attempt < max(self.max_retries, 1) - 1:
                    time.sleep(2**attempt)

        logger.error("[AIRouter] Transcription failed after retries: %s", last_error)
        return None

    def _prepare_messages(
        self,
        prompt: str | list[dict[str, str]],
        system_prompt: str | None = None,
    ) -> list[dict[str, str]]:
        """Prepare messages array from various input formats."""
        if isinstance(prompt, str):
            messages: list[dict[str, str]] = []
            if system_prompt:
                messages.append({"role": "system", "content": system_prompt})
            messages.append({"role": "user", "content": prompt})
            return messages

        messages = list(prompt)

        if system_prompt:
            if messages and messages[0].get("role") == "system":
                messages[0]["content"] = system_prompt + "\n\n" + messages[0]["content"]
            else:
                messages.insert(0, {"role": "system", "content": system_prompt})

        return messages

    @staticmethod
    def _agent_web_search(user_id: str, messages: list[dict[str, str]]) -> dict[str, Any]:
        """Web research by the person's own agent, in :meth:`web_search`'s shape."""
        answer = agent_link.ask_messages(user_id, messages, web_search=True)
        return {
            "content": answer["text"],
            "citations": answer["sources"],
            "citation_details": [{"url": url, "title": None} for url in answer["sources"]],
        }

    @_agent_if_key_rejected
    def web_search(
        self,
        query: str,
        model: str | None = None,
        max_tokens: int = 4000,
    ) -> dict[str, Any]:
        """
        Perform a web search using OpenAI's search-preview models.

        Args:
            query: Search query string
            model: Model to use
            max_tokens: Maximum response length

        Returns:
            Dict with 'content' (search results) and 'citations' (sources)
        """
        agent_user = self._agent_user()
        if agent_user:
            return self._agent_web_search(agent_user, self._prepare_messages(query))

        if not self.is_available():
            raise MissingOpenAIKeyError()

        last_error: Exception | None = None
        for attempt, current_model in self._web_search_attempts(model):
            try:
                logger.info(
                    "[AIRouter] Web search request to %s (attempt %s)", current_model, attempt + 1
                )
                result = self.client.chat.completions.create(
                    **self._web_search_payload(current_model, query, max_tokens)
                )
                return self._web_search_result(result)

            except Exception as exc:
                last_error = exc
                delay = self._retry_delay("Web search", attempt, exc)
                if delay is not None:
                    time.sleep(delay)

        raise self._exhausted("Web search", last_error)

    async def aweb_search(
        self,
        query: str,
        model: str | None = None,
        max_tokens: int = 4000,
    ) -> dict[str, Any]:
        """Native async :meth:`web_search` on :class:`AsyncOpenAI` (see :meth:`achat`)."""
        key = await self._aresolve_key()
        last_error: Exception | None = None
        for attempt, current_model in self._web_search_attempts(model):
            try:
                logger.info(
                    "[AIRouter] Async web search request to %s (attempt %s)",
                    current_model,
                    attempt + 1,
                )
                result = await self._async_client_for(key).chat.completions.create(
                    **self._web_search_payload(current_model, query, max_tokens)
                )
                return self._web_search_result(result)

            except Exception as exc:
                last_error = exc
                delay = self._retry_delay("Web search", attempt, exc)
                if delay is not None:
                    await asyncio.sleep(delay)

        raise self._exhausted("Web search", last_error)

    @_agent_if_key_rejected
    def web_search_json(
        self,
        query: str,
        model: str | None = None,
        system_prompt: str | None = None,
        max_tokens: int = 4000,
    ) -> dict[str, Any]:
        """
        Perform a grounded web search and request a JSON response.

        Returns:
            Dict with parsed 'content' plus citation URLs/details.
        """
        agent_user = self._agent_user()
        if agent_user:
            asked = self._prepare_messages(query, self._json_system_prompt(system_prompt))
            found = self._agent_web_search(agent_user, asked)
            return {**found, "content": self._parse_json_content(found["content"])}

        if not self.is_available():
            raise MissingOpenAIKeyError()

        last_error: Exception | None = None
        messages = self._prepare_messages(query, system_prompt)

        for attempt, current_model in self._web_search_attempts(model):
            try:
                logger.info(
                    "[AIRouter] Web search JSON request to %s (attempt %s)",
                    current_model,
                    attempt + 1,
                )
                result = self.client.chat.completions.create(
                    model=current_model,
                    messages=messages,
                    max_tokens=max_tokens,
                    response_format={"type": "json_object"},
                    web_search_options={},
                )

                message = result.choices[0].message
                content = self._extract_message_text(message.content) or message.refusal or ""
                parsed_content = self._parse_json_content(content)
                citation_details = self._extract_url_citations(message.annotations or [])
                citations = [citation["url"] for citation in citation_details]

                logger.info(
                    "[AIRouter] Web search JSON completed (%s citations)",
                    len(citations),
                )

                return {
                    "content": parsed_content,
                    "citations": citations,
                    "citation_details": citation_details,
                }

            except Exception as exc:
                last_error = exc
                delay = self._retry_delay("Web search JSON", attempt, exc)
                if delay is not None:
                    time.sleep(delay)

        raise self._exhausted("Web search JSON", last_error)

    def health_check(self) -> bool:
        """Perform a health check to verify API connectivity."""
        try:
            response = self.chat("Say OK", max_tokens=10)
            return "OK" in response or len(response) > 0
        except Exception as exc:
            logger.error("[AIRouter] Health check failed: %s", exc)
            return False

    def close(self):
        """Close the OpenAI client."""
        if self._client is not None:
            self._clients.setdefault("__injected__", self._client)
            self._client = None
        for client in self._clients.values():
            _discard_client(client)
        self._clients.clear()
        for _loop, async_client in self._async_clients.values():
            _discard_client(async_client)
        self._async_clients.clear()
        self._async_client = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.close()

    # ---- shared by the sync and async paths ---------------------------------

    def _attempts(self, primary: str, fallbacks: list[str]) -> list[tuple[int, str]]:
        """(attempt index, model) for each try; later tries walk down the fallback models."""
        models = self._candidate_models(primary, fallbacks)
        return [
            (attempt, models[min(attempt, len(models) - 1)])
            for attempt in range(max(self.max_retries, 1))
        ]

    def _web_search_attempts(self, model: str | None) -> list[tuple[int, str]]:
        search_model = model or os.getenv("WEB_SEARCH_MODEL", self.DEFAULT_WEB_SEARCH_MODEL)
        return self._attempts(search_model, self.WEB_SEARCH_FALLBACK_MODELS)

    def _retry_delay(self, kind: str, attempt: int, exc: Exception) -> float | None:
        """Log a failed attempt; seconds to wait before the next one, None after the last."""
        logger.error("[AIRouter] %s error (attempt %s): %s", kind, attempt + 1, exc)
        if getattr(exc, "status_code", None) == 401:  # trying the same key again can't help
            if self._client is None and self._async_client is None and self.api_key:
                mark_key_rejected(self.api_key)
            raise KeyRejectedError() from exc
        if attempt < max(self.max_retries, 1) - 1:
            return float(2**attempt)
        return None

    def _exhausted(self, kind: str, last_error: Exception | None) -> RuntimeError:
        return RuntimeError(
            f"{kind} failed after {max(self.max_retries, 1)} attempts: {last_error}"
        )

    @staticmethod
    def _chat_payload(
        model: str,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
        response_format: dict[str, str] | None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if response_format:
            payload["response_format"] = response_format
        return payload

    def _chat_text(self, result: Any, model: str) -> str:
        """Text of a chat completion, recording its usage; raises when it has no text."""
        message = result.choices[0].message
        content = self._extract_message_text(message.content) or message.refusal
        if not content:
            raise RuntimeError("OpenAI chat response did not contain text content.")
        self._record_usage(getattr(result, "usage", None), model)
        logger.info("[AIRouter] Response received (%s chars)", len(content))
        return content

    @staticmethod
    def _json_system_prompt(system_prompt: str | None) -> str:
        json_system = (system_prompt or "").strip()
        if json_system:
            json_system += "\n\n"
        return json_system + "Respond with valid JSON only."

    @staticmethod
    def _web_search_payload(model: str, query: str, max_tokens: int) -> dict[str, Any]:
        return {
            "model": model,
            "messages": [{"role": "user", "content": query}],
            "max_tokens": max_tokens,
            "web_search_options": {},
        }

    def _web_search_result(self, result: Any) -> dict[str, Any]:
        message = result.choices[0].message
        content = self._extract_message_text(message.content) or message.refusal or ""
        citation_details = self._extract_url_citations(message.annotations or [])
        citations = [citation["url"] for citation in citation_details]
        logger.info(
            "[AIRouter] Web search completed (%s chars, %s citations)",
            len(content),
            len(citations),
        )
        return {
            "content": content,
            "citations": citations,
            "citation_details": citation_details,
        }

    def _record_usage(self, usage: Any, model: str) -> None:
        """Log prompt-cache use and hand the call's usage to cost tracking (the usage tap)."""
        self._log_cache_usage(usage, model)
        try:
            from app.services.ai.usage_tap import set_last_usage

            set_last_usage(model, usage)
        except Exception:  # pragma: no cover — the tap must never break a call
            pass

    @staticmethod
    def _log_cache_usage(usage: Any, model: str) -> None:
        """Emit a cache-hit observability line from an OpenAI usage object.

        OpenAI's auto prompt-prefix cache returns `prompt_tokens_details.cached_tokens`
        on every chat completion. Logging it gives us visibility into how
        well the voice agent's shared prompt prefix is working.
        """
        if usage is None:
            return
        try:
            prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
            details = getattr(usage, "prompt_tokens_details", None)
            cached_tokens = 0
            if details is not None:
                cached_tokens = int(getattr(details, "cached_tokens", 0) or 0)
            elif isinstance(usage, dict):
                cached_tokens = int(
                    ((usage.get("prompt_tokens_details") or {}).get("cached_tokens")) or 0
                )
            ratio = (cached_tokens / prompt_tokens) if prompt_tokens else 0.0
            logger.info(
                "[AIRouter] cache: model=%s prompt_tokens=%s cached_tokens=%s ratio=%.2f",
                model,
                prompt_tokens,
                cached_tokens,
                ratio,
            )
        except Exception as exc:
            logger.debug("[AIRouter] cache usage log skipped: %s", exc)

    @staticmethod
    def _candidate_models(primary: str, fallbacks: list[str]) -> list[str]:
        """Return a de-duplicated model preference order."""
        models: list[str] = []
        for candidate in [primary, *fallbacks]:
            if candidate and candidate not in models:
                models.append(candidate)
        return models

    @staticmethod
    def _extract_message_text(content: Any) -> str | None:
        """Normalize SDK content payloads into plain text."""
        if content is None:
            return None

        if isinstance(content, str):
            return content

        if isinstance(content, list):
            parts: list[str] = []
            for item in content:
                if isinstance(item, str):
                    parts.append(item)
                    continue

                text = None
                if isinstance(item, dict):
                    text = item.get("text") or item.get("content")
                else:
                    text = getattr(item, "text", None) or getattr(item, "content", None)

                if text:
                    parts.append(str(text))

            normalized = "".join(parts).strip()
            return normalized or None

        return str(content)

    @staticmethod
    def _extract_url_citations(annotations: list[Any]) -> list[dict[str, Any]]:
        """Normalize URL citation annotations into simple dicts."""
        citations: list[dict[str, Any]] = []
        seen = set()

        for annotation in annotations or []:
            citation = getattr(annotation, "url_citation", None)
            url = getattr(citation, "url", None)
            if not url or url in seen:
                continue

            seen.add(url)
            citations.append(
                {
                    "url": url,
                    "title": getattr(citation, "title", None),
                    "start_index": getattr(citation, "start_index", None),
                    "end_index": getattr(citation, "end_index", None),
                }
            )

        return citations

    @staticmethod
    def _parse_json_content(content: str) -> dict[str, Any]:
        """Parse JSON content, tolerating fenced code blocks."""
        try:
            return json.loads(content)
        except json.JSONDecodeError:
            cleaned = content.strip()
            if cleaned.startswith("```json"):
                cleaned = cleaned[7:]
            if cleaned.startswith("```"):
                cleaned = cleaned[3:]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            cleaned = cleaned.strip()
            try:
                return json.loads(cleaned)
            except json.JSONDecodeError:
                # An agent may put a sentence around the object: take the object itself.
                start = cleaned.find("{")
                if start < 0:
                    raise
                return json.JSONDecoder().raw_decode(cleaned[start:])[0]


ai_router = AIRouter()
