#!/usr/bin/env python3
"""Refresh what US employers pay people, by job, for the market size of ideas about work (ADR 0031).

    python3 scripts/update_job_wages.py

Reads the Occupational Employment and Wage Statistics through the public BLS API (no key, 25
requests a day; this uses about 8) and writes backend/app/services/ideas/job_wages.json. BLS
publishes once a year, so the numbers ship with the code instead of being fetched per search.
"""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from update_consumer_spending import ask

OUT = Path(__file__).resolve().parents[1] / "backend/app/services/ideas/job_wages.json"
ALL = "000000"
# Major group -> (name, the jobs in it a founder is likely to build for). SOC 2018 codes.
JOBS = {
    "110000": (
        "management",
        {
            "111021": "General and operations managers",
            "112021": "Marketing managers",
            "112022": "Sales managers",
            "113031": "Financial managers",
            "119021": "Construction managers",
            "119051": "Food service managers",
            "119111": "Medical and health services managers",
            "119141": "Property managers",
        },
    ),
    "130000": (
        "business and finance",
        {
            "131071": "HR specialists",
            "131082": "Project managers",
            "131111": "Management consultants",
            "131161": "Market research and marketing specialists",
            "132011": "Accountants and auditors",
            "132051": "Financial analysts",
            "132052": "Personal financial advisors",
        },
    ),
    "150000": (
        "computing and math",
        {
            "151211": "Systems analysts",
            "151212": "Information security analysts",
            "151232": "User support specialists",
            "151244": "Network and systems administrators",
            "151252": "Software developers",
            "151253": "Software testers",
            "151254": "Web developers",
            "152051": "Data scientists",
        },
    ),
    "170000": (
        "architecture and engineering",
        {
            "171011": "Architects",
            "172051": "Civil engineers",
            "172071": "Electrical engineers",
            "172112": "Industrial engineers",
            "172141": "Mechanical engineers",
        },
    ),
    "190000": (
        "science",
        {
            "191042": "Medical scientists",
            "192031": "Chemists",
            "193033": "Clinical and counseling psychologists",
        },
    ),
    "210000": (
        "community and social service",
        {
            "211012": "School and career counselors",
            "211018": "Mental health counselors",
            "211021": "Child and family social workers",
        },
    ),
    "230000": ("law", {"231011": "Lawyers", "232011": "Paralegals and legal assistants"}),
    "250000": (
        "education",
        {
            "252021": "Elementary school teachers",
            "252022": "Middle school teachers",
            "252031": "High school teachers",
            "253041": "Tutors",
            "259045": "Teaching assistants",
        },
    ),
    "270000": (
        "arts, media and sport",
        {
            "271024": "Graphic designers",
            "272022": "Coaches and scouts",
            "273031": "PR specialists",
            "273043": "Writers and authors",
            "274021": "Photographers",
            "274032": "Film and video editors",
        },
    ),
    "290000": (
        "health care",
        {
            "291051": "Pharmacists",
            "291123": "Physical therapists",
            "291141": "Registered nurses",
            "291171": "Nurse practitioners",
            "292061": "Licensed practical nurses",
        },
    ),
    "310000": (
        "health care support",
        {
            "311120": "Home health and personal care aides",
            "319091": "Dental assistants",
            "319092": "Medical assistants",
        },
    ),
    "330000": (
        "protective services",
        {
            "333051": "Police officers",
            "339032": "Security guards",
        },
    ),
    "350000": (
        "food service",
        {
            "352014": "Restaurant cooks",
            "353023": "Fast food and counter workers",
            "353031": "Waiters and waitresses",
        },
    ),
    "370000": (
        "cleaning and grounds care",
        {
            "372011": "Janitors and cleaners",
            "372012": "Housekeepers",
            "373011": "Landscapers",
        },
    ),
    "390000": (
        "personal care",
        {
            "395012": "Hairdressers and stylists",
            "399011": "Childcare workers",
            "399031": "Fitness trainers",
        },
    ),
    "410000": (
        "sales",
        {
            "412011": "Cashiers",
            "412031": "Retail salespeople",
            "413021": "Insurance agents",
            "413091": "Business services sales reps",
            "419022": "Real estate agents",
        },
    ),
    "430000": (
        "office and administrative work",
        {
            "433031": "Bookkeepers",
            "434051": "Customer service reps",
            "436014": "Secretaries and administrative assistants",
            "439061": "Office clerks",
        },
    ),
    "450000": ("farming, fishing and forestry", {"452092": "Farm and greenhouse workers"}),
    "470000": (
        "construction",
        {
            "472031": "Carpenters",
            "472061": "Construction laborers",
            "472111": "Electricians",
            "472152": "Plumbers",
        },
    ),
    "490000": (
        "installation and repair",
        {
            "493023": "Car mechanics",
            "499021": "Heating and cooling technicians",
            "499071": "Maintenance workers",
        },
    ),
    "510000": ("production", {"514121": "Welders", "519061": "Quality inspectors"}),
    "530000": (
        "transport and warehousing",
        {
            "533032": "Truck drivers",
            "533033": "Delivery drivers",
            "537065": "Stockers and packers",
        },
    ),
}


def main() -> None:
    codes = [ALL, *(code for group, (_, jobs) in JOBS.items() for code in (group, *jobs))]
    series = {(c, kind): f"OEUN0000000000000{c}{kind}" for c in codes for kind in ("01", "04")}
    wanted = list(series.values())
    batches = [wanted[i : i + 25] for i in range(0, len(wanted), 25)]
    with ThreadPoolExecutor(3) as pool:
        found = {k: v for batch in pool.map(ask, batches) for k, v in batch.items()}
    year = max(found[series[ALL, "01"]])

    def wages(code: str) -> int | None:
        people, mean = (found.get(series[code, kind], {}).get(year) for kind in ("01", "04"))
        return round(people * mean) if people and mean else None

    out = {"year": int(year), "total": wages(ALL), "groups": {}}
    for group, (label, jobs) in JOBS.items():
        paid = {code: {"label": name, "wages": wages(code)} for code, name in jobs.items()}
        for code in [code for code, job in paid.items() if not job["wages"]]:
            print(f"skipped {code} {paid.pop(code)['label']}: not published")
        total = wages(group)
        if not total or sum(job["wages"] for job in paid.values()) > total:
            print(f"skipped {group} {label}: its jobs don't fit its total")
            continue
        out["groups"][group] = {"label": label, "total": total, "jobs": paid}
    OUT.write_text(json.dumps(out, indent=1) + "\n")
    print(f"wrote {len(out['groups'])} groups of jobs for {year}")


if __name__ == "__main__":
    main()
