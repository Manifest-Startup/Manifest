#!/usr/bin/env python3
"""Generate the Manifest agent tools (MCP) from the same sources as the CLI (ADR 0004).

Everything is a plugin: the GraphQL catalog (``mcp_server/src/manifest_cli/catalog.json``,
itself generated from the schema) and the REST list (``manifest_cli/rest.py``) are the only
sources. This script turns them into MCP tool definitions that the edge Worker serves at
``/mcp`` (``deploy/cloudflare/src/mcp-tools.generated.json``) and writes the tool table in
``agent-plugin/TOOLS.md``. Nothing about a tool is written by hand except the short
``REPLACED_BY`` map below, which names the tool that does each remaining operation's job.

    python3 scripts/generate_agent_tools.py          # write
    python3 scripts/generate_agent_tools.py --check  # fail if the committed files drift
    python3 scripts/generate_agent_tools.py --bump 2.13.0  # new plugin version everywhere

Installed copies of the plugin are cached by version, so any change under ``agent-plugin/``
needs a new version or people never get it. ``agent-plugin/release.json`` records the version
and a hash of the plugin's files; the tooling test fails when they change without a bump.

Run it after ``generate_cli_catalog.py`` whenever the schema or ``rest.py`` changes.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "mcp_server" / "src" / "manifest_cli" / "catalog.json"
OUT = ROOT / "deploy" / "cloudflare" / "src" / "mcp-tools.generated.json"
# The live voice agent runs the same tools (backend/app/services/voice/live/tools.py).
VOICE_OUT = ROOT / "backend" / "app" / "services" / "voice" / "live" / "tools.generated.json"
TABLE = ROOT / "agent-plugin" / "TOOLS.md"
PLUGIN = ROOT / "agent-plugin"
RELEASE = PLUGIN / "release.json"
# The Claude directory gets a generated copy of the plugin (see claude_directory_files()).
CLAUDE_DIRECTORY = ROOT / "claude-directory"
# "manifest" is another publisher's listing in the Claude directory (name, display name and author),
# so the copy there is published under these. Every other marketplace keeps the name "manifest".
CLAUDE_DIRECTORY_NAME = "manifest-startup"
CLAUDE_DIRECTORY_DISPLAY_NAME = "Manifest Startup"
# Every file that states the plugin's version (tests/tooling/test_agent_plugin.py checks they agree).
VERSION_FILES = [
    PLUGIN / "plugin.json",
    PLUGIN / ".claude-plugin" / "plugin.json",
    PLUGIN / ".codex-plugin" / "plugin.json",
    PLUGIN / ".antigravity-plugin" / "plugin.json",
    PLUGIN / ".cursor-plugin" / "plugin.json",
    PLUGIN / "registry" / "manifest.server.json",
    ROOT / "gemini-extension.json",
]
VERSION_FIELD = re.compile(r'("version"\s*:\s*)"[^"]*"')
SKIPPED_PARTS = {"__pycache__", "node_modules", ".DS_Store", ".in_use"}

sys.path.insert(0, str(ROOT / "mcp_server" / "src"))
from manifest_cli.rest import REST_COMMANDS  # noqa: E402

# Operations that aren't tools themselves because another tool does the same job better for
# an agent. Nothing is out of an agent's reach (ADR 0027): each entry names that tool, and
# build() fails if it doesn't exist. Steps only the person can do (a provider's sign-in, a
# secret key, a file, a standing approval, a fresh sign-in) are hand-off links, not refusals.
REPLACED_BY: dict[str, tuple[str, str]] = {
    "startGuestSession": (
        "create_idea",
        "Agents always work in the person's own account, so there's no guest workspace to make; "
        "create_idea and the idea tools do everything a guest can.",
    ),
    "openMediaRealtimeToken": (
        "my_conversations",
        "The web app's live socket needs a raw credential; agents read the same messages with "
        "my_conversations, conversation_messages and unread_message_count.",
    ),
    "saveOpenaiApiKey": (
        "start_integration_connection",
        "Keys never go through chat: call start_integration_connection with serviceId 'openai' "
        "and give the person the link, where they paste the key.",
    ),
    "saveApolloApiKey": (
        "start_integration_connection",
        "Keys never go through chat: call start_integration_connection with serviceId 'apollo' "
        "and give the person the link, where they paste the key.",
    ),
    "connectIntegration": (
        "start_integration_connection",
        "Takes raw provider tokens; start_integration_connection runs the provider's own "
        "sign-in and returns its link.",
    ),
    "runBackgroundTasks": (
        "enqueue_background_tasks",
        "Superseded: enqueue_background_tasks is durable and deduplicated.",
    ),
    "grantStandingAuthorization": (
        "request_standing_authorization",
        "Only the person can give standing permission (ADR 0022): request_standing_authorization "
        "prepares it and returns the link where they choose Allow.",
    ),
    "rest:keys-create": (
        "request_api_key",
        "A new key's secret never goes through chat: request_api_key returns the link where the "
        "person creates it and sees it once.",
    ),
    "rest:keys-rotate": (
        "request_api_key",
        "A replacement key's secret never goes through chat: request_api_key with rotateKeyId "
        "returns the link where the person replaces it and sees the new key once.",
    ),
    "rest:upload-profile-picture": (
        "set_profile_picture_from_url",
        "Takes a multipart file: use set_profile_picture_from_url for an image link, or "
        "request_profile_picture_upload for a link where the person picks the file.",
    ),
}

# Fields never selected into agent context, even when the person owns them.
SECRET_FIELDS = re.compile(
    r"\b(accessToken|refreshToken|mergeSecret|token|secret|apiKey|password|keyHash)\b(\s*\{[^{}]*\})?"
)

SCALARS = {
    "String": {"type": "string"},
    "ID": {"type": "string"},
    "Int": {"type": "integer"},
    "Float": {"type": "number"},
    "Boolean": {"type": "boolean"},
    "DateTime": {"type": "string", "format": "date-time"},
    "Date": {"type": "string", "format": "date"},
    "JSON": {},
}
REST_TYPES = {
    "string": {"type": "string"},
    "int": {"type": "integer"},
    "bool": {"type": "boolean"},
    "list": {"type": "array", "items": {"type": "string"}},
}


def snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower().replace("-", "_")


def title(name: str) -> str:
    words = snake(name).split("_")
    return (
        " ".join([words[0].capitalize(), *words[1:]]).replace("Bmc", "BMC").replace(" prd", " PRD")
    )


def named(type_str: str) -> str:
    return re.sub(r"[\[\]!]", "", type_str)


def schema_for(type_str: str, catalog: dict, depth: int = 0) -> dict:
    inner = type_str[:-1] if type_str.endswith("!") else type_str
    if inner.startswith("["):
        return {"type": "array", "items": schema_for(inner[1:-1], catalog, depth + 1)}
    name = named(inner)
    if name in SCALARS:
        return dict(SCALARS[name])
    if name in catalog.get("enums", {}):
        values = catalog["enums"][name]
        return {"type": "string", "enum": [v["name"] if isinstance(v, dict) else v for v in values]}
    definition = catalog.get("inputs", {}).get(name)
    if definition and depth < 4:
        props, required = {}, []
        for field in definition["fields"]:
            props[field["name"]] = schema_for(field["type"], catalog, depth + 1)
            if field.get("description"):
                props[field["name"]]["description"] = field["description"]
            if field["required"]:
                required.append(field["name"])
        out = {"type": "object", "properties": props, "additionalProperties": False}
        if required:
            out["required"] = required
        return out
    return {}


def strip_secrets(selection: str) -> str:
    text = SECRET_FIELDS.sub("", selection or "")
    text = re.sub(r"\w+\s*\{\s*\}", "", text)  # sub-selections left empty
    return re.sub(r"\s+", " ", text).strip()


def variable_type(arg: dict) -> str:
    """An argument with a default is optional: declare its variable nullable, so leaving it
    out uses the server's default (GraphQL allows this only where the argument has one)."""
    if arg.get("default") is not None and not arg["required"]:
        return arg["type"].removesuffix("!")
    return arg["type"]


