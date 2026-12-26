#!/usr/bin/env python3
"""Refresh what US households spend, by type of household, for the market size picture (ADR 0031).

    python3 scripts/update_consumer_spending.py            # everything
    python3 scripts/update_consumer_spending.py TOTALEXP   # only these items

Reads the Consumer Expenditure Surveys through the public BLS API (no key, 25 requests a day; this
uses about 14) and writes backend/app/services/ideas/consumer_spending.json. BLS publishes once a
year, usually in September, so the numbers ship with the code instead of being fetched per search.
"""

from __future__ import annotations

import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "backend/app/services/ideas/consumer_spending.json"
API = "https://api.bls.gov/publicAPI/v1/timeseries/data/"

# BLS item code -> how a founder would say it.
ITEMS = {
    "FOODHOME": "groceries",
    "FOODAWAY": "eating out and takeaway",
    "ALCBEVG": "alcohol",
    "PETS": "pets",
    "EDUCATN": "education",
    "PERSCARE": "personal care",
    "APPAREL": "clothes and shoes",
    "HHFURNSH": "furniture and home goods",
    "HHPERSRV": "childcare and personal services at home",
    "UTILS": "utilities and phone service",
    "HOUSING": "housing",
    "VEHPURCH": "buying vehicles",
    "GASOIL": "fuel",
    "PUBTRANS": "flights, transit and other fares",
    "HLTHINSR": "health insurance",
    "MEDSERVS": "medical services",
    "DRUGS": "medicines",
    "MEDSUPPL": "medical supplies",
    "FEESADM": "outings, memberships and admissions",
    "AUDIO": "TV, music, games and audio gear",
    "READING": "books and reading",
    "CASHCONT": "gifts and donations",
    "TOTALEXP": "everything they buy",
}
GROUPS = {
    "household": {
        "LB0603": "Couples without children",
        "LB0604": "Couples with children",
        "LB0608": "Other married households",
        "LB0609": "Single parents",
        "LB0610": "Singles and other households",
    },
    "age": {
        "LB0402": "Under 25",
        "LB0403": "25 to 34",
        "LB0404": "35 to 44",
        "LB0405": "45 to 54",
        "LB0406": "55 to 64",
        "LB0407": "65 and over",
    },
}
ALL = "LB0101"


def ask(series: list[str]) -> dict[str, dict[str, float]]:
    year = date.today().year
    body = json.dumps({"seriesid": series, "startyear": str(year - 2), "endyear": str(year)})
    request = urllib.request.Request(
        API, body.encode(), {"Content-Type": "application/json", "User-Agent": "Manifest"}
    )
    with urllib.request.urlopen(request, timeout=40) as response:
        answer = json.load(response)
    if answer["status"] != "REQUEST_SUCCEEDED":
        sys.exit(f"BLS refused: {answer['message']}")
    return {
        s["seriesID"]: {d["year"]: float(d["value"]) for d in s["data"] if d["value"] != "-"}
        for s in answer["Results"]["series"]
    }


def main() -> None:
    items = {code: ITEMS[code] for code in sys.argv[1:]} or ITEMS
    groups = [ALL, *(code for cut in GROUPS.values() for code in cut)]
    wanted = [f"CXU{item}{group}M" for item in ("CONSUNIT", *items) for group in groups]
    batches = [wanted[i : i + 25] for i in range(0, len(wanted), 25)]
    with ThreadPoolExecutor(4) as pool:
        found = {k: v for batch in pool.map(ask, batches) for k, v in batch.items()}
    year = max(found[f"CXUCONSUNIT{ALL}M"])

    def value(item: str, group: str) -> float | None:
        return found.get(f"CXU{item}{group}M", {}).get(year)

    homes = {group: value("CONSUNIT", group) for group in groups}
    out = {"year": int(year), "households": round(homes[ALL] * 1000), "spending": {}}
    if items is not ITEMS:
        kept = json.loads(OUT.read_text())
        if kept["year"] != out["year"]:
            sys.exit(f"{year} is out: refresh every item, so the years match")
        out["spending"] = kept["spending"]
    for item, label in items.items():
        average = value(item, ALL)
        if average is None:
            print(f"skipped {item}: not published")
            continue
        total = average * homes[ALL] * 1000
        cuts = {}
        for cut, codes in GROUPS.items():
            parts = {
                name: round((value(item, code) or 0) * homes[code] * 1000)
                for code, name in codes.items()
            }
            # Averages are rounded and tiny groups are withheld, so allow a small gap, not a hole.
            gap = abs(sum(parts.values()) / total - 1)
            if gap > 0.03 or not all(parts.values()):
                print(f"skipped {item} by {cut}: parts miss the total by {gap:.1%}")
                continue
            cuts[cut] = parts
        if cuts:
            out["spending"][item] = {"label": label, "total": round(total), **cuts}
    OUT.write_text(json.dumps(out, indent=1) + "\n")
    print(f"wrote {len(out['spending'])} kinds of spending for {year}")


if __name__ == "__main__":
    main()
