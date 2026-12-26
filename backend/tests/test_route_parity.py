"""Every REST route is a command (and so an agent tool), or says here why a person never needs it.

GraphQL operations are covered by the generated catalog; this closes the other half of ADR 0027,
so a new route can't ship without a way for the CLI, the plugin and /mcp to do the same thing.
"""

import re
import sys
from pathlib import Path

from app import main
from fastapi import FastAPI

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mcp_server" / "src"))
from manifest_cli.rest import REST_COMMANDS  # noqa: E402

# Path pattern -> why it needs no command. Plumbing, sign-in, files and pages; or the tool that
# does the same job. Keep it honest: something a person does in the app belongs in rest.py.
NOT_COMMANDS = {
    r"/graphql$": "every operation is its own command and tool, from the catalog",
    r"/api/v1/": "API-key copies of idea, deck, version, collaborator and usage operations",
    r"/api/voice-agent/(live/status|start|process|process-stream|transcribe|tts)$": (
        "the app's own audio and chat; `manifest voice` talks to the same agent"
    ),
    r"/api/voice-agent/ask$": "a question to Manifest's agent; an agent is already that agent",
    r"/api/voice-agent/qualify$": "start_idea_qualification and continue_idea_qualification",
    r"/api/deck-files/": "the file behind a link from idea_deck_file",
    r"/api/auth/logout$": "logout_user, and `manifest logout`",
    r"/api/(auth/open-media|sso/(discover|start|callback|saml))": "sign-in, in a browser",
    r"/api/(cli|oauth)/": "how the CLI and agents sign in",
    r"/api/handoff$": "pages only the person may use, reached from hand-off links (ADR 0027)",
    r"/auth/\{provider\}/": "a provider's sign-in, from start_integration_connection",
    r"/api/agent-link/": "how `manifest bridge` receives work",
    r"/api/(internal|webhooks)/": "machine to machine, with its own secret",
    r"/scim/v2/": "a company's identity provider syncs people here",
    r"/(ping|health|healthz|metrics)$": "monitoring",
    r"/(\.well-known/|.*\.md$|openapi\.json$|internal/openapi\.json$|redoc$|api/docs$|docs)": (
        "public documents for people and machines"
    ),
    r"/(trust)?$": "web pages; trust_center has the same facts",
}


def _fastapi():
    app = main.app  # wrapped by the edge guard and Socket.IO
    while not isinstance(app, FastAPI):
        app = getattr(app, "other_asgi_app", None) or app.app
    return app


def _routes(routes, prefix=""):
    for route in routes:
        methods = getattr(route, "methods", None)
        path = prefix + (getattr(route, "path", "") or "")
        if methods:
            yield from ((m, path) for m in methods - {"HEAD", "OPTIONS"})
        inner = getattr(route, "original_router", None)
        if inner is not None:
            context = getattr(route, "include_context", None)
            yield from _routes(inner.routes, prefix + (getattr(context, "prefix", "") or ""))


def test_every_route_is_a_command_or_says_why_not():
    commands = {(c.method, c.path) for c in REST_COMMANDS}
    routes = set(_routes(_fastapi().routes))
    assert len(routes) > 80, "the walk stopped finding routes"
    missing = sorted(
        f"{method} {path}"
        for method, path in routes - commands
        if not any(re.match(pattern, path) for pattern in NOT_COMMANDS)
    )
    assert not missing, "Add a RestCommand (manifest_cli/rest.py) or a reason:\n" + "\n".join(
        missing
    )


def test_every_command_and_reason_is_still_real():
    routes = set(_routes(_fastapi().routes))
    assert not [c.command for c in REST_COMMANDS if (c.method, c.path) not in routes]
    unused = [p for p in NOT_COMMANDS if not any(re.match(p, path) for _, path in routes)]
    assert not unused, unused