def document(op: dict, selection: str) -> str:
    declared = ", ".join(f"${a['name']}: {variable_type(a)}" for a in op["args"])
    passed = ", ".join(f"{a['name']}: ${a['name']}" for a in op["args"])
    name = op["name"][:1].upper() + op["name"][1:]
    header = f"{op['kind']} {name}" + (f"({declared})" if declared else "")
    call = op["name"] + (f"({passed})" if passed else "")
    return f"{header} {{ {call}{(' ' + selection) if selection else ''} }}"


CONFIRM = {
    "type": "boolean",
    "description": "Set to true only after the person has seen exactly what this will do and said yes.",
}


def describe(
    base: str, *, kind: str, destructive: bool, admin: bool, open_world: bool = False
) -> str:
    text = " ".join(base.strip().replace("``", "`").split())
    if text and text[-1] not in ".!?":
        text += "."
    if admin:
        text += " Admins only; others get a permission error."
    if destructive:
        text += " Destructive or hard to undo: show the person what will change, ask, then call again with confirm: true."
    elif kind != "query" and open_world:
        text += " Acts outside Manifest (on GitHub, or where other people see it); say what you will do before calling."
    elif kind != "query":
        text += " Changes the person's Manifest account; say what you will do before calling."
    return text


# The ChatGPT edition (``/chatgpt/mcp`` and the ChatGPT plugin ZIP) leaves out tools OpenAI's
# review would refuse: admin tools, raw GitHub API passthroughs and a tool that takes a token
# in chat (OpenAI plugin guidelines). Everything else is the same server and the same tools.
CHATGPT_EXCLUDED = frozenset(
    {"github_api", "github_api_request", "connect_github", "survey_insights"}
)  # survey_insights is admin-only without the admin_ prefix


