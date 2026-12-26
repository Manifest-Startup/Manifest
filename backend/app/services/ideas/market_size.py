"""The money an idea touches (TAM), its customers' part (SAM) and a sliver for scale (SOM).

An idea for homes is measured by what US households spend, an idea for work by what US employers
pay the people who do that work. The dollars are the Bureau of Labor Statistics' own
(``consumer_spending.json`` and ``job_wages.json``, refreshed once a year by the scripts named
``update_*``). The note, or AI reading it, only picks which published numbers apply. When it names
no market or no customers, the widest measure is shown and the picture says so.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.services.ideas.landscape_base import LandscapeItem

SOURCE = "Bureau of Labor Statistics"
URL = "https://www.bls.gov/cex/tables.htm"
WAGES_URL = "https://www.bls.gov/oes/"
REACH = 1000  # one household in this many: for scale, never a forecast

# Words in a note -> the kind of household spending they are about.
_SPENDING = {
    "FOODHOME": r"grocer\w*|pantry|recipes?|meal ?(plan|prep)\w*|cook\w*|supermarket|kitchen",
    "FOODAWAY": r"restaurants?|takeout|takeaway|food delivery|dining|cafes?|coffee shops?",
    "ALCBEVG": r"wines?|beers?|cocktails?|whiske?y",
    "PETS": r"pets?|dogs?|cats?|puppy|puppies|veterinar\w*",
    "EDUCATN": r"tutor\w*|homework|language learning|learn a language|online courses?|college"
    r"|schools?|students?|exams?",
    "PERSCARE": r"skin ?care|hair ?(care|cut\w*|styl\w*)|salons?|makeup|cosmetics?|beauty",
    "APPAREL": r"cloth(es|ing)|fashion|outfits?|wardrobes?|shoes|sneakers",
    "HHFURNSH": r"furniture|home decor|interior design\w*|appliances?",
    "HHPERSRV": r"child ?care|babysit\w*|nann(y|ies)|day ?care|elder ?care|caregivers?",
    "UTILS": r"electricity bills?|energy bills?|utilit(y|ies)|phone plans?|water bills?",
    "HOUSING": r"rent(al|ers?|ing)?|apartments?|tenants?|mortgages?|home ?buy\w*|roommates?",
    "VEHPURCH": r"car (buying|shopping|dealers?)|used cars?|buy a car",
    "PUBTRANS": r"flights?|airfares?|travel\w*|trips?|transit|commut\w*",
    "HLTHINSR": r"health insurance|health plans?",
    "MEDSERVS": r"doctors?|therap(y|ists?)|dentists?|telehealth|physical therapy",
    "DRUGS": r"medications?|medicines?|prescriptions?|pharmac(y|ies)|vitamins?|supplements?",
    "MEDSUPPL": r"cpap|hearing aids?|glasses|eyewear|medical devices?|glucose monitors?|wheelchairs?",
    "FEESADM": r"gyms?|concerts?|museums?|sports leagues?|fitness class\w*|event tickets?",
    "READING": r"books?|novels?|magazines?|book clubs?",
    "CASHCONT": r"charit(y|ies)|donat\w*|fundrais\w*",
}
# Words in a note -> the households it is for. The first match wins.
_PEOPLE = (
    ("household", ("Single parents",), r"single (mom|dad|mother|father|parent)s?"),
    ("age", ("65 and over",), r"seniors?|elderly|retire(d|es|ment)|older (adults?|people)"),
    ("age", ("Under 25",), r"college|gen z|undergrad\w*|teen(s|agers?)?"),
    ("age", ("25 to 34",), r"young (adults?|professionals?)|twenty-?somethings?"),
    (
        "household",
        ("Couples with children", "Single parents"),
        r"famil(y|ies)|parents?|kids?|child(ren)?|toddlers?|bab(y|ies)|moms?|dads?",
    ),
    ("household", ("Couples without children",), r"couples?|newlyweds?"),
    ("household", ("Singles and other households",), r"liv(e|ing) alone|singles|bachelors?"),
)
# Households' spending says nothing about what a business would pay.
_FOR_BUSINESS = re.compile(
    r"\b(b2b|business(es)?|compan(y|ies)|enterprises?|employers?|developers?|startups?|founders?"
    r"|clinics|hospitals|agencies|restaurant owners?|landlords?|sales teams?|payroll|invoic\w*|staff"
    r"|(small|local|independent) (restaurants?|shops?|stores?|salons?|gyms?|farms?))\b",
    re.IGNORECASE,
)


# Words in a note -> the jobs it is for. "150000" is a whole group.
_JOBS = {
    "152051": r"data scien\w*|machine learning|ML|kaggle|AI (models?|systems?|research\w*)"
    r"|data analy\w*",
    "151252": r"developers?|programmers?|software engineer\w*|codebases?|pull requests?|repos?"
    r"|repositor(y|ies)|coding|APIs?|SaaS",
    "151212": r"cyber ?security|infosec|security (teams?|analysts?)|vulnerabilit\w*",
    "151232": r"help ?desks?|IT support",
    "111021": r"small business(es)?|business owners?|founders?|startups?|operations managers?",
    "112021": r"marketers?|marketing|ad campaigns?|brands?",
    "112022": r"sales (teams?|reps?|managers?|pipelines?)|CRM|B2B sales",
    "119141": r"landlords?|property manage\w*",
    "119051": r"restaurant owners?|restaurants that|restaurant (staff|managers?|kitchens?)",
    "131071": r"HR|human resources|recruit\w*|hiring|employee onboarding",
    "131082": r"project manage\w*",
    "132011": r"accountants?|accounting|audit(s|ors?|ing)?|payroll|tax prep\w*",
    "433031": r"bookkeep\w*|invoic\w*|receipts for (business|expenses)",
    "132052": r"financial advis\w*",
    "171011": r"architects?|blueprints?",
    "170000": r"(civil|mechanical|electrical|structural) engineer\w*|CAD",
    "191042": r"clinical trials?|biotech|drug discovery|lab(oratory)? (work|teams?|notebooks?)",
    "211018": r"counsell?ors?|therapists",
    "231011": r"lawyers?|attorneys?|law firms?|legal (work|teams?|documents?)|contracts?",
    "250000": r"teachers?|classrooms?|lesson plans?|educators?",
    "271024": r"(graphic|product|UX|UI) designers?|design teams?",
    "274032": r"video (editors?|editing)|film ?makers?|youtubers?|creators?",
    "273043": r"writers?|authors?|journalists?|newsletters?|copywrit\w*",
    "291141": r"nurses?|nursing",
    "290000": r"clinics?|hospitals?|physicians?|patient records?|clinicians?",
    "311120": r"home (health )?aides?|care agencies",
    "419022": r"realtors?|real estate agents?|brokers?",
    "413021": r"insurance agents?",
    "434051": r"customer (support|service)|call cent(er|re)s?|support tickets?",
    "395012": r"hairdressers?|stylists?|barbers?",
    "399031": r"personal trainers?|gym owners?|coaches",
    "470000": r"contractors?|construction|builders?",
    "490000": r"repair (shops?|technicians?)|mechanics?|HVAC",
    "510000": r"factor(y|ies)|manufactur\w*",
    "533032": r"truck(ers?|ing)|freight|fleets?",
    "533033": r"couriers?|delivery drivers?|last.mile",
    "537065": r"warehouses?|fulfil?lment",
    "450000": r"farm(s|ers?|ing)|agricultur\w*|crops?",
}


@lru_cache(maxsize=1)
def _wages() -> dict:
    return json.loads(Path(__file__).with_name("job_wages.json").read_text())


@lru_cache(maxsize=1)
def _survey() -> dict:
    return json.loads(Path(__file__).with_name("consumer_spending.json").read_text())


def _words(pattern: str, text: str) -> list[re.Match]:
    return list(re.finditer(rf"\b({pattern})\b", text, re.IGNORECASE))


def _most_said(kinds: dict[str, str], text: str) -> str | None:
    """The kind mentioned in the most different ways; the one mentioned first breaks a tie."""
    found = []
    for kind, pattern in kinds.items():
        if hits := _words(pattern, text):
            ways = len({hit.group(0).lower() for hit in hits})
            found.append((-ways, hits[0].start(), kind))
    return min(found)[2] if found else None


def _spending(text: str) -> str | None:
    return _most_said({k: v for k, v in _SPENDING.items() if k in _survey()["spending"]}, text)


def choices() -> str:
    """What AI may pick from, for its prompt: codes and names only."""
    homes = [f"{code} {item['label']}" for code, item in _survey()["spending"].items()]
    jobs = [
        f"{code} {name}"
        for group, known in _wages()["groups"].items()
        for code, name in (
            (group, f"all {known['label']} jobs"),
            *((job, entry["label"]) for job, entry in known["jobs"].items()),
        )
    ]
    survey = _survey()["spending"]["TOTALEXP"]
    who = [*survey["household"], *survey["age"]]
    return (
        f"For homes: {'; '.join(homes)}.\nHouseholds: {'; '.join(who)}.\n"
        f"For work: {'; '.join(jobs)}."
    )


def clean_pick(raw: Any) -> dict[str, Any] | None:
    """AI's choice, only if it names published numbers."""
    if not isinstance(raw, dict):
        return None
    code = str(raw.get("code") or "").split(" ")[0]
    people = [str(name) for name in raw.get("who") or [] if isinstance(name, str)]
    if code in _survey()["spending"] or _job_group(code):
        return {"code": code, "who": people}
    return None


