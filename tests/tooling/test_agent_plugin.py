"""The Manifest agent plugin: one folder, every marketplace, full parity (ADR 0004).

- Every manifest names the same plugin, version and MCP server.
- Any change to the plugin's files comes with a new version (installed copies are cached by
  version, so without one nobody gets the change).
- Every generated agent tool is taught by at least one skill, and no skill or command names
  a tool that doesn't exist, so a new GraphQL field can't ship without agents knowing it.
- Every GraphQL operation and REST command is a tool, or names the tool that does its job
  (ADR 0027): nothing in Manifest is out of an agent's reach.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "agent-plugin"
TOOLS = json.loads((ROOT / "deploy/cloudflare/src/mcp-tools.generated.json").read_text())
CATALOG = json.loads((ROOT / "mcp_server/src/manifest_cli/catalog.json").read_text())
MCP_URL = "https://manifeststartup.com/mcp"
NAMES = {t["name"] for t in TOOLS["tools"]}


def load(path: str) -> dict:
    return json.loads((ROOT / path).read_text())


def skills() -> dict[str, str]:
    return {p.parent.name: p.read_text() for p in sorted((PLUGIN / "skills").glob("*/SKILL.md"))}


def test_every_manifest_agrees():
    standard = load("agent-plugin/plugin.json")
    manifests = [
        standard,
        load("agent-plugin/.claude-plugin/plugin.json"),
        load("agent-plugin/.codex-plugin/plugin.json"),
        load("agent-plugin/.antigravity-plugin/plugin.json"),
        load("agent-plugin/.cursor-plugin/plugin.json"),
        load("gemini-extension.json"),
    ]
    assert {m["name"] for m in manifests} == {"manifest"}
    assert {m["version"] for m in manifests} == {standard["version"]}
    assert load("agent-plugin/registry/manifest.server.json")["version"] == standard["version"]
    servers = [
        load("agent-plugin/.mcp.json")["mcpServers"]["manifest"]["url"],
        load("agent-plugin/mcp.json")["mcpServers"]["manifest"]["url"],
        load("agent-plugin/mcp_config.json")["mcpServers"]["manifest"]["serverUrl"],
        load("agent-plugin/.cursor-plugin/mcp.json")["mcpServers"]["manifest"]["url"],
        load("gemini-extension.json")["mcpServers"]["manifest"]["httpUrl"],
        load("agent-plugin/registry/manifest.server.json")["remotes"][0]["url"],
    ]
    assert set(servers) == {MCP_URL}
    for marketplace in (
        load(".claude-plugin/marketplace.json"),
        load(".agents/plugins/marketplace.json"),
    ):
        (entry,) = marketplace["plugins"]
        source = entry["source"] if isinstance(entry["source"], str) else entry["source"]["path"]
        assert entry["name"] == "manifest" and source == "./agent-plugin"
    (cursor,) = load(".cursor-plugin/marketplace.json")["plugins"]
    assert cursor["name"] == "manifest" and cursor["source"] == "agent-plugin"
    assert (ROOT / load("gemini-extension.json")["contextFileName"]).is_file()


def test_no_manifest_holds_a_secret():
    text = (
        " ".join(p.read_text() for p in PLUGIN.rglob("*.json") if "evals" not in p.parts)
        + (ROOT / "gemini-extension.json").read_text()
    )
    assert "manifest_sk_" not in text and "Authorization" not in text and "${" not in text


def test_skills_are_valid_agent_skills():
    found = skills()
    assert "manifest" in found
    for name, text in found.items():
        front = re.match(r"^---\nname: (.+)\ndescription: (.+)\n---\n", text)
        assert front, name
        assert front.group(1) == name
        assert 20 < len(front.group(2)) <= 1024


def test_every_tool_is_taught_by_a_skill():
    mentioned = set()
    for text in skills().values():
        mentioned |= set(re.findall(r"`([a-z][a-z0-9_]+)`", text))
    missing = sorted(NAMES - mentioned)
    assert not missing, f"tools no skill explains (add them to agent-plugin/skills): {missing}"


def test_skills_and_commands_only_name_real_tools():
    texts = list(skills().values()) + [p.read_text() for p in (PLUGIN / "commands").glob("*.md")]
    words = set()
    for text in texts:
        words |= {w for w in re.findall(r"`([a-z][a-z0-9_]+)`", text) if "_" in w}
    allowed = {
        "manifest_sk_",
        "document_types",
        "business_model_canvas",
        "pitch_deck",
        "prd",
        "patent",
        # document types named in the documents skill, not tools
        "similar_ideas",
        "product_requirements_document",
        "provisional_patent",
        # result fields and connector serviceIds the skills explain, not tools
        "action_required",
        "step_up_required",
        "open_media",
    }
    unknown = sorted(w for w in words - NAMES - allowed if not w.startswith("manifest"))
    assert not unknown, f"skills or commands name tools that don't exist: {unknown}"


def test_every_operation_is_a_tool_or_names_the_tool_that_does_its_job():
    sys.path.insert(0, str(ROOT / "mcp_server" / "src"))
    from manifest_cli.rest import REST_COMMANDS

    def snake(name: str) -> str:
        return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower().replace("-", "_")

    replaced = {entry["operation"]: entry for entry in TOOLS["replaced"].values()}
    for entry in replaced.values():
        assert entry["use"] in NAMES, entry
        assert len(entry["why"]) > 20 and f"`{entry['use']}`" not in entry["why"]
    for op in CATALOG["operations"]:
        assert snake(op["name"]) in NAMES or op["name"] in replaced, op["name"]
    for cmd in REST_COMMANDS:
        name = snake(f"{cmd.group}_{cmd.name}" if cmd.name else cmd.group)
        assert name in NAMES or cmd.command.replace(" ", "-") in replaced, cmd.command


DEAD_ENDS = re.compile(
    r"not available to agents|stays? in the app|only in the app|in the app only|"
    r"agents? (?:can't|cannot|can not) (?:do|use|reach)|not possible",
    re.IGNORECASE,
)


def test_no_agent_channel_says_something_is_out_of_reach():
    """When a step needs the person, agents get a link (hand-off or connectUrl), never a no."""
    channels = {
        **{f"skill {name}": text for name, text in skills().items()},
        **{f"command {p.name}": p.read_text() for p in (PLUGIN / "commands").glob("*.md")},
        "README": (PLUGIN / "README.md").read_text(),
        "TOOLS": (PLUGIN / "TOOLS.md").read_text(),
        "Gemini context": (PLUGIN / "CONTEXT.md").read_text(),
        "/mcp instructions": (ROOT / "deploy/cloudflare/src/mcp-account.mjs").read_text(),
        "tool descriptions": " ".join(t["description"] for t in TOOLS["tools"]),
    }
    found = {name: DEAD_ENDS.findall(text) for name, text in channels.items()}
    assert not {k: v for k, v in found.items() if v}, found


def test_agents_are_led_to_connect_what_is_missing():
    channels = {
        "manifest skill": skills()["manifest"],
        "Gemini context": (PLUGIN / "CONTEXT.md").read_text(),
        "/mcp instructions": (ROOT / "deploy/cloudflare/src/mcp-account.mjs").read_text(),
    }
    for name, text in channels.items():
        assert "connectors" in text and "start_integration_connection" in text, name
    assert {"connectors", "start_integration_connection", "request_step_up"} <= NAMES


def test_tools_table_is_published_with_the_plugin():
    table = (PLUGIN / "TOOLS.md").read_text()
    assert f"**{len(NAMES)} tools**" in table
    readme = (PLUGIN / "README.md").read_text()
    assert f"{len(NAMES)} tools" in readme, "update the tool count in agent-plugin/README.md"
    assert f"{len(skills())} skills" in readme
    assert f"{len(list((PLUGIN / 'commands').glob('*.md')))} slash commands" in readme


def test_every_generated_document_is_valid_against_the_schema():
    import importlib.util

    import pytest

    pytest.importorskip("strawberry", reason="needs the backend dependencies (.venv)")
    from graphql import parse, validate

    spec = importlib.util.spec_from_file_location(
        "gen_cli", ROOT / "scripts" / "generate_cli_catalog.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    schema = module._load_schema()._schema
    failures = {}
    for tool in TOOLS["tools"]:
        if tool["_call"]["via"] != "graphql":
            continue
        errors = validate(schema, parse(tool["_call"]["document"]))
        if errors:
            failures[tool["name"]] = [e.message for e in errors]
    assert not failures, failures


def test_arguments_with_defaults_can_be_left_out():
    """Leaving out `offset` or `hourlyRate` must use the server default, not fail as missing."""
    by_name = {op["name"]: op for op in CATALOG["operations"]}
    for tool in TOOLS["tools"]:
        call = tool["_call"]
        if call["via"] != "graphql":
            continue
        for arg in by_name[call["field"]]["args"]:
            if arg.get("default") is not None and not arg["required"]:
                assert (
                    f"${arg['name']}: {arg['type'].removesuffix('!')}"
                    in call["document"].split("{")[0]
                ), (
                    tool["name"],
                    arg["name"],
                )


def test_every_agent_is_told_to_use_manifest_memory():
    """ADR 0021: memory works whichever agent the person uses, so each channel an agent reads
    carries the rule: skills (Claude Code, Codex, Cursor…), Gemini's context, the /mcp server
    instructions every MCP client gets, and both voice agents."""
    codex = json.loads((PLUGIN / ".codex-plugin" / "plugin.json").read_text())
    assert (PLUGIN / codex["skills"] / "manifest-memory" / "SKILL.md").is_file()
    channels = {
        "manifest skill": skills()["manifest"],
        "Gemini context": (PLUGIN / "CONTEXT.md").read_text(),
        "/mcp instructions": (
            ROOT / "deploy" / "cloudflare" / "src" / "mcp-account.mjs"
        ).read_text(),
        "local voice": (ROOT / "mcp_server" / "src" / "manifest_cli" / "agents.py").read_text(),
        "hosted voice": (
            ROOT / "backend" / "app" / "services" / "voice" / "live" / "bot.py"
        ).read_text(),
    }
    for name, text in channels.items():
        assert "recall" in text and "remember" in text, name


def test_plugin_changes_come_with_a_new_version():
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "generate_agent_tools", ROOT / "scripts" / "generate_agent_tools.py"
    )
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    release = load("agent-plugin/release.json")
    version = load("agent-plugin/plugin.json")["version"]
    assert release["version"] == version, (
        f"agent-plugin/release.json records {release['version']} but the plugin says {version}: "
        "set versions with python3 scripts/generate_agent_tools.py --bump X.Y.Z"
    )
    assert release["contentHash"] == gen.plugin_hash(), (
        f"agent-plugin/ changed since {version} was released; installed copies won't update "
        "until it has a new version: python3 scripts/generate_agent_tools.py --bump X.Y.Z"
    )


def test_claude_directory_copy_passes_the_directory_rules():
    """claude-directory/ is generated, ships no scripts, names no image files and keeps the version."""
    copy = ROOT / "claude-directory"
    manifest = json.loads((copy / ".claude-plugin/plugin.json").read_text())
    assert manifest["name"] == "manifest-startup"
    assert manifest["displayName"] == manifest["author"]["name"] == "Manifest Startup"
    assert manifest["version"] == load("agent-plugin/plugin.json")["version"]
    assert manifest["icon"] == "./.claude-plugin/icon.png" and (copy / ".claude-plugin/icon.png").is_file()
    files = [p for p in copy.rglob("*") if p.is_file()]
    assert not [p for p in files if "scripts" in p.relative_to(copy).parts or p.suffix in {".py", ".sh", ".js"}]
    images = {p.name for p in files if p.suffix in {".png", ".jpg", ".svg"}}
    for path in files:
        if path.suffix == ".md":
            text = path.read_text()
            assert not any(name in text for name in images), f"{path.name} names an image file"
            assert not re.search(r"\bpass `", text), f"{path.name} reads like the pass command"
    load_mcp = json.loads((copy / ".mcp.json").read_text())
    assert load_mcp["mcpServers"]["manifest"]["url"] == MCP_URL


def test_eval_mock_tool_list_matches_the_live_tools():
    """The A/B suite's mock server lists exactly the tools /mcp serves (scripts/eval_agent_plugin.py)."""
    import subprocess

    check = subprocess.run(
        [sys.executable, str(ROOT / "scripts/eval_agent_plugin.py"), "--check"],
        capture_output=True,
        text=True,
    )
    assert check.returncode == 0, check.stdout + check.stderr
