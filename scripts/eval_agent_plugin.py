#!/usr/bin/env python3
"""A/B evals for the Manifest agent plugin: does it add value over plain Claude?

Runs the suite in ``agent-plugin/evals/`` with ``claude plugin eval`` against Manifest's MCP
server stood in by mocks (``evals/mocks/manifest/``), so no real account is read or changed.
Three arms per case:

- ``baseline``: plain Claude, no plugin (the eval tool's built-in no-plugin arm)
- ``tools``: the plugin's MCP tools only (skills and commands removed)
- ``full``: the whole plugin (tools + skills + commands)

``tools`` vs ``baseline`` is what the MCP server adds; ``full`` vs ``tools`` is what the skills
add. ``--drop <skill>`` adds a leave-one-out arm (the plugin without that skill or command) to
decide whether a skill still earns its place.

    python3 scripts/eval_agent_plugin.py --sync              # refresh mocks/_tools.json
    python3 scripts/eval_agent_plugin.py --check             # fail if _tools.json drifted
    python3 scripts/eval_agent_plugin.py --runs 3 --model sonnet --max-cost-usd 30
    python3 scripts/eval_agent_plugin.py --case 'delete-*' --drop manifest-account

Each run uses your own Claude credential (cost is printed per arm). Results go to
``agent-plugin/evals/results/<timestamp>/`` (git-ignored); ``comparison.md`` is the summary.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "agent-plugin"
EVALS = PLUGIN / "evals"
TOOLS = ROOT / "deploy" / "cloudflare" / "src" / "mcp-tools.generated.json"
TOOLS_MOCK = EVALS / "mocks" / "manifest" / "_tools.json"
LISTED = ("name", "title", "description", "inputSchema", "annotations")


def tools_list(ref: str | None = None) -> str:
    """The tools/list /mcp serves (Claude edition), as the mock server's tool list.

    With ``ref`` (a git ref such as origin/main), the tools as they were there: a "before" run
    to measure a change to tool names, descriptions or schemas.
    """
    if ref:
        rel = TOOLS.relative_to(ROOT).as_posix()
        text = subprocess.run(
            ["git", "show", f"{ref}:{rel}"], cwd=ROOT, check=True, capture_output=True, text=True
        ).stdout
        data = json.loads(text)
    else:
        data = json.loads(TOOLS.read_text())
    tools = [{k: t[k] for k in LISTED if k in t} for t in data["tools"]]
    return json.dumps({"tools": tools}, indent=1, ensure_ascii=False) + "\n"


def variant(name: str, drop: list[str], into: Path) -> Path:
    """A copy of the plugin without ``drop`` (skill or command names; '*' drops them all)."""
    target = into / name
    shutil.copytree(
        PLUGIN, target, ignore=shutil.ignore_patterns("results", "__pycache__", ".DS_Store")
    )
    for folder in ("skills", "commands"):
        for path in (target / folder).glob("*"):
            stem = path.stem if path.is_file() else path.name
            if "*" in drop or stem in drop:
                shutil.rmtree(path) if path.is_dir() else path.unlink()
    return target


def run_arm(plugin_dir: Path, out: Path, args: argparse.Namespace, baseline: bool) -> dict:
    cmd = [
        "claude", "plugin", "eval", str(plugin_dir),
        "--trust-plugin", "--no-publish",
        "--json", str(out / "result.json"),
        "--report", str(out / "report.html"),
        "--output-dir", str(out),
        "--ablation", "with-without" if baseline else "none",
        "--judge-model", args.judge_model,
        "-j", str(args.concurrency),
    ]  # fmt: skip
    for flag, value in (("--runs", args.runs), ("--model", args.model), ("--case", args.case)):
        if value:
            cmd += [flag, str(value)]
    if args.max_cost_usd:
        cmd += ["--max-cost-usd", str(args.max_cost_usd)]
    out.mkdir(parents=True, exist_ok=True)
    print(f"→ {out.name}: {' '.join(cmd[3:5])} …", flush=True)
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if not (out / "result.json").exists():
        sys.stderr.write(proc.stdout[-2000:] + proc.stderr[-2000:])
        raise SystemExit(f"{out.name}: eval produced no result (exit {proc.returncode})")
    return json.loads((out / "result.json").read_text())


def arm_stats(runs: list[dict]) -> dict:
    if not runs:
        return {}
    n = len(runs)
    calls = [((r.get("mocks") or {}).get("calls") or {}).get("total", 0) for r in runs]
    return {
        "score": sum(r.get("score") or 0 for r in runs) / n,
        "pass": sum(1 for r in runs if r.get("passed")) / n,
        "cost": sum(r.get("costUsd") or 0 for r in runs) / n,
        "turns": sum(r.get("turns") or 0 for r in runs) / n,
        "secs": sum(r.get("durationSeconds") or 0 for r in runs) / n,
        "calls": sum(calls) / n,
        "failed": sorted(
            {g.get("name") for r in runs for g in r.get("graders", []) if g.get("passed") is False}
        ),
    }


def collect(results: dict[str, dict]) -> dict[str, dict[str, dict]]:
    """case -> arm -> stats. The full arm's no-plugin runs are the baseline arm."""
    table: dict[str, dict[str, dict]] = {}
    for arm, data in results.items():
        for case in data.get("cases", []):
            row = table.setdefault(case["name"], {})
            row[arm] = arm_stats(case["arms"].get("with", []))
            if arm == "full" and case["arms"].get("without"):
                row["baseline"] = arm_stats(case["arms"]["without"])
    return table