def _job_group(code: str) -> str | None:
    return next(
        (g for g, known in _wages()["groups"].items() if code == g or code in known["jobs"]), None
    )


def market(text: str, pick: dict[str, Any] | None = None) -> LandscapeItem:
    """The published money closest to this idea: AI's ``pick``, else the note's own words."""
    if pick:
        code = pick["code"]
        return job_market(code) if _job_group(code) else _homes(code, text, pick["who"])
    if not _FOR_BUSINESS.search(text) and (item := _spending(text)):
        return _homes(item, text)
    job = _most_said(_JOBS, text)
    if job or _FOR_BUSINESS.search(text):
        return job_market(job)
    return _homes("TOTALEXP", text)


def _largest(parts: list[list]) -> None:
    """No customers named: mark the largest group (2, not 1) so the sizes still show scale."""
    if not any(marked for *_, marked in parts):
        max(parts, key=lambda part: part[1])[2] = 2


def job_market(code: str | None) -> LandscapeItem:
    """What US employers pay the people whose work this is, beside the jobs around them."""
    known = _wages()
    group = known["groups"].get(_job_group(code or "") or "")
    if group is None:  # some business, not said which
        total, label = known["total"], "all jobs"
        ranked = sorted(known["groups"].values(), key=lambda g: -g["total"])[:7]
        parts = [[g["label"][:1].upper() + g["label"][1:], g["total"], 0] for g in ranked]
    else:
        total, label = group["total"], f"{group['label']} jobs"
        jobs = sorted(group["jobs"].items(), key=lambda job: (job[0] != code, -job[1]["wages"]))
        parts = [[job["label"], job["wages"], int(c == code)] for c, job in jobs[:7]]
    parts.append(["Everyone else", total - sum(amount for _, amount, _ in parts), 0])
    named = [name for name, _, marked in parts if marked]
    said = f"US employers paid about {dollars(total)} in wages for {label} in {known['year']}."
    if named:
        paid = dollars(sum(amount for _, amount, marked in parts if marked))
        said += f" The people you describe look closest to {named[0].lower()}, paid {paid} of it."
    others = parts.pop()  # never "the largest group"
    _largest(parts)
    return LandscapeItem(
        kind="market",
        title=f"US wages for {label}",
        source=SOURCE,
        url=WAGES_URL,
        snippet=said,
        year=known["year"],
        metric=f"{dollars(total)} a year",
        topic=label,
        series=[*sorted(parts, key=lambda part: -part[1]), others],
    )


