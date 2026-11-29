"""Importing Apple Notes on a Mac (issue #155) and opening saved notes by voice (issue #159)."""

from __future__ import annotations

import asyncio
import io
import json
import subprocess
import sys
import zipfile

import pytest
from manifest_cli import apple_notes, bridge

from tests.test_cli import Backend, run

NOTE = {
    "title": "Pricing ideas",
    "body": "<div><h1>Pricing ideas</h1></div><div>Charge <b>$29</b>&nbsp;a month</div>"
    "<ul><li>Seat based</li><li>See <a href='https://example.com'>this</a></li></ul>",
    "folder": "Ideas",
    "modified": "2026-11-28T10:00:00.000Z",
}


def test_a_note_becomes_a_vault_note_without_its_repeated_title():
    [(path, content)] = apple_notes.to_vault_files([NOTE])
    assert path == "Notes/Apple Notes/Pricing ideas.md"
    assert content.startswith('---\ntype: "note"\n')
    assert 'source: "Apple Notes"' in content and 'folder: "Ideas"' in content
    body = content.split("---\n", 2)[2]
    assert body.count("Pricing ideas") == 1  # Notes repeats the title as its first line
    assert "Charge **$29** a month" in body
    assert "- Seat based" in body and "- See [this](https://example.com)" in body


def test_same_titles_get_their_own_files_and_odd_characters_are_dropped():
    paths = [p for p, _ in apple_notes.to_vault_files([NOTE, NOTE, {"title": "a/b:c?"}])]
    assert paths == [
        "Notes/Apple Notes/Pricing ideas.md",
        "Notes/Apple Notes/Pricing ideas 2.md",
        "Notes/Apple Notes/abc.md",
    ]


def test_the_ideas_import_is_one_html_file_per_note():
    with zipfile.ZipFile(io.BytesIO(apple_notes.to_zip([NOTE, {"title": "<x>"}]))) as archive:
        assert archive.namelist() == ["Pricing ideas.html", "x.html"]
        page = archive.read("x.html").decode()
    assert "<title>&lt;x&gt;</title>" in page


@pytest.mark.parametrize(
    ("stderr", "code"),
    [
        (
            "execution error: Not authorized to send Apple events to Notes. (-1743)",
            "permission_denied",
        ),
        (
            "execution error: Notes got an error: AppleEvent timed out. (-1712)",
            "permission_pending",
        ),
        ("execution error: something else (-2700)", "failed"),
    ],
)
def test_macos_refusals_say_what_to_do(stderr, code):
    error = apple_notes.classify(stderr)
    assert error.code == code
    if code == "permission_denied":
        assert "Privacy & Security" in str(error) and "Automation" in str(error)
        assert error.as_dict()["settingsUrl"] == apple_notes.AUTOMATION_SETTINGS