def chatgpt_excluded(names: list[str]) -> list[str]:
    return sorted(n for n in names if n in CHATGPT_EXCLUDED or n.startswith("admin_"))


# Operations that reach past the person's own Manifest account: they publish or send to other
# people, or read and change outside services (every ``github*`` operation is one too).
# ChatGPT's review checks ``openWorldHint`` against this (OpenAI plugin guidelines 6.3).
OPEN_WORLD = frozenset(
    {
        "sendMessage",
        "startConversation",
        "messagePerson",
        "replyInInbox",
        "startOutreachGoal",
        "createOutreachEmailDrafts",
        "createPitchReelComment",
        "resharePitchReel",
        "togglePublishIdea",
        "inviteCollaborator",
        "submitContactForm",
        "findProspects",
        "researchMarket",
        "reportFeedback",
        "setProfilePictureFromUrl",
    }
)


# Parameters the schema leaves undescribed get these, so an agent knows what to pass and which
# tool gives it the value (390 of 393 parameters had no description). A schema description wins.
ARG_HINTS: dict[str, str] = {
    "ideaId": "Idea id (ideaId) from `ideas`, `universal_search` or `create_idea`.",
    "goalId": "Goal id from `goals` or `create_goal`.",
    "conversationId": "Conversation id from `my_conversations`, `my_inbox` or `start_conversation`.",
    "sessionId": "Session id from the tool that started it (e.g. `my_sessions`, `my_idea_qualification_sessions`).",
    "reelId": "Pitch short id (reelId) from `pitch_reels_feed`.",
    "memoryId": "Memory id from `recall` or `memories`.",
    "runId": "Run id from the tool that started the run.",
    "candidateId": "Candidate id from `partner_candidates`.",
    "serviceId": "Service id from `connectors` (e.g. github, gmail, openai, apollo, open_media).",
    "targetUserId": "Manifest user id from `idea_collaborators`, `universal_search` or a profile.",
    "authorId": "Author's user id, as returned on the post, short or comment.",
    "followedId": "User id of the person to follow, from `universal_search` or a profile.",
    "userId": "Manifest user id from `universal_search`, `idea_collaborators` or a profile.",
    "repo": "GitHub repository as owner/name, from `github_repos`.",
    "number": "Issue or pull request number in the repository.",
    "branch": "Git branch name, from `github_branches`.",
    "path": "File path inside the repository, e.g. src/app.py.",
    "ref": "Git branch, tag or commit SHA.",
    "limit": "Most items to return; keep it small (10-20) and ask for more only if needed.",
    "first": "Most items to return; keep it small (10-20) and ask for more only if needed.",
    "offset": "Items to skip, for the next page.",
    "page": "Page number, starting at 1.",
    "after": "Cursor of the last item already seen, for the next page.",
    "beforeId": "Id of the oldest message already seen, for older messages.",
    "clientId": "Your own unique id for this send (any UUID): retries with the same id land once.",
    "idempotencyKey": "Your own unique id for this request: repeats with the same key run once.",
    "documentType": "One of business_model_canvas, pitch_deck, product_requirements_document, provisional_patent, similar_ideas.",
    "sectionName": "Canvas section: customer_segments, value_propositions, channels, customer_relationships, revenue_streams, key_resources, key_activities, key_partnerships or cost_structure.",
    "handle": "Open Media handle of the person, e.g. priya.om.",
    "query": "What to look for, in plain words.",
}