def explain(item: LandscapeItem) -> tuple[str, str]:
    """The picture's heading and what its dollars are, and are not."""
    if item.url == WAGES_URL:
        about = f"This is what employers pay for {item.topic}, not what they spend on tools."
        heading = "Here's the work this touches, in wages"
    else:
        about = f"This is what homes spend on {item.topic}, not on products like yours."
        heading = "Here's who spends it"
    if any(marked == 2 for *_, marked in item.series or []):
        about += " Your note doesn't say exactly who it is for, so I used the largest group."
    return heading, about


def dollars(amount: float) -> str:
    for size, letter in ((1e12, "T"), (1e9, "B"), (1e6, "M")):
        if amount >= size:
            shown = amount / size
            return f"${shown:.0f}{letter}" if shown >= 100 else f"${shown:.1f}{letter}"
    return f"${amount:,.0f}"


def _homes(item: str, text: str, who: list[str] | None = None) -> LandscapeItem:
    """What households spend on ``item``, split by household, with the note's customers marked."""
    survey = _survey()
    spending = survey["spending"][item]
    asked = (
        (cut, tuple(name for name in who or [] if name in spending.get(cut, {})))
        for cut in ("household", "age")
    )
    cut, people = next(
        iter(
            (
                *((cut, names) for cut, names in asked if names),
                *(
                    (cut, people)
                    for cut, people, words in _PEOPLE
                    if who is None and cut in spending and _words(words, text)
                ),
            )
        ),
        ("household" if "household" in spending else "age", ()),
    )
    parts = spending[cut]
    said = (
        f"US households spent about {dollars(spending['total'])} on {spending['label']} "
        f"in {survey['year']}."
    )
    if people:
        who = " and ".join(name.lower() if cut == "household" else name for name in people)
        who = who if cut == "household" else f"households headed by someone {who.lower()}"
        reached = dollars(sum(parts[name] for name in people))
        said += f" The people you describe look closest to {who}, who spent {reached} of it."
    series = [
        [name, amount, int(name in people)]
        for name, amount in sorted(parts.items(), key=lambda part: -part[1])
    ]
    _largest(series)
    return LandscapeItem(
        kind="market",
        title=f"US household spending on {spending['label']}",
        source=SOURCE,
        url=URL,
        snippet=said,
        year=survey["year"],
        metric=f"{dollars(spending['total'])} a year",
        topic=spending["label"],
        series=series,
    )
