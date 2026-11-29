"""Read Apple Notes on this Mac so they can be imported into Manifest (issue #155).

Notes has no export API, so this asks Notes itself through Apple Events (JavaScript for
Automation via ``osascript``). macOS asks the person once whether Manifest may control
Notes. Three things used to make that fail silently, and each now has a plain answer:

- the bridge's app wrapper had no ``NSAppleEventsUsageDescription``, so macOS could not
  show the question (``macos_app`` now declares it);
- while the question waits on screen, ``osascript`` just hangs: a timeout turns that into
  "look for the dialog";
- once refused, macOS never asks again (error -1743): the answer says where to turn it on
  and can open that page of System Settings.

Nothing here writes to Notes. Locked (password-protected) notes are skipped.
"""

from __future__ import annotations

import base64
import html
import io
import json
import re
import subprocess
import sys
import zipfile
from collections.abc import Awaitable, Callable
from html.parser import HTMLParser
from typing import Any

AUTOMATION_SETTINGS = "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation"
TIMEOUT_SECONDS = 60
MAX_NOTES = 500

# JXA: folders with their notes. Locked notes throw on .body(), so they are counted, not read.
_SCRIPT = r"""
function run(argv) {
  const wanted = (argv[0] || '').toLowerCase();
  const limit = parseInt(argv[1] || '0', 10);
  const listOnly = argv[2] === 'list';
  const Notes = Application('Notes');
  const out = { folders: [], notes: [], locked: 0 };
  for (const folder of Notes.folders()) {
    const name = folder.name();
    if (name === 'Recently Deleted') continue;
    const notes = folder.notes;
    out.folders.push({ name: name, count: notes.length });
    if (listOnly || (wanted && name.toLowerCase() !== wanted)) continue;
    for (const note of notes()) {
      if (limit && out.notes.length >= limit) break;
      try {
        if (note.passwordProtected()) { out.locked++; continue; }
        out.notes.push({
          title: note.name(),
          body: note.body(),
          folder: name,
          modified: note.modificationDate().toISOString(),
        });
      } catch (e) { out.locked++; }
    }
  }
  return JSON.stringify(out);
}
"""


class AppleNotesError(Exception):
    """A problem the person can act on; ``code`` tells the app which button to show."""

    def __init__(self, message: str, code: str, settings_url: str | None = None):
        super().__init__(message)
        self.code = code
        self.settings_url = settings_url

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"error": str(self), "code": self.code}
        if self.settings_url:
            out["settingsUrl"] = self.settings_url
        return out


NOT_ALLOWED = (
    "macOS hasn't allowed Manifest to read Apple Notes. Open System Settings, then Privacy "
    "& Security, then Automation, turn on Notes under Manifest Bridge (or your terminal), "
    "and try again."
)
WAITING = (
    "macOS is asking whether Manifest may read Apple Notes. Look for the dialog (it can sit "
    "behind other windows), choose Allow, and try again."
)


