"""The ChatGPT plugin directory ZIP (scripts/package_openai_plugin.py)."""

from __future__ import annotations

import importlib.util
import io
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "package_openai_plugin", ROOT / "scripts" / "package_openai_plugin.py"
)
pkg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pkg)


def test_listing_meets_openai_rules():
    assert pkg.problems() == []


def test_package_has_the_right_root_and_no_scripts():
    names = set(pkg.package_files())
    assert {"plugin.json", "mcp.json", "LICENSE", "NOTICE"} <= names
    assert any(n.startswith("skills/") and n.endswith("/SKILL.md") for n in names)
    assert any(n.startswith("assets/") for n in names)
    assert not any("/scripts/" in n or "__pycache__" in n for n in names)
    assert all(n.split("/")[0] in {"skills", "assets"} or "/" not in n for n in names)


def test_zip_is_reproducible(tmp_path):
    files = pkg.package_files()
    first, second = tmp_path / "a.zip", tmp_path / "b.zip"
    pkg.write_zip(first, files)
    pkg.write_zip(second, files)
    assert first.read_bytes() == second.read_bytes()
    with zipfile.ZipFile(io.BytesIO(first.read_bytes())) as archive:
        assert archive.namelist() == sorted(files)


def test_mcp_server_uses_oauth_against_this_server():
    server = json.loads((ROOT / "agent-plugin" / "mcp.json").read_text())["mcpServers"]["manifest"]
    auth = server["extensions"]["com.openai"]["auth"]
    assert auth["resource"] == server["url"] == "https://manifeststartup.com/mcp"
    assert auth["client"] == {"mode": "cimd"}


def test_problems_catch_a_bad_listing(tmp_path):
    copy = tmp_path / "plugin"
    for name in ("plugin.json", "mcp.json"):
        (copy / name).parent.mkdir(parents=True, exist_ok=True)
        (copy / name).write_text((ROOT / "agent-plugin" / name).read_text())
    (copy / "assets").mkdir()
    (copy / "assets" / "icon.png").write_bytes((ROOT / "agent-plugin/assets/icon.png").read_bytes())
    manifest = json.loads((copy / "plugin.json").read_text())
    openai = manifest["extensions"]["com.openai"]
    openai["interface"]["shortDescription"] = "x" * 31
    openai["interface"]["category"] = "Other"
    openai["review"]["test_cases"]["negative"].pop()
    (copy / "plugin.json").write_text(json.dumps(manifest))
    found = " | ".join(pkg.problems(copy))
    assert "shortDescription is 31 characters" in found
    assert "category" in found
    assert "3 negative" in found


def test_package_is_the_chatgpt_edition():
    files = pkg.package_files()
    manifest = json.loads(files["plugin.json"])
    assert manifest["name"] == "manifest-startup"
    assert manifest["extensions"]["com.openai"]["interface"]["displayName"] == "Manifest"
    assert {k: v for k, v in manifest.items() if k != "name"} == {
        k: v
        for k, v in json.loads((ROOT / "agent-plugin" / "plugin.json").read_text()).items()
        if k != "name"
    }
    server = json.loads(files["mcp.json"])["mcpServers"]["manifest"]
    assert server["url"] == "https://manifeststartup.com/chatgpt/mcp"
    assert server["extensions"]["com.openai"]["auth"]["resource"] == server["url"]
    excluded = pkg._excluded()
    assert {"github_api", "github_api_request", "connect_github", "admin_set_user_role"} <= excluded
    assert not any(n.startswith("skills/manifest-admin/") for n in files)
    skills = [data.decode() for name, data in files.items() if name.endswith(".md")]
    for tool in excluded:
        assert all(f"`{tool}`" not in text for text in skills), tool
    github = files["skills/manifest-github/SKILL.md"].decode()
    assert "`github_put_file`" in github and "`github_merge_pull_request`" in github


def test_skill_filter_keeps_lines_that_only_share_a_prefix():
    text = "- `github_api` GETs.\n- `github_api_request` writes.\n- `github_apis_x` stays.\n"
    assert (
        pkg.chatgpt_skill(text, {"github_api", "github_api_request"})
        == "- `github_apis_x` stays.\n"
    )
