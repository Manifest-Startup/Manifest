"""Deeper public data for the idea landscape: government money, health records, developer
usage, public interest and incumbents' revenue. Free, keyless, fixed hosts.

- USAspending.gov: federal grants and contracts whose description matches the idea.
- ClinicalTrials.gov: registered clinical studies on it (health ideas).
- openFDA: FDA 510(k) device clearances whose device name matches (medical devices).
- npm: developer packages naming the idea, with weekly downloads: developer demand, not a
  competitor list (popular packages are often installed by other tools).
- SEC XBRL company concepts: annual revenue and growth of the public companies found.
- Wikimedia page views: readership trend of the Wikipedia article about the idea.

Only search words taken from the note are sent; never anything about the person.
"""

from __future__ import annotations

import asyncio
import os
import re
from datetime import date, timedelta
from urllib.parse import quote, unquote, urlparse

import httpx
from app.services.ideas.landscape_base import LandscapeItem, _clip, _compact, _year, title_case
from app.services.ideas.market_sources import SEC_USER_AGENT, _phrase
from app.utils.logger import logger

NPM_MIN_WEEKLY_DOWNLOADS = 1000
REVENUE_LOOKUPS = 3
_REVENUE_TAGS = (
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet",
)


def _sentence_case(text: str | None) -> str | None:
    """Government records often shout: 'EXPANDED FOOD AND NUTRITION' -> 'Expanded food and nutrition'."""
    if not text:
        return None
    letters = [c for c in text if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.8:
        text = text.lower()
        text = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)
    return text


def _purpose(text: str | None, limit: int = 110) -> str:
    """An award's description, cut at a word boundary: what it pays for, not its whole abstract."""
    text = re.sub(r"\s+", " ", _sentence_case(text) or "").strip()
    text = re.sub(r"^[\w-]*\d[\w-]*!\s*", "", text)  # order numbers: "8510219502!dog food"
    text = text[:1].upper() + text[1:]
    if len(text) <= limit:
        return text.rstrip(".") + "." if text else "no description given."
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:-–— ")
    return f"{cut}…"


def _money(value: float) -> str:
    for size, suffix in ((1e9, "B"), (1e6, "M"), (1e3, "k")):
        if abs(value) >= size:
            return f"${value / size:.1f}{suffix}".replace(".0", "")
    return f"${value:,.0f}"


def _organisation(name: str | None) -> str:
    name = (name or "").strip()
    if name.isupper():
        name = title_case(name)
        name = re.sub(r"(?<!^)\b(Of|The|And|For|In|At)\b", lambda m: m.group(1).lower(), name)
        if name.endswith(", the"):  # "Trustees of the University, The" -> "The Trustees of…"
            name = "The " + name[: -len(", the")]
    return name or "Recipient"


# ------------------------------ USAspending --------------------------------

_AWARD_GROUPS = {"grant": ["02", "03", "04", "05"], "contract": ["A", "B", "C", "D"]}