# Tools whose writes are safe to repeat: a client-chosen id or key makes a retry land once.
IDEMPOTENT_KEYS = frozenset({"clientId", "idempotencyKey"})

# Tool names in operation docs are often written as GraphQL fields (``generationJob``); agents
# only see snake_case tool names, so those mentions are rewritten (see ``tool_names_in``).


def hinted(name: str, prop: dict) -> dict:
    if "description" not in prop and name in ARG_HINTS:
        prop["description"] = ARG_HINTS[name]
    return prop


def tool_names_in(text: str, fields: dict[str, str]) -> str:
    """Rewrite mentions of GraphQL field names to the tool names an agent can call."""
    return re.sub(
        r"`?\b([a-z]+[A-Z]\w*)\b`?",
        lambda m: f"`{fields[m.group(1)]}`" if m.group(1) in fields else m.group(0),
        text,
    )


def graphql_tools(catalog: dict) -> list[dict]:
    tools = []
    for op in catalog["operations"]:
        if op["name"] in REPLACED_BY:
            continue
        props, required = {}, []
        for arg in op["args"]:
            prop = schema_for(arg["type"], catalog)
            if arg.get("description"):
                prop["description"] = arg["description"]
            if arg.get("default") is not None:
                prop["default"] = arg["default"]
            props[arg["name"]] = hinted(arg["name"], prop)
            if arg["required"]:
                required.append(arg["name"])
        destructive = bool(op["destructive"])
        if destructive:
            props["confirm"] = CONFIRM
        schema = {"type": "object", "properties": props, "additionalProperties": False}
        if required:
            schema["required"] = required
        admin = op["name"].startswith("admin")
        open_world = op["name"] in OPEN_WORLD or op["name"].startswith("github")
        verb = "Read" if op["kind"] == "query" else "Run"
        base = op["description"] or f"{verb} {title(op['name']).lower()} in Manifest."
        if op.get("agent_path"):  # never send an agent to fetch a key (agent_paths.py)
            base = f"{base.rstrip()} No OpenAI key? You don't need one: {op['agent_path']}"
        selection = strip_secrets(op["selection"])
        tools.append(
            {
                "name": snake(op["name"]),
                "title": title(op["name"]),
                "description": describe(
                    base,
                    kind=op["kind"],
                    destructive=destructive,
                    admin=admin,
                    open_world=open_world,
                ),
                "inputSchema": schema,
                "annotations": {
                    "title": title(op["name"]),
                    "readOnlyHint": op["kind"] == "query",
                    "destructiveHint": destructive,
                    "idempotentHint": op["kind"] == "query" or bool(IDEMPOTENT_KEYS & set(props)),
                    "openWorldHint": open_world,
                },
                "_call": {
                    "via": "graphql",
                    "field": op["name"],
                    "document": document(op, selection),
                    "variables": [a["name"] for a in op["args"]],
                    **(
                        {"agent_next_step": op["agent_next_step"]}
                        if op.get("agent_next_step")
                        else {}
                    ),
                },
            }
        )
    return tools


def rest_tools() -> list[dict]:
    tools = []
    for cmd in REST_COMMANDS:
        key = f"rest:{cmd.command.replace(' ', '-')}"
        if key in REPLACED_BY:
            continue
        if cmd.upload:
            raise SystemExit(
                f"{key} takes a file upload: add a URL or hand-off tool to REPLACED_BY"
            )
        name = snake(f"{cmd.group}_{cmd.name}" if cmd.name else cmd.group)
        props, required = {}, []
        for param in re.findall(r"{(\w+)}", cmd.path):
            props[param] = hinted(param, {"type": "string"})
            required.append(param)
        for flag in cmd.body:
            prop = dict(REST_TYPES.get(flag.type, {"type": "string"}))
            if flag.help:
                prop["description"] = flag.help
            props[flag.name] = hinted(flag.name, prop)
            if flag.required:
                required.append(flag.name)
        if cmd.destructive:
            props["confirm"] = CONFIRM
        schema = {"type": "object", "properties": props, "additionalProperties": False}
        if required:
            schema["required"] = required
        read_only = cmd.method == "GET"
        # GitHub commands act on the person's GitHub, not their Manifest account.
        open_world = cmd.group.startswith("github")
        tools.append(
            {
                "name": name,
                "title": title(name),
                "description": describe(
                    cmd.help,
                    kind="query" if read_only else "mutation",
                    destructive=cmd.destructive,
                    admin=False,
                    open_world=open_world,
                ),
                "inputSchema": schema,
                "annotations": {
                    "title": title(name),
                    "readOnlyHint": read_only,
                    "destructiveHint": cmd.destructive,
                    "idempotentHint": read_only,
                    "openWorldHint": open_world,
                },
                "_call": {
                    "via": "rest",
                    "method": cmd.method,
                    "path": cmd.path,
                    "body": [f.name for f in cmd.body],
                    "extras": cmd.extras,
                },
            }
        )
    return tools


