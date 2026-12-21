#!/usr/bin/env python3
"""Build the ZIP for the ChatGPT plugin directory from ``agent-plugin/`` (ADR 0004).

    python3 scripts/package_openai_plugin.py           # check the listing, write the ZIP
    python3 scripts/package_openai_plugin.py --check   # check the listing only

The ZIP has ``plugin.json``, ``mcp.json``, ``skills/``, ``assets/``, ``LICENSE`` and ``NOTICE``
at its root, and is written to ``build/openai/manifest-<version>-openai.zip`` (git-ignored).
Like the Claude directory copy, it leaves out every ``scripts/`` folder and applies the same
rewrites (``generate_agent_tools._directory_text``), so no skill runs a local helper, a
terminal command or another install. It is the ChatGPT edition: ``mcp.json`` points at
``/chatgpt/mcp``, which serves every tool except the generated ``editions.chatgpt.exclude``
list (admin tools, raw GitHub API passthroughs, token-in-chat), and skills drop the lines that
name those tools. The same files always give the same bytes (sorted
entries, fixed timestamps and permissions), so a ZIP can be rebuilt and compared.

Before writing, it checks the listing against OpenAI's submission rules (field names, lengths,
category, 5 positive and 3 negative test cases, OAuth on the one MCP server) and fails with a
list of problems. Reviewer credentials and the demo video URL are entered in the dashboard,
never here. Submission steps: ``docs/CHATGPT_PLUGIN_SUBMISSION.md``.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGIN = ROOT / "agent-plugin"
OUT_DIR = ROOT / "build" / "openai"

ROOT_FILES = ("plugin.json", "mcp.json", "LICENSE", "NOTICE")
FOLDERS = ("skills", "assets")
SKIPPED = {"scripts", "__pycache__", "node_modules", ".DS_Store", ".in_use"}
ZIP_TIME = (1980, 1, 1, 0, 0, 0)

# https://developers.openai.com/plugins/deploy/submission (checked 2026-12-17)
CATEGORIES = {
    "Productivity",
    "Creativity",
    "Developer Tools",
    "Business & Operations",
    "Data & Analytics",
    "Communication",
    "Education & Research",
    "Security",
    "Finance",
    "Healthcare",
    "Travel",
    "Entertainment",
    "Other",
}
INTERFACE_LIMITS = {
    "displayName": 30,
    "shortDescription": 30,
    "longDescription": 4000,
    "developerName": 80,
}
URL_FIELDS = ("websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL")
ICON_FIELDS = ("composerIcon", "composerIconDark", "logo", "logoDark")
ICON_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".svg"}
POSITIVE_KEYS = {"description", "prompt", "tools_triggered", "expected_behavior"}
NEGATIVE_KEYS = {"description", "prompt"}
FORBIDDEN_OPENAI_KEYS = {"apps", "hooks"}
FORBIDDEN_REVIEW_KEYS = {"test_credentials", "reviewer_instructions"}
HEX = re.compile(r"#[0-9A-Fa-f]{6}")


def _contrast(hex_a: str, hex_b: str) -> float:
    def luminance(color: str) -> float:
        channels = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

    hi, lo = sorted((luminance(hex_a), luminance(hex_b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


GENERATED = ROOT / "deploy" / "cloudflare" / "src" / "mcp-tools.generated.json"
CHATGPT_PATH = "/chatgpt/mcp"
# OpenAI keys plugins by package name, and an uploaded app can't change its MCP URL. The first
# draft (package ``manifest``) pointed at ``/mcp``, so the ChatGPT edition ships under the same
# name as the Claude directory copy. The listing's display name stays "Manifest".
CHATGPT_NAME = "manifest-startup"
# Skills left out of the ChatGPT edition entirely (none: admin tools live in manifest-account on
# one line, which chatgpt_skill() drops).
DROPPED_SKILLS: set[str] = set()


def _no_local_steps(rel: str, text: str) -> str:
    """The Claude directory's rewrites (no local helper, terminal command or other install)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from generate_agent_tools import _directory_text

    return _directory_text(rel, text)


def _excluded() -> set[str]:
    return set(json.loads(GENERATED.read_text())["editions"]["chatgpt"]["exclude"])


def _tool_names() -> set[str]:
    """The tools the ChatGPT edition serves."""
    return {tool["name"] for tool in json.loads(GENERATED.read_text())["tools"]} - _excluded()


def chatgpt_mcp(raw: bytes) -> bytes:
    """``mcp.json`` with the server URL and OAuth resource moved to the ChatGPT edition."""
    config = json.loads(raw)
    for server in config["mcpServers"].values():
        origin = server["url"].removesuffix("/mcp")
        server["url"] = origin + CHATGPT_PATH
        auth = server.get("extensions", {}).get("com.openai", {}).get("auth", {})
        if "resource" in auth:
            auth["resource"] = origin + CHATGPT_PATH
    return (json.dumps(config, indent=2) + "\n").encode()


