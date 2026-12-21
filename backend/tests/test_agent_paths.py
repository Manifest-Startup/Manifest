"""The agent is the model: no AI feature may send an AI agent to fetch an OpenAI key.

Every GraphQL operation that uses Manifest's own AI (the person's OpenAI key) must say, in
``app.services.ai.agent_paths``, how an agent does the same work with its own model, or be
listed as working without a key. These tests find AI-backed operations two ways (their code
touches the AI layer; their description mentions the OpenAI key) and fail on any gap.
"""

from __future__ import annotations

import ast
import json
import re
from pathlib import Path

from app.graphql.schema import schema
from app.services.ai.agent_paths import AGENT_PATHS, KEY_NOT_NEEDED, WORKS_WITHOUT_KEY

ROOT = Path(__file__).resolve().parents[2]
RESOLVERS = ROOT / "backend" / "app" / "graphql" / "resolvers"
TOOLS = ROOT / "deploy" / "cloudflare" / "src" / "mcp-tools.generated.json"
AI_CODE = re.compile(
    r"shared_ai_layer|_ai_layer\(\)|uses_ai=True|ai_layer=|ManifestManager|_ai_manager|"
    r"generate_rich_text|perform_web_search|MissingOpenAIKeyError|start_thread_with_current_key"
)


def _camel(name: str) -> str:
    head, *rest = name.split("_")
    return head + "".join(part.title() for part in rest)


def _schema_fields() -> dict[str, str]:
    gql = schema._schema
    fields = {}
    for root in (gql.query_type, gql.mutation_type):
        for name, field in root.fields.items():
            fields[name] = field.description or ""
    return fields


def _ai_fields_from_code() -> set[str]:
    found = set()
    for path in RESOLVERS.glob("*.py"):
        source = path.read_text()
        for cls in ast.parse(source).body:
            if not isinstance(cls, ast.ClassDef):
                continue
            for fn in cls.body:
                if isinstance(fn, ast.AsyncFunctionDef | ast.FunctionDef) and AI_CODE.search(
                    ast.get_source_segment(source, fn) or ""
                ):
                    found.add(_camel(fn.name))
    return found


def _covered() -> set[str]:
    return set(AGENT_PATHS) | set(WORKS_WITHOUT_KEY)


def test_every_ai_backed_operation_has_an_agent_path():
    fields = _schema_fields()
    by_code = _ai_fields_from_code() & set(fields)
    by_description = {n for n, d in fields.items() if re.search(r"openai key", d, re.I)}
    missing = sorted((by_code | by_description) - _covered())
    assert not missing, (
        "These operations use Manifest's AI (the person's OpenAI key) but don't say how an AI "
        "agent does the same work with its own model. Add each to AGENT_PATHS (or, if it still "
        f"answers without a key, WORKS_WITHOUT_KEY) in app/services/ai/agent_paths.py: {missing}"
    )


def test_agent_paths_name_real_operations():
    fields = _schema_fields()
    assert not sorted(_covered() - set(fields))


def test_agent_paths_save_with_tools_that_need_no_key():
    """Each path names a real tool, and never one that itself needs the key, except the
    operation's own tool when it takes the agent's work (guideReply)."""
    tools = {t["name"]: t for t in json.loads(TOOLS.read_text())["tools"]}
    for field, path in AGENT_PATHS.items():
        named = [n for n in re.findall(r"\b[a-z]+(?:_[a-z]+)+\b", path) if n in tools]
        assert named, f"{field}'s path names no Manifest tool to save the work with"
        for name in named:
            takes_agent_work = "guideReply" in path and name in path.split("guideReply")[-1]
            needs_key = tools[name]["_call"].get("agent_next_step") is not None
            assert (
                takes_agent_work or not needs_key
            ), f"{field}'s path uses {name}, which needs the key"


def test_ai_tools_tell_agents_they_need_no_key():
    tools = {t["name"]: t for t in json.loads(TOOLS.read_text())["tools"]}
    for field, path in AGENT_PATHS.items():
        tool = next(t for t in tools.values() if t["_call"].get("field") == field)
        assert "No OpenAI key? You don't need one" in tool["description"], tool["name"]
        assert tool["_call"]["agent_next_step"] == KEY_NOT_NEEDED + path