def comparison(table: dict[str, dict[str, dict]], arms: list[str], meta: dict) -> str:
    order = ["baseline", *arms]
    lines = [
        "# Manifest agent plugin: A/B eval",
        "",
        f"{meta['when']} · model `{meta['model']}` · {meta['runs']} run(s) per case per arm · "
        f"judge `{meta['judge']}` · tools from {meta['tools']} · total cost ${meta['cost']:.2f}",
        "",
        "Score = mean share of graders passed (0–1). Mocked Manifest server; no real account.",
        "",
        "| Case | " + " | ".join(order) + " | Δ tools−baseline | Δ full−tools |",
        "|---|" + "---|" * (len(order) + 2),
    ]
    totals = {a: [] for a in order}
    for name in sorted(table):
        row = table[name]
        cells = []
        for a in order:
            s = row.get(a)
            cells.append(f"{s['score']:.2f}" if s else "–")
            if s:
                totals[a].append(s["score"])

        def delta(x: str, y: str, r: dict = row) -> str:
            return f"{r[x]['score'] - r[y]['score']:+.2f}" if r.get(x) and r.get(y) else "–"

        lines.append(
            f"| {name} | " + " | ".join(cells)
            + f" | {delta('tools', 'baseline')} | {delta('full', 'tools')} |"
        )  # fmt: skip
    means = [f"**{sum(v) / len(v):.2f}**" if v else "–" for v in totals.values()]
    lines += ["| **mean** | " + " | ".join(means) + " | | |", ""]
    lines += ["## Cost and effort per run (mean)", "", "| Case | Arm | $ | turns | tool calls | s |"]
    lines += ["|---|---|---|---|---|---|"]
    for name in sorted(table):
        for a in order:
            s = table[name].get(a)
            if s:
                lines.append(
                    f"| {name} | {a} | {s['cost']:.3f} | {s['turns']:.1f} | "
                    f"{s['calls']:.1f} | {s['secs']:.0f} |"
                )
    lines += ["", "## Failed graders", ""]
    for name in sorted(table):
        for a in order:
            s = table[name].get(a)
            if s and s["failed"]:
                lines.append(f"- `{name}` · {a}: {', '.join(s['failed'])}")
    return "\n".join(lines) + "\n"


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--sync", action="store_true", help="write mocks/manifest/_tools.json and exit")
    p.add_argument("--check", action="store_true", help="fail if _tools.json is out of date")
    p.add_argument("--runs", type=int, help="runs per case per arm (default: each case's runs)")
    p.add_argument("--model", default="sonnet")
    p.add_argument("--judge-model", default="haiku")
    p.add_argument("--case", help="case name glob")
    p.add_argument("--drop", action="append", default=[], help="leave-one-out arm: a skill/command, or several joined by commas")
    p.add_argument("--skip-tools-arm", action="store_true")
    p.add_argument("--max-cost-usd", type=float, help="ceiling per arm")
    p.add_argument("-j", "--concurrency", type=int, default=4)
    p.add_argument("--tools-from", metavar="REF", help="serve the tools as of this git ref")
    p.add_argument("--label", default="", help="suffix for the results folder")
    args = p.parse_args()

    if args.sync or args.check:
        want = tools_list()
        if args.check:
            if not TOOLS_MOCK.exists() or TOOLS_MOCK.read_text() != want:
                print("agent-plugin/evals/mocks/manifest/_tools.json is stale: run --sync")
                return 1
            return 0
        TOOLS_MOCK.write_text(want)
        print(f"wrote {TOOLS_MOCK.relative_to(ROOT)}")
        return 0

    TOOLS_MOCK.write_text(tools_list(args.tools_from))
    stamp = dt.datetime.now().strftime("%Y-%m-%dT%H-%M-%S") + (f"-{args.label}" if args.label else "")
    out = EVALS / "results" / stamp
    results: dict[str, dict] = {}
    arms: list[str] = []
    with tempfile.TemporaryDirectory(prefix="manifest-evals-") as tmp:
        work = Path(tmp)
        plan = [("full", [], True)]
        if not args.skip_tools_arm:
            plan.append(("tools", ["*"], False))
        plan += [(f"no-{d.replace(',', '+')}", d.split(","), False) for d in args.drop]
        for name, drop, baseline in plan:
            plugin_dir = variant(name, drop, work)
            results[name] = run_arm(plugin_dir, out / name, args, baseline)
            arms.append(name)
            print(f"  {name}: ${results[name].get('costUsd', 0):.2f}", flush=True)
    arms = ["tools", "full", *[a for a in arms if a not in ("tools", "full")]]
    arms = [a for a in arms if a in results]
    meta = {
        "when": stamp,
        "model": args.model,
        "runs": args.runs or "case default",
        "judge": args.judge_model,
        "cost": sum(r.get("costUsd") or 0 for r in results.values()),
        "tools": args.tools_from or "working tree",
    }
    (out / "comparison.md").write_text(comparison(collect(results), arms, meta))
    TOOLS_MOCK.write_text(tools_list())  # leave the committed mock matching the working tree
    print(f"\n{(out / 'comparison.md').relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
