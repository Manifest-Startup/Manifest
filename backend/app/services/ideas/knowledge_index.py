"""Search across everything a person has said about their ideas, from stored graphs (ADR 0034).

Each idea's own knowledge graph (its passages, concepts and how they connect) is kept in
``idea_knowledge`` with a stamp of the idea it was read from. A search compares stamps, rebuilds
only the ideas that changed since, and ranks passages without loading a single document. The
table is derived data: without it (or after emptying it) the same answers are built live.

Owner only, like the graph itself: a person searches their own ideas, never a collaborator's.
"""

from __future__ import annotations

import hashlib
import math
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any

from app.services.ideas import knowledge_graph as kg
from app.services.ideas import vault
from app.utils.logger import logger

TABLE = "idea_knowledge"
# Part of every stamp: raise it when knowledge_graph.py reads ideas differently.
VERSION = 1
MAX_RESULTS = 25
CONCEPT_BOOST = 1.5


def _rows(query: Any) -> list[dict[str, Any]]:
    return query.execute().data or []


def _by_idea(rows: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        if row.get("idea_id"):
            grouped[str(row["idea_id"])].append(row)
    return grouped


def _stamp(
    idea: dict[str, Any], sections: list[dict[str, Any]], sessions: list[dict[str, Any]]
) -> str:
    parts = [f"v{VERSION}", f"i:{idea.get('title')}:{vault._iso(idea.get('updated_at'))}"]
    parts += sorted(
        f"s:{r.get('section_name')}:{vault._iso(r.get('updated_at'))}" for r in sections
    )
    parts += sorted(f"q:{r.get('id')}:{vault._iso(r.get('updated_at'))}" for r in sessions)
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:32]


def load(db: Any, user_id: str) -> list[dict[str, Any]]:
    """The graph of every idea the person owns, newest idea first, rebuilt where stale."""
    ideas = _rows(
        db.table("ideas")
        .select("idea_id, title, updated_at, created_at")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .limit(vault.MAX_IDEAS)
    )
    if not ideas:
        return []
    ids = [str(i["idea_id"]) for i in ideas]

    def sections() -> list[dict[str, Any]]:
        return _rows(
            db.table("business_model_canvas_sections")
            .select("idea_id, section_name, updated_at")
            .in_("idea_id", ids)
        )

    def sessions() -> list[dict[str, Any]]:
        return _rows(
            db.table("idea_qualification_sessions")
            .select("id, idea_id, updated_at")
            .eq("user_id", user_id)
        )

    with ThreadPoolExecutor(max_workers=3) as pool:  # three small reads at once
        found = [pool.submit(f) for f in (sections, sessions, lambda: _stored(db, user_id))]
        section_rows, session_rows, stored = (f.result() for f in found)
    by_section, by_session = _by_idea(section_rows), _by_idea(session_rows)
    stamps = {
        str(i["idea_id"]): _stamp(
            i, by_section.get(str(i["idea_id"]), []), by_session.get(str(i["idea_id"]), [])
        )
        for i in ideas
    }
    graphs = {iid: g for iid, (stamp, g) in stored.items() if stamps.get(iid) == stamp}
    stale = [iid for iid in ids if iid not in graphs]
    if stale:
        built = _build(db, user_id, stale)
        _save(db, user_id, built, stamps)
        graphs.update(built)
    return [
        {**graphs[str(i["idea_id"])], "idea_id": str(i["idea_id"]), "title": i.get("title") or ""}
        for i in ideas
        if str(i["idea_id"]) in graphs
    ]


def _stored(db: Any, user_id: str) -> dict[str, tuple[str, dict[str, Any]]]:
    try:
        rows = _rows(db.table(TABLE).select("idea_id, stamp, graph").eq("user_id", user_id))
        return {str(r["idea_id"]): (r["stamp"], r["graph"]) for r in rows}
    except Exception as exc:  # noqa: BLE001 - build live rather than fail the search
        logger.warning("[knowledge_index] load failed: %s", type(exc).__name__)
        return {}


