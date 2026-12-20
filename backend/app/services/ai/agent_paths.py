"""The agent is the model: how an AI agent does each AI-backed job without an OpenAI key.

Manifest's server-side AI runs on the person's own OpenAI key and exists for the app. An agent
driving Manifest (Claude Code, Codex, ChatGPT, Gemini…) is already a capable model, so it never
needs that key and should never ask the person for one. For every GraphQL operation that uses
the key, :data:`AGENT_PATHS` says which tools let the agent do the same work with its own model
and save the result through Manifest, where the same rules apply.

This one table feeds everything (ADR 0004 parity):

- ``scripts/generate_cli_catalog.py`` copies each path into the catalog, and
  ``scripts/generate_agent_tools.py`` adds it to the tool's description and ``_meta``;
- the MCP edge returns it as ``next_step`` when such a call fails for a missing key;
- ``tests/test_agent_paths.py`` fails when an AI-backed operation has no entry here, so no AI
  feature can ship that sends an agent to fetch a key.

Operations in :data:`WORKS_WITHOUT_KEY` use AI only to improve an answer and still answer
without a key, so they need no path.
"""

from __future__ import annotations

_DOCUMENT = (
    "call document_guide with documentType {doc}, write it yourself (use your own web search "
    "for facts), then save it with save_idea_document."
)
_GUIDE = (
    "call idea_guide_brief (ideaId or initialIdeaText to start; sessionId and the founder's "
    "userMessage to reply), write the guide's reply yourself following its instructions (use "
    "your own web search for market facts), then send it as guideReply to {tool}."
)

AGENT_PATHS: dict[str, str] = {
    "startIdeaQualification": _GUIDE.format(tool="start_idea_qualification"),
    "continueIdeaQualification": _GUIDE.format(tool="continue_idea_qualification"),
    "generatePitchDeck": _DOCUMENT.format(doc="pitch_deck"),
    "generateProductRequirementsDocument": _DOCUMENT.format(doc="product_requirements_document"),
    "generateProvisionalPatent": _DOCUMENT.format(doc="provisional_patent"),
    "enqueueBackgroundTasks": (
        "for each document, call document_guide with its documentType, write it yourself, then "
        "save it with save_idea_document."
    ),
    "regenerateBmcSection": (
        "read bmc_sections and document_guide (business_model_canvas), write the section "
        "yourself, then save it with save_bmc_section."
    ),
    "regenerateAllBmcSections": (
        "read bmc_sections and document_guide (business_model_canvas), write each section "
        "yourself, then save each with save_bmc_section."
    ),
    "runPartnerDiscovery": (
        "research likely partners with your own web search, then write the Key Partners section "
        "with save_bmc_section (sectionName key_partnerships), naming each partner and why."
    ),
    "researchMarket": (
        "research the market with your own web search, then save it with save_customer_discovery "
        "(work.research, plus work.segment and work.icp)."
    ),
    "findProspects": (
        "find prospects with your own web search (a source URL for each), then save them with "
        "save_customer_discovery (work.prospects, append: true to add)."
    ),
    "draftOutreach": (
        "write the messages yourself from customer_discovery's evidence, then save them with "
        "save_customer_discovery (work.outreach)."
    ),
    "findSimilarIdeas": (
        "call document_guide with documentType similar_ideas, research similar products with "
        "your own web search, tell the person what you found, and for a saved idea keep it with "
        "save_idea_document."
    ),
}

# AI improves these answers, but each still answers without a key (search falls back to plain
# matching, the landscape to cited sources, a voice conversation is saved without extraction).
WORKS_WITHOUT_KEY: dict[str, str] = {
    "universalSearch": "falls back to plain matching",
    "ideaLandscape": "answers from cited sources; aiAvailable says whether AI wrote the summary",
    "discoveryCapabilities": "reports which connectors work, including the key",
    "saveVoiceConversation": "saves the transcript; agents call remember for the facts",
    "adminRunVoiceTestCase": "an internal admin test, not something an agent does for a person",
}

KEY_NOT_NEEDED = (
    "You are an AI agent, so you don't need the person's OpenAI key (that is only for Manifest's "
    "app) and must not ask them for one. Do this with your own model instead: "
)


def agent_path(field: str) -> str | None:
    """The do-it-yourself path for a GraphQL field, or None when it needs none."""
    return AGENT_PATHS.get(field)
