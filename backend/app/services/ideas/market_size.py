"""How much US households spend on what an idea touches, and which of them it is for.

The dollars are the Consumer Expenditure Surveys' own (``consumer_spending.json``, refreshed once a
year by ``scripts/update_consumer_spending.py``). The note only picks the kind of spending and the
kind of household; when it names neither, there is no picture rather than a guess.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from app.services.ideas.landscape_base import LandscapeItem

SOURCE = "Bureau of Labor Statistics"
URL = "https://www.bls.gov/cex/tables.htm"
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
    r"|clinics|hospitals|agencies|restaurant owners?|landlords?|sales teams?)\b",
    re.IGNORECASE,
)


@lru_cache(maxsize=1)
def _survey() -> dict:
    return json.loads(Path(__file__).with_name("consumer_spending.json").read_text())


def _words(pattern: str, text: str) -> list[re.Match]:
    return list(re.finditer(rf"\b({pattern})\b", text, re.IGNORECASE))


def _spending(text: str) -> str | None:
    """The kind mentioned in the most different ways; the one mentioned first breaks a tie."""
    found = []
    for item, pattern in _SPENDING.items():
        if item in _survey()["spending"] and (hits := _words(pattern, text)):
            ways = len({hit.group(0).lower() for hit in hits})
            found.append((-ways, hits[0].start(), item))
    return min(found)[2] if found else None


def dollars(amount: float) -> str:
    for size, letter in ((1e12, "T"), (1e9, "B"), (1e6, "M")):
        if amount >= size:
            shown = amount / size
            return f"${shown:.0f}{letter}" if shown >= 100 else f"${shown:.1f}{letter}"
    return f"${amount:,.0f}"


def household_market(text: str) -> LandscapeItem | None:
    """The spending this idea touches, split by household, with the note's customers marked."""
    if _FOR_BUSINESS.search(text) or not (item := _spending(text)):
        return None
    survey = _survey()
    spending = survey["spending"][item]
    cut, people = next(
        (
            (cut, people)
            for cut, people, words in _PEOPLE
            if cut in spending and _words(words, text)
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
    return LandscapeItem(
        kind="market",
        title=f"US household spending on {spending['label']}",
        source=SOURCE,
        url=URL,
        snippet=said,
        year=survey["year"],
        metric=f"{dollars(spending['total'])} a year",
        topic=spending["label"],
        series=[
            [name, amount, int(name in people)]
            for name, amount in sorted(parts.items(), key=lambda part: -part[1])
        ],
    )