def read(
    folder: str | None = None, limit: int = MAX_NOTES, *, list_only: bool = False
) -> dict[str, Any]:
    """Folders (name, count) and, unless ``list_only``, the notes in ``folder`` (or all)."""
    if sys.platform != "darwin":
        raise AppleNotesError("Apple Notes is only on a Mac.", "unsupported")
    limit = max(1, min(int(limit or MAX_NOTES), MAX_NOTES))
    argv = [
        "/usr/bin/osascript",
        "-l",
        "JavaScript",
        "-e",
        _SCRIPT,
        folder or "",
        str(limit),
        "list" if list_only else "",
    ]
    try:
        done = subprocess.run(argv, capture_output=True, text=True, timeout=TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired as exc:
        raise AppleNotesError(WAITING, "permission_pending", AUTOMATION_SETTINGS) from exc
    except OSError as exc:
        raise AppleNotesError(f"Couldn't run osascript: {exc}", "failed") from exc
    if done.returncode != 0:
        raise classify(done.stderr)
    try:
        result = json.loads(done.stdout)
    except ValueError as exc:
        raise AppleNotesError(
            "Apple Notes gave an answer Manifest couldn't read.", "failed"
        ) from exc
    if folder and not any(f["name"].lower() == folder.lower() for f in result["folders"]):
        names = ", ".join(f["name"] for f in result["folders"][:12]) or "none"
        raise AppleNotesError(
            f'There is no Apple Notes folder "{folder}". Folders: {names}.', "no_folder"
        )
    return result


def classify(stderr: str) -> AppleNotesError:
    """Turn osascript's error text into something the person can act on."""
    text = stderr or ""
    if "-1743" in text or "Not authorized" in text or "not allowed" in text.lower():
        return AppleNotesError(NOT_ALLOWED, "permission_denied", AUTOMATION_SETTINGS)
    if "-1712" in text:  # Apple event timed out: the prompt is still waiting
        return AppleNotesError(WAITING, "permission_pending", AUTOMATION_SETTINGS)
    line = text.strip().splitlines()[-1] if text.strip() else "unknown error"
    return AppleNotesError(f"Apple Notes didn't answer: {line[:200]}", "failed")


def open_settings() -> bool:
    """Open System Settings at Privacy & Security → Automation."""
    try:
        return subprocess.run(["open", AUTOMATION_SETTINGS], timeout=10).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _slug(title: str, used: set[str]) -> str:
    base = re.sub(r"[^\w\- ]+", "", title).strip()[:80] or "Note"
    name, n = base, 2
    while name.lower() in used:
        name, n = f"{base} {n}", n + 1
    used.add(name.lower())
    return name


def to_zip(notes: list[dict[str, Any]]) -> bytes:
    """One HTML file per note, the shape Manifest's importer already reads."""
    buffer = io.BytesIO()
    used: set[str] = set()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for note in notes:
            title = str(note.get("title") or "").strip() or "Untitled note"
            page = (
                "<!doctype html><html><head><meta charset='utf-8'>"
                f"<title>{html.escape(title)}</title></head><body>{note.get('body') or ''}"
                "</body></html>"
            )
            archive.writestr(f"{_slug(title, used)}.html", page)
    return buffer.getvalue()


class _Markdown(HTMLParser):
    """Apple Notes' note HTML (div per line, b/i/u, lists, links, headings) to Markdown."""

    BLOCKS = {"div", "p", "br", "h1", "h2", "h3", "li", "tr", "blockquote"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.href: str | None = None
        self.lists: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self.BLOCKS:
            self.out.append("\n")
        if tag in {"h1", "h2", "h3"}:
            self.out.append("#" * int(tag[1]) + " ")
        elif tag in {"ul", "ol"}:
            self.lists.append(tag)
        elif tag == "li":
            depth = "  " * max(len(self.lists) - 1, 0)
            self.out.append(depth + ("1. " if self.lists and self.lists[-1] == "ol" else "- "))
        elif tag in {"b", "strong"}:
            self.out.append("**")
        elif tag in {"i", "em"}:
            self.out.append("*")
        elif tag == "a":
            self.href = dict(attrs).get("href")
            self.out.append("[")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"ul", "ol"} and self.lists:
            self.lists.pop()
        elif tag in {"b", "strong"}:
            self.out.append("**")
        elif tag in {"i", "em"}:
            self.out.append("*")
        elif tag == "a":
            self.out.append(f"]({self.href})" if self.href else "]")
            self.href = None
        if tag in {"h1", "h2", "h3", "p", "ul", "ol"}:
            self.out.append("\n")

    def handle_data(self, data: str) -> None:
        self.out.append(data.replace("\xa0", " "))


def to_markdown(body: str) -> str:
    parser = _Markdown()
    parser.feed(body or "")
    text = "".join(parser.out).replace("****", "").replace("**\n", "\n")
    lines = [line.rstrip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _quoted(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def to_vault_files(notes: list[dict[str, Any]]) -> list[tuple[str, str]]:
    """(vault path, Markdown) per note, under Notes/Apple Notes/, in the shape of a vault note."""
    files: list[tuple[str, str]] = []
    used: set[str] = set()
    for note in notes:
        title = " ".join(str(note.get("title") or "").split()) or "Untitled note"
        body = to_markdown(str(note.get("body") or ""))
        first, _, rest = body.partition("\n")
        if first.lstrip("# ").strip() == title:  # Notes repeats the title as the first line
            body = rest.strip()
        front = [
            "---",
            'type: "note"',
            f"created: {_quoted(str(note.get('modified') or ''))}",
            'source: "Apple Notes"',
            f"folder: {_quoted(str(note.get('folder') or ''))}",
            "tags:",
            '  - "apple-notes"',
            "---",
        ]
        content = "\n".join(front) + f"\n# {title}\n\n{body}\n"
        files.append((f"Notes/Apple Notes/{_slug(title, used)}.md", content))
    return files


PUT_VAULT_FILE = (
    "mutation ($path: String!, $content: String, $device: String) { "
    "putVaultFile(path: $path, content: $content, device: $device) { status } }"
)
IMPORT_IDEAS = (
    "mutation ($c: String!, $f: String!, $n: String!) { importIdeas(fileContent: $c, "
    "fileFormat: $f, filename: $n) { importedCount skippedCount errors } }"
)

GraphQL = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]


async def import_notes(
    graphql: GraphQL, notes: list[dict[str, Any]], *, as_ideas: bool = False
) -> dict[str, Any]:
    """Save the notes to the person's account: as vault notes (shown on the Notes page and
    synced to every vault folder), or through the idea importer, which keeps only notes that
    read like startup ideas. Re-importing never overwrites a note the person has edited."""
    if as_ideas:
        payload = base64.b64encode(to_zip(notes)).decode("ascii")
        body = await graphql(IMPORT_IDEAS, {"c": payload, "f": "zip", "n": "apple-notes.zip"})
        _raise_errors(body)
        result = (body.get("data") or {}).get("importIdeas") or {}
        return {
            "as": "ideas",
            "read": len(notes),
            "imported": result.get("importedCount", 0),
            "skipped": result.get("skippedCount", 0),
            "warnings": result.get("errors") or [],
        }
    counts = {"saved": 0, "unchanged": 0, "conflict": 0}
    for path, content in to_vault_files(notes):
        body = await graphql(
            PUT_VAULT_FILE, {"path": path, "content": content, "device": "Apple Notes import"}
        )
        _raise_errors(body)
        status = ((body.get("data") or {}).get("putVaultFile") or {}).get("status", "saved")
        counts[status] = counts.get(status, 0) + 1
    return {"as": "notes", "read": len(notes), **counts}


def _raise_errors(body: dict[str, Any]) -> None:
    errors = body.get("errors") or []
    if errors:
        raise AppleNotesError(
            "; ".join(str(e.get("message", e)) for e in errors)[:300], "manifest_error"
        )


def summary(result: dict[str, Any], locked: int = 0) -> str:
    """One sentence for the person (CLI output and what the voice agent says)."""
    if result["as"] == "ideas":
        text = (
            f"Read {result['read']} Apple Notes: {result['imported']} became ideas, "
            f"{result['skipped']} didn't look like startup ideas or were already there."
        )
    else:
        text = f"Saved {result['saved']} of {result['read']} Apple Notes to your Manifest notes."
        if result.get("unchanged"):
            text += f" {result['unchanged']} were already there."
        if result.get("conflict"):
            text += f" {result['conflict']} you'd edited in Manifest were kept as they are."
    if locked:
        text += f" {locked} locked notes were skipped (unlock them in Notes first)."
    return text