def _build(db: Any, user_id: str, idea_ids: list[str]) -> dict[str, dict[str, Any]]:
    ideas = _rows(
        db.table("ideas").select(vault.IDEA_COLUMNS).eq("user_id", user_id).in_("idea_id", idea_ids)
    )
    sections = _by_idea(
        _rows(
            db.table("business_model_canvas_sections")
            .select("idea_id, section_name, content")
            .in_("idea_id", idea_ids)
        )
    )
    sessions = _by_idea(
        _rows(
            db.table("idea_qualification_sessions")
            .select("idea_id, initial_idea_text, transcript, created_at")
            .eq("user_id", user_id)
            .in_("idea_id", idea_ids)
        )
    )
    built = {}
    for idea in ideas:
        iid = str(idea["idea_id"])
        own = kg.read_idea(
            idea,
            vault.idea_documents(idea, sections.get(iid, [])),
            kg.interview_answers(sessions.get(iid, [])),
            vault._skills(idea.get("required_skills")),
        )
        built[iid] = {
            "passages": own["passages"],
            "concepts": [
                {
                    k: c[k]
                    for k in ("label", "role", "keys", "aliases", "passages", "documents", "why")
                }
                for c in own["concepts"]
            ],
            "relations": [
                {k: r[k] for k in ("source", "target", "label")} for r in own["relations"]
            ],
        }
    return built


def _save(db: Any, user_id: str, graphs: dict[str, dict[str, Any]], stamps: dict[str, str]) -> None:
    now = datetime.now(timezone.utc).isoformat()
    try:
        for iid, graph in graphs.items():
            db.table(TABLE).upsert(
                {
                    "idea_id": iid,
                    "user_id": user_id,
                    "stamp": stamps[iid],
                    "graph": graph,
                    "updated_at": now,
                },
                on_conflict="idea_id",
            ).execute()
    except Exception as exc:  # noqa: BLE001 - the person still gets their answer
        logger.warning("[knowledge_index] save failed: %s", type(exc).__name__)


def search(
    graphs: list[dict[str, Any]], query: str, idea_id: str | None = None, limit: int = 8
) -> dict[str, list[dict[str, Any]]]:
    """The passages that best answer ``query``, and the concepts it touches in every idea.

    Words match by stem ("scheduling" finds "schedule") and rare words count more. A passage also
    counts when it is evidence for a concept the query names, even in other words.
    """
    limit = max(1, min(int(limit or 8), MAX_RESULTS))
    asked = kg.content_words(query)
    if not asked:
        return {"passages": [], "concepts": []}
    if idea_id:
        graphs = [g for g in graphs if g["idea_id"] == idea_id]
    entries = [(g, p, kg.content_words(p["text"])) for g in graphs for p in g["passages"]]
    df: Counter[str] = Counter()
    for _, _, words in entries:
        df.update(words & asked)

    concepts: dict[str, dict[str, Any]] = {}
    evidence: dict[tuple[str, str], list[str]] = defaultdict(list)
    for g in graphs:
        for c in g["concepts"]:
            # Every word of the concept is asked for ("night shift" in "who works night shifts?").
            if not any(k and set(k.split()) <= asked for k in c["keys"]):
                continue
            for pid in c["passages"]:
                evidence[(g["idea_id"], pid)].append(c["label"])
            hub = concepts.setdefault(
                kg.key(c["label"]),
                {
                    "label": c["label"],
                    "role": c["role"],
                    "role_label": kg.ROLE_LABELS[c["role"]],
                    "why": c["why"],
                    "ideas": [],
                    "connections": [],
                },
            )
            hub["ideas"].append({"idea_id": g["idea_id"], "title": g["title"]})
            hub["connections"] += [
                f"{r['source']} {r['label']} {r['target']}"
                for r in g["relations"]
                if c["label"] in (r["source"], r["target"])
            ]

    hits = []
    for g, p, words in entries:
        shared = words & asked
        named = evidence.get((g["idea_id"], p["id"]), [])
        if not shared and not named:
            continue
        score = sum(math.log(1 + len(entries) / df[w]) for w in shared)
        score += CONCEPT_BOOST * len(named)
        score *= (1 + len(shared) / len(asked)) / 2  # saying all of it beats repeating a part
        score += 0.5 * len(kg.content_words(g["title"]) & asked)
        hits.append(
            {
                "idea_id": g["idea_id"],
                "title": g["title"],
                "passage_id": p["id"],
                "kind": p["kind"],
                "text": p["text"],
                "concepts": named,
                "score": round(score, 3),
            }
        )
    hits.sort(key=lambda h: -h["score"])  # stable: ties keep the newest idea first
    found = sorted(concepts.values(), key=lambda c: (-len(c["ideas"]), c["label"]))[:limit]
    for hub in found:
        hub["connections"] = list(dict.fromkeys(hub["connections"]))[:8]
    return {"passages": hits[:limit], "concepts": found}