def chatgpt_manifest(raw: bytes) -> bytes:
    """``plugin.json`` under the ChatGPT edition's package name."""
    manifest = json.loads(raw)
    manifest["name"] = CHATGPT_NAME
    return (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()


def chatgpt_skill(text: str, excluded: set[str]) -> str:
    """Drop every line that names a tool the ChatGPT edition doesn't serve."""
    names = re.compile(r"`(" + "|".join(sorted(map(re.escape, excluded))) + r")`")
    return "".join(line for line in text.splitlines(keepends=True) if not names.search(line))


def problems(plugin_dir: Path = PLUGIN) -> list[str]:
    """Everything OpenAI's package check would refuse, as plain sentences."""
    found: list[str] = []
    manifest = json.loads((plugin_dir / "plugin.json").read_text())
    openai = manifest.get("extensions", {}).get("com.openai", {})
    found += [
        f"extensions.com.openai.{k} can't be submitted" for k in FORBIDDEN_OPENAI_KEYS & set(openai)
    ]

    interface = openai.get("interface", {})
    for field, limit in INTERFACE_LIMITS.items():
        value = interface.get(field, "")
        if not value:
            found.append(f"interface.{field} is required")
        elif len(value) > limit:
            found.append(f"interface.{field} is {len(value)} characters (max {limit})")
    if interface.get("category") not in CATEGORIES - {"Other"}:
        found.append(
            f"interface.category must be one of OpenAI's categories, not {interface.get('category')!r}"
        )
    for field in URL_FIELDS:
        url = interface.get(field, "")
        if not url.startswith("https://") or len(url) > 1024 or "@" in url:
            found.append(f"interface.{field} must be an https URL")
    prompts = interface.get("defaultPrompt", [])
    if not 1 <= len(prompts) <= 3 or len(set(prompts)) != len(prompts):
        found.append("interface.defaultPrompt needs 1-3 different prompts")
    found += [f"starter prompt is over 128 characters: {p[:40]}…" for p in prompts if len(p) > 128]
    for field, background in (("brandColor", "#FFFFFF"), ("brandColorDark", "#212121")):
        color = interface.get(field, "")
        if not HEX.fullmatch(color):
            found.append(f"interface.{field} must be #RRGGBB")
        elif _contrast(color, background) < 2:
            found.append(f"interface.{field} needs 2:1 contrast against {background}")
    for field in ICON_FIELDS:
        path = interface.get(field)
        if path is None:
            continue
        target = plugin_dir / path
        if (
            not path.startswith("./assets/")
            or target.suffix.lower() not in ICON_SUFFIXES
            or not target.is_file()
        ):
            found.append(f"interface.{field} must point at an image in ./assets/")
        elif target.stat().st_size > 5 * 1024 * 1024:
            found.append(f"interface.{field} is over 5 MiB")
    if not interface.get("logo"):
        found.append("interface.logo is required")

    review = openai.get("review", {})
    found += [
        f"review.{k} belongs in the dashboard, not the ZIP"
        for k in FORBIDDEN_REVIEW_KEYS & set(review)
    ]
    cases = review.get("test_cases", {})
    positive, negative = cases.get("positive", []), cases.get("negative", [])
    if len(positive) < 5 or len(negative) < 3:
        found.append(
            f"review needs 5 positive and 3 negative test cases (has {len(positive)} and {len(negative)})"
        )
    tools = _tool_names()
    for case in positive:
        if missing := POSITIVE_KEYS - set(case):
            found.append(f"positive test case {case.get('description')!r} lacks {sorted(missing)}")
        for name in (n.strip() for n in case.get("tools_triggered", "").split(",") if n.strip()):
            if name not in tools:
                found.append(f"test case names a tool the server doesn't have: {name}")
    for case in negative:
        if missing := NEGATIVE_KEYS - set(case):
            found.append(f"negative test case {case.get('description')!r} lacks {sorted(missing)}")
    if review.get("commerce") is not False:
        found.append("review.commerce must be false: Manifest sells no physical goods")

    servers = json.loads((plugin_dir / "mcp.json").read_text()).get("mcpServers", {})
    if len(servers) != 1:
        found.append("mcp.json must declare exactly one MCP server")
    for name, server in servers.items():
        if not str(server.get("url", "")).startswith("https://") or server.get("headers"):
            found.append(f"MCP server {name} needs an https URL and no fixed headers")
        auth = server.get("extensions", {}).get("com.openai", {}).get("auth", {})
        if auth.get("type") != "oauth" or auth.get("client", {}).get("mode") not in {"cimd", "dcr"}:
            found.append(f"MCP server {name} needs OAuth with client mode cimd or dcr")
        for field in ("authorizationUrl", "tokenUrl"):
            if not str(auth.get(field, "")).startswith("https://"):
                found.append(f"MCP server {name} auth.{field} must be an https URL")
    return found


def package_files(plugin_dir: Path = PLUGIN) -> dict[str, bytes]:
    files = {name: (plugin_dir / name).read_bytes() for name in ROOT_FILES}
    files["plugin.json"] = chatgpt_manifest(files["plugin.json"])
    files["mcp.json"] = chatgpt_mcp(files["mcp.json"])
    excluded = _excluded()
    for folder in FOLDERS:
        for path in sorted((plugin_dir / folder).rglob("*")):
            rel = path.relative_to(plugin_dir)
            if not path.is_file() or path.suffix == ".pyc" or SKIPPED & set(rel.parts):
                continue
            if folder == "skills" and rel.parts[1] in DROPPED_SKILLS:
                continue
            data = path.read_bytes()
            if folder == "skills" and path.suffix == ".md":
                text = _no_local_steps(rel.as_posix(), data.decode())
                data = chatgpt_skill(text, excluded).encode()
            files[rel.as_posix()] = data
    return dict(sorted(files.items()))


def write_zip(target: Path, files: dict[str, bytes]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            info = zipfile.ZipInfo(name, date_time=ZIP_TIME)
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="check the listing, write nothing")
    ns = parser.parse_args()
    found = problems()
    if found:
        print(
            "The ChatGPT listing isn't ready:",
            *(f"- {p}" for p in found),
            sep="\n",
            file=sys.stderr,
        )
        return 1
    if ns.check:
        print("ChatGPT listing ok")
        return 0
    version = json.loads((PLUGIN / "plugin.json").read_text())["version"]
    target = OUT_DIR / f"manifest-{version}-openai.zip"
    files = package_files()
    write_zip(target, files)
    print(f"{target} ({len(files)} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