def build() -> dict:
    catalog = json.loads(CATALOG.read_text())
    tools = graphql_tools(catalog) + rest_tools()
    names = [t["name"] for t in tools]
    dupes = {n for n in names if names.count(n) > 1}
    if dupes:
        raise SystemExit(f"duplicate tool names: {sorted(dupes)}")
    missing = {use for use, _ in REPLACED_BY.values()} - set(names)
    if missing:
        raise SystemExit(f"REPLACED_BY names tools that don't exist: {sorted(missing)}")
    fields = {op["name"]: snake(op["name"]) for op in catalog["operations"]}
    fields = {f: t for f, t in fields.items() if t in names}
    for tool in tools:
        tool["description"] = tool_names_in(tool["description"], fields)
    replaced = {
        snake(op.removeprefix("rest:")): {
            "operation": op.removeprefix("rest:"),
            "use": use,
            "why": why,
        }
        for op, (use, why) in REPLACED_BY.items()
    }
    return {
        "generated_by": "scripts/generate_agent_tools.py",
        "catalog_sha256": hashlib.sha256(CATALOG.read_bytes()).hexdigest(),
        "replaced": replaced,
        "editions": {"chatgpt": {"exclude": chatgpt_excluded(names)}},
        "tools": sorted(tools, key=lambda t: t["name"]),
    }


def table(data: dict) -> str:
    rows = [
        "# Manifest agent tools",
        "",
        "Generated by `scripts/generate_agent_tools.py` from the GraphQL schema and the REST list. "
        "Do not edit by hand.",
        "",
        f"**{len(data['tools'])} tools** on `https://manifeststartup.com/mcp`, "
        f"{sum(t['annotations']['readOnlyHint'] for t in data['tools'])} read-only, "
        f"{sum(t['annotations']['destructiveHint'] for t in data['tools'])} that need `confirm: true`.",
        "",
        "| Tool | Kind | What it does |",
        "|---|---|---|",
    ]
    for tool in data["tools"]:
        kind = (
            "read"
            if tool["annotations"]["readOnlyHint"]
            else "confirm"
            if tool["annotations"]["destructiveHint"]
            else "write"
        )
        text = tool["description"].split(". ")[0].rstrip(".").replace("|", "\\|")
        rows.append(f"| `{tool['name']}` | {kind} | {text}. |")
    rows += [
        "",
        "## Same job, another tool",
        "",
        "Every operation in Manifest is reachable by an agent. These few are done by the tool "
        "named instead; calling the old name answers with that pointer.",
        "",
    ]
    for entry in data["replaced"].values():
        rows.append(f"- `{entry['operation']}` → `{entry['use']}`: {entry['why']}")
    return "\n".join(rows) + "\n"


def plugin_hash() -> str:
    """Hash of every plugin file, with version fields blanked so a bump alone doesn't count."""
    digest = hashlib.sha256()
    for path in sorted(p for p in PLUGIN.rglob("*") if p.is_file()):
        rel = path.relative_to(PLUGIN)
        if path == RELEASE or SKIPPED_PARTS & set(rel.parts) or path.suffix == ".pyc":
            continue
        if rel.parts[0] == "evals":  # the A/B suite (scripts/eval_agent_plugin.py) isn't shipped
            continue
        data = path.read_bytes()
        if path.suffix == ".json":
            data = VERSION_FIELD.sub(r'\1""', data.decode()).encode()
        digest.update(rel.as_posix().encode() + b"\0" + data + b"\0")
    return digest.hexdigest()


def plugin_version() -> str:
    return json.loads((PLUGIN / "plugin.json").read_text())["version"]