async def federal_awards(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    start = (date.today() - timedelta(days=365 * 6)).isoformat()

    async def group(label: str, codes: list[str]) -> list[LandscapeItem]:
        response = await client.post(
            "https://api.usaspending.gov/api/v2/search/spending_by_award/",
            json={
                "filters": {
                    "keywords": [query],
                    "award_type_codes": codes,
                    "time_period": [{"start_date": start, "end_date": date.today().isoformat()}],
                },
                "fields": [
                    "Award ID",
                    "Recipient Name",
                    "Award Amount",
                    "Description",
                    "Awarding Agency",
                    "Start Date",
                    "generated_internal_id",
                ],
                "limit": 8,
                "sort": "Award Amount",
                "order": "desc",
            },
        )
        response.raise_for_status()
        items = []
        for award in response.json().get("results", []):
            amount = float(award.get("Award Amount") or 0)
            agency = award.get("Awarding Agency")
            year = _year(award.get("Start Date"))
            award_id = award.get("generated_internal_id")
            lead = f"Federal {label} of {_money(amount)}" + (
                f" from the {agency}" if agency else ""
            )
            lead += f" ({year})" if year else ""
            items.append(
                LandscapeItem(
                    kind="grant",
                    title=_organisation(award.get("Recipient Name")),
                    source="USAspending",
                    url=f"https://www.usaspending.gov/award/{award_id}" if award_id else None,
                    snippet=f"{lead}: {_purpose(award.get('Description'))}",
                    year=year,
                    metric=f"{_money(amount)} federal {label}",
                )
            )
        return items

    grants, contracts = await asyncio.gather(*(group(k, v) for k, v in _AWARD_GROUPS.items()))
    return grants + contracts


# ---------------------------- ClinicalTrials.gov ---------------------------


async def clinical_trials(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://clinicaltrials.gov/api/v2/studies",
        params={
            "query.term": query,
            "pageSize": 10,
            "fields": "NCTId,BriefTitle,OverallStatus,StartDate,LeadSponsorName,BriefSummary",
        },
    )
    response.raise_for_status()
    items = []
    for study in response.json().get("studies", []):
        section = study.get("protocolSection") or {}
        ident = section.get("identificationModule") or {}
        status = section.get("statusModule") or {}
        sponsor = ((section.get("sponsorCollaboratorsModule") or {}).get("leadSponsor") or {}).get(
            "name"
        )
        summary = (section.get("descriptionModule") or {}).get("briefSummary")
        state = (status.get("overallStatus") or "").replace("_", " ").capitalize() or None
        nct = ident.get("nctId")
        items.append(
            LandscapeItem(
                kind="trial",
                title=ident.get("briefTitle") or "Clinical study",
                source="ClinicalTrials.gov",
                url=f"https://clinicaltrials.gov/study/{nct}" if nct else None,
                snippet=_clip(summary),
                year=_year((status.get("startDateStruct") or {}).get("date")),
                metric=" · ".join(x for x in (state, _clip(sponsor, 50)) if x) or None,
            )
        )
    return items


# --------------------------------- openFDA ---------------------------------


async def fda_devices(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    phrase = _phrase(query)
    if " " not in phrase:  # one word ("monitor") matches thousands of unrelated devices
        return []
    response = await client.get(
        "https://api.fda.gov/device/510k.json",
        params={"search": f'device_name:"{phrase}"', "limit": 8, "sort": "decision_date:desc"},
    )
    if response.status_code == 404:  # openFDA answers "no matches" with 404
        return []
    response.raise_for_status()
    items = []
    for device in response.json().get("results", []):
        k_number = device.get("k_number")
        applicant = _organisation(device.get("applicant"))
        decided = device.get("decision_date")
        items.append(
            LandscapeItem(
                kind="regulation",
                title=(device.get("device_name") or "Device").strip().capitalize(),
                source="openFDA",
                url=(
                    f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID={k_number}"
                    if k_number
                    else None
                ),
                snippet=f"FDA 510(k) clearance {k_number or ''} to {applicant}.".replace("  ", " "),
                year=_year(decided),
                metric=f"FDA 510(k) clearance · {applicant}",
            )
        )
    return items


# ----------------------------------- npm -----------------------------------


def _names_the_idea(package: dict, query: str) -> bool:
    """npm search matches loosely; a package counts only if its name or description says the phrase."""
    phrase = _phrase(query).lower()
    text = f"{package.get('name', '')} {package.get('description') or ''}".lower()
    return phrase in re.sub(r"[-_.]", " ", text)


async def npm_packages(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    if " " not in _phrase(query):  # one word ("flags") names thousands of unrelated packages
        return []
    response = await client.get(
        "https://registry.npmjs.org/-/v1/search", params={"text": query, "size": 10}
    )
    response.raise_for_status()
    packages = [o.get("package") or {} for o in response.json().get("objects", [])]
    packages = [p for p in packages if _names_the_idea(p, query)]
    names = [p["name"] for p in packages if p.get("name") and not p["name"].startswith("@")]
    if not names:
        return []
    counts = await client.get(f"https://api.npmjs.org/downloads/point/last-week/{','.join(names)}")
    counts.raise_for_status()
    rows = counts.json() or {}
    if len(names) == 1:  # a single package answers without the name map
        rows = {names[0]: rows}
    weekly = {name: int((row or {}).get("downloads") or 0) for name, row in rows.items()}
    items = []
    for package in packages:
        downloads = weekly.get(package.get("name") or "", 0)
        if downloads < NPM_MIN_WEEKLY_DOWNLOADS:  # real use only, not abandoned experiments
            continue
        links = package.get("links") or {}
        items.append(
            LandscapeItem(
                kind="adoption",
                title=package["name"],
                source="npm",
                url=links.get("homepage") or links.get("npm"),
                snippet=_clip(package.get("description")),
                year=_year(package.get("date")),
                metric=f"{_compact(downloads)} weekly downloads",
            )
        )
    return items


# ---------------------------- SEC XBRL revenue -----------------------------

_CIK_IN_URL = re.compile(r"/edgar/data/(\d+)/")


async def _annual_revenue(client: httpx.AsyncClient, cik: int) -> list[tuple[int, float]]:
    for tag in _REVENUE_TAGS:
        response = await client.get(
            f"https://data.sec.gov/api/xbrl/companyconcept/CIK{cik:010d}/us-gaap/{tag}.json",
            headers={"User-Agent": SEC_USER_AGENT},
        )
        if response.status_code == 404:
            continue
        response.raise_for_status()
        years = {}
        for fact in (response.json().get("units") or {}).get("USD", []):
            frame = fact.get("frame") or ""
            if re.fullmatch(r"CY\d{4}", frame):
                years[int(frame[2:])] = float(fact.get("val") or 0)
        if years:
            return sorted(years.items())
    return []


async def add_company_revenue(client: httpx.AsyncClient, items: list[LandscapeItem]) -> bool:
    """Add the latest annual revenue and its growth to the public companies found."""
    companies = [i for i in items if i.kind == "company" and _CIK_IN_URL.search(i.url or "")]
    companies = companies[:REVENUE_LOOKUPS]
    if not companies:
        return True
    results = await asyncio.gather(
        *(_annual_revenue(client, int(_CIK_IN_URL.search(c.url).group(1))) for c in companies),
        return_exceptions=True,
    )
    answered = False
    for company, years in zip(companies, results, strict=True):
        if isinstance(years, Exception):
            logger.warning(
                "[landscape] revenue lookup failed", extra={"exception.message": str(years)[:200]}
            )
            continue
        answered = True
        if not years or years[-1][0] < date.today().year - 3 or years[-1][1] <= 0:
            continue
        (year, revenue), previous = years[-1], dict(years).get(years[-1][0] - 1)
        growth = (
            f", {'up' if revenue >= previous else 'down'} "
            f"{abs(round((revenue - previous) / previous * 100))}% on {year - 1}"
            if previous
            else ""
        )
        company.snippet = f"{company.snippet} Revenue {_money(revenue)} in {year}{growth}."
        company.metric = f"Revenue {_money(revenue)} ({year})"
    return answered


# ---------------------------- Papers by year -------------------------------

MIN_PAPERS = 100


def openalex_key() -> dict[str, str]:
    """OpenAlex answers about 100 searches a day without a key; a free key allows more."""
    key = os.getenv("OPENALEX_API_KEY", "").strip()
    return {"api_key": key} if key else {}


async def papers_by_year(client: httpx.AsyncClient, terms: list[str]) -> list[LandscapeItem]:
    """How many papers mention the topic each full year, for the first phrase researchers use."""
    last = date.today().year - 1

    async def count(phrase: str) -> list[list]:
        response = await client.get(
            "https://api.openalex.org/works",
            params={
                "filter": f'title_and_abstract.search:"{phrase}"',
                "group_by": "publication_year",
                **openalex_key(),
            },
        )
        response.raise_for_status()
        found = {str(g.get("key")): int(g.get("count") or 0) for g in response.json()["group_by"]}
        return [[str(year), found.get(str(year), 0)] for year in range(last - 9, last + 1)]

    # One word ("kitchen") is too broad to say anything about the idea.
    # Asked one at a time: OpenAlex allows few searches a day.
    for phrase in [term for term in terms if " " in term][:3]:
        years = await count(phrase)
        if sum(n for _, n in years) < MIN_PAPERS:
            continue
        before, latest = years[-2][1], years[-1][1]
        return [
            LandscapeItem(
                kind="signal",
                title=f"{latest:,} papers mentioned “{phrase}” in {last}",
                source="OpenAlex by year",
                url="https://openalex.org/works?filter="
                + quote(f'title_and_abstract.search:"{phrase}"'),
                snippet=f"There were {before:,} the year before.",
                year=last,
                topic=phrase,
                series=years,
            )
        ]
    return []


# ---------------------------- Wikipedia interest ---------------------------


def _article(url: str | None) -> str | None:
    path = urlparse(url or "").path
    return unquote(path.removeprefix("/wiki/")) if path.startswith("/wiki/") else None


async def wikipedia_interest(
    client: httpx.AsyncClient, items: list[LandscapeItem]
) -> list[LandscapeItem]:
    """Monthly readership of the most relevant Wikipedia article, last 12 months against the 12 before."""
    article = next(
        (_article(i.url) for i in items if i.source == "Wikipedia" and _article(i.url)), None
    )
    if not article:
        return []
    first_of_month = date.today().replace(day=1)
    start = first_of_month.replace(year=first_of_month.year - 2)
    response = await client.get(
        "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/"
        f"all-access/user/{quote(article, safe='')}/monthly/"
        f"{start:%Y%m}0100/{first_of_month - timedelta(days=1):%Y%m%d}00"
    )
    response.raise_for_status()
    rows = response.json().get("items", [])
    views = [int(row.get("views") or 0) for row in rows]
    if len(views) < 24:
        return []
    before, recent = sum(views[-24:-12]), sum(views[-12:])
    if not before or not recent:
        return []
    change = round((recent - before) / before * 100)
    title = article.replace("_", " ")
    return [
        LandscapeItem(
            kind="signal",
            title=f"“{title}” on Wikipedia: {_compact(round(recent / 12))} readers a month",
            source="Wikipedia page views",
            url=f"https://pageviews.wmcloud.org/?pages={quote(article)}&range=latest-730",
            snippet=(
                f"{_compact(recent)} views in the last 12 months, "
                f"{'up' if change >= 0 else 'down'} {abs(change)}% on the 12 months before."
            ),
            year=date.today().year,
            metric=f"{'+' if change >= 0 else ''}{change}% year on year",
            topic=title,
            series=[
                [f"{str(row.get('timestamp') or '')[:4]}-{str(row.get('timestamp') or '')[4:6]}", n]
                for row, n in zip(rows[-24:], views[-24:], strict=True)
            ],
        )
    ]