def test_a_prompt_left_waiting_is_not_a_silent_hang(monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")

    def hang(*args, **kwargs):
        raise subprocess.TimeoutExpired(args[0], kwargs.get("timeout", 60))

    monkeypatch.setattr(subprocess, "run", hang)
    with pytest.raises(apple_notes.AppleNotesError) as caught:
        apple_notes.read()
    assert caught.value.code == "permission_pending"
    assert "Look for the dialog" in str(caught.value)


def test_an_unknown_folder_names_the_real_ones(monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")
    answer = {"folders": [{"name": "Notes", "count": 3}], "notes": [], "locked": 0}
    monkeypatch.setattr(
        subprocess,
        "run",
        lambda *a, **k: subprocess.CompletedProcess(a[0], 0, json.dumps(answer), ""),
    )
    with pytest.raises(apple_notes.AppleNotesError, match="Folders: Notes"):
        apple_notes.read("Ideas")


def test_import_saves_vault_notes_and_never_overwrites_an_edited_one():
    sent: list[dict] = []
    statuses = iter(["saved", "conflict"])

    async def graphql(document, variables):
        sent.append(variables)
        return {"data": {"putVaultFile": {"status": next(statuses)}}}

    result = asyncio.run(apple_notes.import_notes(graphql, [NOTE, {"title": "Other"}]))
    assert result == {"as": "notes", "read": 2, "saved": 1, "unchanged": 0, "conflict": 1}
    assert all("baseSha256" not in v for v in sent)  # no base: the account keeps edits
    text = apple_notes.summary(result, locked=1)
    assert "Saved 1 of 2" in text and "kept as they are" in text and "1 locked" in text


def test_cli_import_reads_notes_and_saves_them(monkeypatch):
    found = {"folders": [{"name": "Ideas", "count": 1}], "notes": [NOTE], "locked": 0}
    monkeypatch.setattr(apple_notes, "read", lambda *a, **k: found)
    backend = Backend({"putVaultFile": {"status": "saved"}})
    code, out, err = run("apple-notes", "import", "--token", "t", backend=backend)
    assert code == 0, err
    assert out == "Saved 1 of 1 Apple Notes to your Manifest notes.\n"
    assert backend.graphql_body()["variables"]["path"] == "Notes/Apple Notes/Pricing ideas.md"


def test_cli_explains_a_refusal_as_json(monkeypatch):
    def refuse(*a, **k):
        raise apple_notes.classify("Not authorized to send Apple events (-1743)")

    monkeypatch.setattr(apple_notes, "read", refuse)
    code, out, _ = run("apple-notes", "folders", "--json")
    assert code == 1 and json.loads(out)["code"] == "permission_denied"


def test_the_bridge_runs_the_import_token_and_says_how_it_went():
    calls = []

    async def fake(folder, as_ideas):
        calls.append((folder, as_ideas))
        return "Saved 3 of 3 Apple Notes to your Manifest notes."

    said, shows = asyncio.run(
        bridge.run_imports("On it. [[import:apple-notes:Work Ideas]] Anything else?", fake)
    )
    assert calls == [("Work Ideas", False)]
    assert said == "On it. Saved 3 of 3 Apple Notes to your Manifest notes. Anything else?"
    assert shows == ["/notes?view=wall"]
    said, shows = asyncio.run(bridge.run_imports("[[import:apple-notes-ideas]]", fake))
    assert calls[-1] == (None, True) and shows == ["/ideas"]


def test_streamed_tokens_keep_the_spaces_in_note_paths_and_folders():
    async def no_fetch(goal_id):
        return ""

    text = asyncio.run(
        bridge.exact_drafts(
            "[[show:note:Notes/My plan.md]] [[import:apple-notes:Work Ideas]]", no_fetch
        )
    )
    assert "[[show:note:Notes/My plan.md]]" in text and "Work Ideas" in text


def test_voice_opens_one_saved_note_or_the_wall():
    said, paths = bridge.take_shows(
        "Here. [[show:note:Notes/2026-11-28 Pricing.md]] [[show:notes_wall]] [[show:note:../x.md]]"
    )
    assert said == "Here."
    assert paths == ["/notes?path=Notes%2F2026-11-28%20Pricing.md", "/notes?view=wall"]
    assert bridge.note_path("Notes/a.txt") is None  # only Markdown notes


@pytest.mark.skipif(sys.platform != "darwin", reason="macOS app bundle")
def test_an_older_bridge_app_gets_the_apple_notes_reason_once(tmp_path):
    from manifest_cli import macos_app

    exe = macos_app.launcher("Manifest Bridge", "com.manifeststartup.bridge", base=tmp_path)
    info = tmp_path / "Manifest Bridge.app/Contents/Info.plist"
    assert "NSAppleEventsUsageDescription" in info.read_text()
    old = info.read_text().replace("NSAppleEventsUsageDescription", "Unused")
    info.write_text(old)
    assert macos_app.launcher("Manifest Bridge", "com.manifeststartup.bridge", base=tmp_path) == exe
    assert "NSAppleEventsUsageDescription" in info.read_text()
    assert subprocess.run(["codesign", "--verify", str(exe.parents[2])]).returncode == 0


def test_the_app_imports_through_the_bridge_and_hears_why_not(monkeypatch):
    from manifest_cli import agents

    from tests.test_voice_bridge import _post, _request

    answers = iter(["Saved 2 of 2 Apple Notes to your Manifest notes."])

    async def fake(folder, as_ideas, open_settings=False):
        assert not open_settings  # the app shows its own button for that
        try:
            return next(answers)
        except StopIteration:
            raise apple_notes.classify("Not authorized to send Apple events (-1743)") from None

    monkeypatch.setattr(bridge, "_import_apple_notes", fake)

    async def go():
        b = bridge.Bridge(
            agents.make_agent("cat"), origins=bridge.DEFAULT_ORIGINS, out=io.StringIO()
        )
        server = await asyncio.start_server(b.handle, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        async with server:
            ok = await _request(port, _post("/notes/apple", {"folder": "Ideas"}))
            refused = await _request(port, _post("/notes/apple", {}))
            evil = await _request(port, _post("/notes/apple", {}, origin="https://evil.example"))
        return ok, refused, evil

    ok, refused, evil = asyncio.run(go())
    assert ok[0].endswith("200 OK") and json.loads(ok[2])["message"].startswith("Saved 2 of 2")
    assert refused[0].endswith("409 Conflict")
    assert json.loads(refused[2])["settingsUrl"] == apple_notes.AUTOMATION_SETTINGS
    assert evil[0].endswith("403 Forbidden")