def bump(version: str) -> int:
    """Write ``version`` into every manifest and record it with the plugin's hash."""
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        print(f"not a version: {version}", file=sys.stderr)
        return 1
    current = tuple(int(n) for n in plugin_version().split("."))
    if tuple(int(n) for n in version.split(".")) <= current:
        print(f"{version} must be newer than {plugin_version()}", file=sys.stderr)
        return 1
    for path in VERSION_FILES:
        text = path.read_text()
        new, count = VERSION_FIELD.subn(rf'\1"{version}"', text, count=1)
        if count != 1:
            print(f"no version field in {path.relative_to(ROOT)}", file=sys.stderr)
            return 1
        path.write_text(new)
    record = {"version": version, "contentHash": plugin_hash()}
    RELEASE.write_text(json.dumps(record, indent=2) + "\n")
    print(f"agent plugin is now {version}")
    return 0


def claude_directory_files() -> dict[Path, bytes]:
    """The plugin as submitted to the Claude directory, generated from ``agent-plugin/``.

    The directory accepts scripts only from Verified organizations and refuses plugin text
    that names image files, so this copy leaves out every ``scripts/`` folder (skills fall
    back to MCP tools, as they say), moves the icon to ``.claude-plugin/icon.png`` and drops
    the README's header image. Nothing here is written by hand.
    """
    files: dict[Path, bytes] = {}
    manifest = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text())
    manifest["name"] = CLAUDE_DIRECTORY_NAME
    manifest["displayName"] = CLAUDE_DIRECTORY_DISPLAY_NAME
    manifest["author"] = {**manifest.get("author", {}), "name": CLAUDE_DIRECTORY_DISPLAY_NAME}
    manifest["icon"] = "./.claude-plugin/icon.png"
    files[Path(".claude-plugin/plugin.json")] = (
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
    ).encode()
    files[Path(".claude-plugin/icon.png")] = (PLUGIN / "assets" / "icon.png").read_bytes()
    for name in (".mcp.json", "LICENSE", "NOTICE", "TOOLS.md", "CONTEXT.md"):
        files[Path(name)] = (PLUGIN / name).read_bytes()
    readme = [
        line
        for line in (PLUGIN / "README.md").read_text().splitlines(keepends=True)
        if not re.match(r"\s*<p[^>]*>\s*<img ", line)
    ]
    files[Path("README.md")] = "".join(readme).lstrip("\n").encode()
    for folder in ("skills", "commands"):
        for path in sorted((PLUGIN / folder).rglob("*")):
            rel = path.relative_to(PLUGIN)
            if not path.is_file() or path.suffix == ".pyc":
                continue
            if "scripts" in rel.parts or SKIPPED_PARTS & set(rel.parts):
                continue
            files[rel] = path.read_bytes()
    return files


def sync_claude_directory(check: bool) -> list[str]:
    """Write ``claude-directory/`` (or, with ``check``, list what differs from it)."""
    files = claude_directory_files()
    present = (
        {p.relative_to(CLAUDE_DIRECTORY) for p in CLAUDE_DIRECTORY.rglob("*") if p.is_file()}
        if CLAUDE_DIRECTORY.exists()
        else set()
    )
    stale = [
        str(rel)
        for rel, data in files.items()
        if rel not in present or (CLAUDE_DIRECTORY / rel).read_bytes() != data
    ] + [f"extra {rel}" for rel in sorted(present - set(files))]
    if check:
        return [f"claude-directory/{s}" for s in stale]
    for rel in present - set(files):
        (CLAUDE_DIRECTORY / rel).unlink()
    for rel, data in files.items():
        target = CLAUDE_DIRECTORY / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    return []


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="fail if the committed files drift")
    parser.add_argument("--bump", metavar="VERSION", help="set a new plugin version everywhere")
    ns = parser.parse_args()
    if ns.bump:
        code = bump(ns.bump)
        if code == 0:
            sync_claude_directory(check=False)
        return code
    data = build()
    tools_json = json.dumps(data, indent=1, ensure_ascii=False) + "\n"
    outputs = {OUT: tools_json, VOICE_OUT: tools_json, TABLE: table(data)}
    if ns.check:
        stale = [
            str(p.relative_to(ROOT))
            for p, text in outputs.items()
            if not p.exists() or p.read_text() != text
        ] + sync_claude_directory(check=True)
        if stale:
            print(
                "Agent tools are stale; run python3 scripts/generate_agent_tools.py: "
                + ", ".join(stale),
                file=sys.stderr,
            )
            return 1
        print(f"agent tools up to date ({len(data['tools'])} tools)")
        return 0
    for path, text in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    sync_claude_directory(check=False)
    print(f"wrote {len(data['tools'])} tools")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
