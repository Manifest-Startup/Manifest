"""Idea landscape: keyless public search for competitors, research and discussion."""

import asyncio
from types import SimpleNamespace

import httpx
import pytest
from app.services.ideas import landscape

NOTE = (
    "An app that turns your grocery receipts into a meal plan. It reads the items with OCR, "
    "tracks your pantry and suggests recipes before food expires."
)


APPS = [
    {
        "trackName": "Tiny Meal Planner",
        "trackViewUrl": "https://apps.apple.com/us/app/tiny/id111",
        "description": "A weekly meal plan from your grocery list.",
        "averageUserRating": 4.9,
        "userRatingCount": 4,
        "formattedPrice": "Free",
        "releaseDate": "2025-01-01T00:00:00Z",
        "sellerName": "Tiny Co",
    },
    {
        "trackName": "Big Meal Planner",
        "trackViewUrl": "https://apps.apple.com/us/app/big/id222",
        "description": "Plan meals, build a grocery list and track your pantry.",
        "averageUserRating": 4.4,
        "userRatingCount": 2200,
        "formattedPrice": "Free",
        "releaseDate": "2016-01-01T00:00:00Z",
        "sellerName": "Big Co",
    },
]
REVIEWS = [
    {"im:rating": {"label": "5"}, "title": {"label": "Love it"}, "content": {"label": "Great."}},
    {
        "im:rating": {"label": "1"},
        "title": {"label": "Charged after cancelling"},
        "content": {"label": "I was charged after cancelling the trial."},
    },
]
SEC_HITS = [
    {
        "_id": "0001769210-19-000001:formc.pdf",
        "_source": {
            "display_names": ["MEALTHY, LLC  (CIK 0001769210)"],
            "ciks": ["0001769210"],
            "root_forms": ["C"],
            "file_date": "2022-05-14",
        },
    },
    {
        "_id": "0000910329-24-000002:med-10k.htm",
        "_source": {
            "display_names": ["MEDIFAST INC  (MED)  (CIK 0000910329)"],
            "ciks": ["0000910329"],
            "root_forms": ["10-K"],
            "file_date": "2024-03-01",
        },
    },
]


AWARDS = [
    {
        "Recipient Name": "TRUSTEES OF THE UNIVERSITY OF PENNSYLVANIA, THE",
        "Award Amount": 2_754_825.0,
        "Description": "EXPANDED FOOD AND NUTRITION EDUCATION. MEAL PLANNING ON A GROCERY BUDGET.",
        "Awarding Agency": "Department of Agriculture",
        "Start Date": "2024-09-01",
        "generated_internal_id": "ASST_NON_123",
    }
]
NPM = [
    {
        "package": {
            "name": "meal-plan-kit",
            "description": "Meal plan and grocery list builder",
            "date": "2025-02-01T00:00:00Z",
            "links": {"npm": "https://www.npmjs.com/package/meal-plan-kit"},
        }
    },
    {"package": {"name": "meal-toy", "description": "meal plan grocery experiment"}},
    {"package": {"name": "compatx", "description": "Compatibility helpers for grocery tools"}},
]


def _fake_client(fail: set[str] | None = None) -> httpx.AsyncClient:
    fail = fail or set()

    def handler(request: httpx.Request) -> httpx.Response:
        host = request.url.host
        if host in fail:
            return httpx.Response(503)
        if host == "api.openalex.org":
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "id": "https://openalex.org/W1",
                            "display_name": "Meal planning reduces household food waste",
                            "publication_year": 2024,
                            "cited_by_count": 1,
                            "doi": "https://doi.org/10.1/abc",
                            "primary_location": {"source": {"display_name": "Food Policy"}},
                            "abstract_inverted_index": {"Grocery": [0], "receipts": [1]},
                        },
                        {
                            "id": "https://openalex.org/W2",
                            "display_name": "Medieval sermons",
                            "publication_year": 1990,
                            "cited_by_count": 0,
                        },
                    ]
                },
            )
        if host == "hn.algolia.com":
            return httpx.Response(
                200,
                json={
                    "hits": [
                        {
                            "objectID": "42",
                            "title": "Show HN: Automatic weekly meal planner for your grocery list",
                            "url": "https://example.com/planner",
                            "points": 747,
                            "num_comments": 288,
                            "created_at": "2013-05-01T00:00:00Z",
                        }
                    ]
                },
            )
        if host == "api.github.com":
            return httpx.Response(200, json={"items": []})
        if host == "en.wikipedia.org":
            return httpx.Response(200, json={"pages": []})
        if host == "itunes.apple.com" and request.url.path == "/search":
            return httpx.Response(200, json={"results": APPS})
        if host == "itunes.apple.com" and "customerreviews" in request.url.path:
            return httpx.Response(200, json={"feed": {"entry": REVIEWS}})
        if host == "efts.sec.gov":
            return httpx.Response(200, json={"hits": {"hits": SEC_HITS}})
        if host == "www.federalregister.gov":
            return httpx.Response(200, json={"results": []})
        if host == "web.archive.org":
            return httpx.Response(200, json=[["timestamp"], ["20170420090945"]])
        if host == "api.usaspending.gov":
            return httpx.Response(
                200, json={"results": AWARDS if b'"02"' in request.content else []}
            )
        if host == "clinicaltrials.gov":
            return httpx.Response(200, json={"studies": []})
        if host == "api.fda.gov":
            return httpx.Response(404, json={"error": {"code": "NOT_FOUND"}})
        if host == "registry.npmjs.org":
            return httpx.Response(200, json={"objects": NPM})
        if host == "api.npmjs.org":
            return httpx.Response(
                200, json={"meal-plan-kit": {"downloads": 52000}, "meal-toy": {"downloads": 3}}
            )
        if (
            host == "data.sec.gov"
            and "Revenues" in request.url.path
            and "Contract" not in request.url.path
        ):
            return httpx.Response(
                200,
                json={
                    "units": {
                        "USD": [
                            {"frame": "CY2024", "val": 975_000_000},
                            {"frame": "CY2025", "val": 1_102_000_000},
                            {"frame": "CY2025Q4", "val": 300_000_000},
                        ]
                    }
                },
            )
        if host == "data.sec.gov":
            return httpx.Response(404)
        return httpx.Response(404)

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_extract_terms_puts_phrases_first_and_drops_filler():
    terms = landscape.extract_terms(NOTE, "Receipt to meal plan")
    assert terms[0] == "meal plan"
    assert any("receipt" in term for term in terms)
    assert not {"app", "turns", "the", "your", "reads", "items"} & set(terms)


def test_relevance_matches_word_starts_only():
    item = landscape.LandscapeItem(kind="research", title="Delivery logistics", source="OpenAlex")
    assert landscape.relevance(item, ["live"])[0] == 0
    planned = landscape.LandscapeItem(kind="product", title="Meal planning app", source="GitHub")
    assert landscape.relevance(planned, ["meal plan"])[0] >= 2


def test_results_that_only_share_a_word_are_dropped():
    terms = landscape.extract_terms(
        "A neighborhood tool library: neighbors lend drills and ladders from a shared shed.",
        "Neighborhood tool library",
    )
    item = lambda title, snippet="": landscape.LandscapeItem(  # noqa: E731
        kind="product", title=title, snippet=snippet, source="GitHub"
    )
    kept = landscape._relevant(
        [
            item("shed: a shared editor", "Collaborative library for editors"),
            item("Human genome reference", "A shared library of neighborhood variants"),
            item("Tool library for neighbors", "Lend and borrow drills in your neighborhood"),
        ],
        terms,
    )
    assert [i.title for i in kept] == ["Tool library for neighbors"]


def test_quoted_titles_are_not_quoted_twice():
    assert landscape._quoted('"Shared libraries for towns"') == "“Shared libraries for towns”"


@pytest.mark.asyncio
async def test_search_landscape_keeps_relevant_cited_results():
    async with _fake_client() as client:
        result = await landscape.search_landscape(NOTE, "Receipt to meal plan", client=client)

    titles = [item.title for item in result.items]
    assert "Meal planning reduces household food waste" in titles
    assert "Medieval sermons" not in titles  # off-topic results are filtered out

    launch = next(item for item in result.items if item.source == "Hacker News")
    assert launch.kind == "product"
    assert launch.title == "Automatic weekly meal planner for your grocery list"
    assert launch.metric == "747 points"
    paper = next(item for item in result.items if item.source == "OpenAlex")
    assert paper.metric == "1 citation"
    assert paper.url == "https://doi.org/10.1/abc"
    assert {s.name for s in result.sources} == {
        "OpenAlex",
        "OpenAlex by year",
        "Hacker News",
        "Hacker News comments",
        "GitHub",
        "Wikipedia",
        "App Store",
        "SEC EDGAR",
        "Federal Register",
        "App Store reviews",
        "Wayback Machine",
        "SEC financial data",
        "USAspending",
        "ClinicalTrials.gov",
        "openFDA",
        "npm",
        "Bureau of Labor Statistics",
    }


@pytest.mark.asyncio
async def test_one_source_down_never_blanks_the_landscape():
    async with _fake_client(fail={"api.openalex.org"}) as client:
        result = await landscape.search_landscape(NOTE, client=client)

    status = {s.name: s for s in result.sources}
    assert status["OpenAlex"].ok is False
    assert status["Hacker News"].ok is True
    assert any(item.source == "Hacker News" for item in result.items)


@pytest.mark.asyncio
async def test_custom_query_replaces_note_terms():
    async with _fake_client() as client:
        result = await landscape.search_landscape(NOTE, query="grocery meal planner", client=client)
    assert result.query == "grocery meal planner"
    assert result.terms[0] in {"grocery meal", "meal planner"}


@pytest.mark.asyncio
async def test_resolver_works_without_an_ai_key(monkeypatch):
    from app.graphql.resolvers.ideas import IdeasQuery

    async def fake_search(text, title="", query=None, client=None, angles=None, market=None):
        return landscape.Landscape(
            query="meal plan",
            terms=["meal plan"],
            items=[landscape.LandscapeItem(kind="product", title="Planner", source="GitHub")],
            sources=[landscape.SourceStatus(name="GitHub", ok=True, count=1)],
        )

    class FakeTable:
        def __getattr__(self, _name):
            return lambda *a, **k: self

        def execute(self):
            return SimpleNamespace(
                data=[
                    {
                        "idea_id": "other",
                        "user_id": "someone-else",
                        "title": "Meal plan from receipts",
                        "description": "meal plan grocery",
                        "created_at": "2026-01-01T00:00:00Z",
                        "is_published": True,
                    }
                ]
            )

    monkeypatch.setattr(landscape, "search_landscape", fake_search)
    monkeypatch.setattr("app.graphql.resolvers.ideas.get_current_user_id", lambda request: "me")
    monkeypatch.setattr("app.services.ai.credentials.current_openai_key", lambda: None)
    info = SimpleNamespace(
        context={"request": None, "db": SimpleNamespace(table=lambda _n: FakeTable())}
    )

    result = await IdeasQuery().idea_landscape(info, text=f"{NOTE} unique-{id(info)}")

    assert result.ai_available is False
    assert result.summary_by == "sources"
    assert [item.source for item in result.items] == ["Manifest", "GitHub"]
    assert result.items[0].url == "/ideas/other"
    assert result.summary and all(s.citations for p in result.summary for s in p.sentences)


def _items():
    L = landscape.LandscapeItem
    return [
        L(
            kind="product",
            title="Planner – meal plans from your pantry",
            source="Hacker News",
            url="https://a.example",
            metric="747 points",
        ),
        L(
            kind="research",
            title="Food waste study",
            source="OpenAlex",
            snippet="Shopping frequency drives food waste. More text.",
            year=2025,
        ),
        L(
            kind="discussion",
            title="AI recipe bot suggests chlorine gas",
            source="Hacker News",
            metric="340 points",
        ),
    ]


def test_source_summary_cites_every_sentence_with_real_quotes():
    paragraphs = landscape.summarize_from_sources(_items())
    assert [p.lead for p in paragraphs] == [
        "",
        "",
        "Researchers have looked at this as well",
    ]
    for paragraph in paragraphs:
        for sentence in paragraph.sentences:
            assert sentence.citations
            source = _items()[sentence.citations[0] - 1]
            if sentence.quote:
                assert sentence.quote.lower() in f"{source.title} {source.snippet or ''}".lower()
    assert [p.sentences[0].text for p in paragraphs] == [
        "Planner looks like the most used option nearby",
        "On Hacker News, people discussed “AI recipe bot suggests chlorine gas”",
        "Worth a look: “Food waste study”",
    ]


def test_ai_summary_drops_invented_citations_and_quotes():
    data = {
        "paragraphs": [
            {
                "lead": "Already out there",
                "sentences": [
                    {
                        "text": "Planner exists.",
                        "citations": [1, 99],
                        "quote": "meal plans from your pantry",
                    },
                    {"text": "Made up.", "citations": [2], "quote": "not in the source"},
                ],
            }
        ]
    }
    [paragraph] = landscape._clean_ai_summary(data, _items())
    assert paragraph.sentences[0].citations == [1]
    assert paragraph.sentences[0].quote == "meal plans from your pantry"
    assert paragraph.sentences[1].quote is None


def test_mix_items_alternates_sources():
    mixed = landscape.mix_items(_items())
    assert [i.source for i in mixed] == ["Hacker News", "OpenAlex", "Hacker News"]


def test_placeholder_titles_do_not_steer_the_search():
    terms = landscape.extract_terms(NOTE, "Brand New Idea")
    assert not any("brand" in term for term in terms)
    assert terms == landscape.extract_terms(NOTE, "")


@pytest.mark.asyncio
async def test_market_sources_add_apps_money_complaints_and_launch_years(monkeypatch):
    monkeypatch.delenv("CENSUS_API_KEY", raising=False)
    monkeypatch.delenv("EPO_OPS_KEY", raising=False)
    async with _fake_client() as client:
        result = await landscape.search_landscape(NOTE, "Receipt to meal plan", client=client)
    by_source = {}
    for item in result.items:
        by_source.setdefault(item.source, []).append(item)

    apps = {item.title: item for item in by_source["App Store"]}
    assert apps["Big Meal Planner"].metric == "4.4★ from 2.2k ratings · Free"
    assert apps["Big Meal Planner"].year == 2016

    funding, public = by_source["SEC EDGAR"]
    assert (funding.kind, funding.title) == ("funding", "Mealthy, LLC")
    assert funding.snippet == "Equity crowdfunding offering (Form C, 2022) referencing “meal plan”."
    assert (
        funding.url
        == "https://www.sec.gov/Archives/edgar/data/1769210/000176921019000001/formc.pdf"
    )
    assert (public.kind, public.title) == ("company", "Medifast Inc")

    # Only low ratings, and from the apps most people rate first.
    complaints = by_source["App Store reviews"]
    assert [c.title for c in complaints] == ["Charged after cancelling"] * 2
    assert complaints[0].metric == "1★ review · Big Meal Planner"

    launch = next(i for i in by_source["Hacker News"] if i.kind == "product")
    assert launch.snippet.endswith("Domain first archived in 2017 (Wayback Machine).")
    assert {s.name for s in result.sources}.isdisjoint(
        {"US Census", "European Patent Office"}
    )  # no keys set


@pytest.mark.asyncio
async def test_sec_never_searches_a_single_word():
    from app.services.ideas import market_sources

    async with _fake_client() as client:
        assert await market_sources.sec_filings(client, "library") == []


def test_keyed_sources_join_only_when_their_key_is_set(monkeypatch):
    monkeypatch.delenv("EPO_OPS_KEY", raising=False)
    monkeypatch.setenv("EPO_OPS_SECRET", "secret")
    assert "European Patent Office" not in [s[0] for s in landscape._active_sources()]
    monkeypatch.setenv("EPO_OPS_KEY", "key")  # needs both the key and the secret
    assert "European Patent Office" in [s[0] for s in landscape._active_sources()]


def test_best_industry_needs_two_shared_words():
    from app.services.ideas import market_sources

    rows = [
        ["722", "Food services and drinking places", "1", "1", "1"],
        ["722320", "Caterers", "1", "1", "1"],
        ["532310", "General rental centers", "1", "1", "1"],
    ]
    assert market_sources.best_industry(rows, ["food services", "drinking"])[0] == "722"
    assert market_sources.best_industry(rows, ["tool rental"]) is None


def test_source_summary_covers_money_complaints_market_and_rules():
    L = landscape.LandscapeItem
    items = [
        L(kind="product", title="Big app", source="App Store", metric="4.4★ from 2.2k ratings"),
        L(kind="product", title="Small launch", source="Hacker News", metric="3 points"),
        L(
            kind="funding",
            title="Mealthy, LLC",
            source="SEC EDGAR",
            snippet="Equity crowdfunding offering (Form C, 2022) referencing “meal plan”.",
        ),
        L(
            kind="complaint",
            title="Charged",
            source="App Store reviews",
            snippet="I was charged after cancelling. Never again.",
            metric="1★ review · Big app",
            topic="Big app",
        ),
        L(
            kind="market",
            title="Caterers: 9 US business locations",
            source="US Census",
            snippet="9 US business locations (NAICS 722320, County Business Patterns 2022).",
        ),
        L(
            kind="regulation",
            title="Food labeling",
            source="Federal Register",
            year=2025,
            metric="Rule · FDA",
        ),
    ]
    paragraphs = landscape.summarize_from_sources(items)
    assert [p.lead for p in paragraphs] == [
        "",
        "",
        "There's money moving around this too",
        "People aren't fully happy with what they have",
        "A few rules and patents to know about",
    ]
    assert [[x.text for x in p.sentences] for p in paragraphs] == [
        ["9 US business locations."],
        ["Big app looks like the most used option nearby", "Small launch comes next"],
        ["Mealthy filed to raise money from the public"],
        ["A Big app user wrote “I was charged after cancelling.”"],
        ["Regulators published “Food labeling” in 2025"],
    ]
    # A review the opening already quotes isn't repeated.
    assert len(landscape.summarize_from_sources(items, said={4})) == 4
    for paragraph in paragraphs:
        for sentence in paragraph.sentences:
            source = items[sentence.citations[0] - 1]
            if sentence.quote:
                assert sentence.quote.lower() in f"{source.title} {source.snippet or ''}".lower()


def test_complaints_quote_the_complaint_not_the_polite_opener():
    item = landscape.LandscapeItem(
        kind="complaint",
        title="Almost there",
        source="App Store reviews",
        snippet="The concept for this app is perfect. But it crashes every time I scan a receipt.",
    )
    [sentence] = landscape._say_complaints([(1, item)])
    assert sentence.text.endswith("wrote “But it crashes every time I scan a receipt.”")
    assert sentence.quote in item.snippet


@pytest.mark.asyncio
async def test_public_data_adds_grants_packages_and_revenue():
    async with _fake_client() as client:
        result = await landscape.search_landscape(NOTE, "Receipt to meal plan", client=client)
    by_source = {}
    for item in result.items:
        by_source.setdefault(item.source, []).append(item)

    [grant] = by_source["USAspending"]
    assert grant.title == "The Trustees of the University of Pennsylvania"
    assert grant.metric == "$2.8M federal grant"
    assert grant.snippet.startswith(
        "Federal grant of $2.8M from the Department of Agriculture (2024): Expanded food and"
    )
    assert grant.url == "https://www.usaspending.gov/award/ASST_NON_123"

    # Packages nobody downloads are left out.
    assert [(p.kind, p.title) for p in by_source["npm"]] == [("adoption", "meal-plan-kit")]
    assert by_source["npm"][0].metric == "52k weekly downloads"

    public = next(i for i in by_source["SEC EDGAR"] if i.kind == "company")
    assert public.metric == "Revenue $1.1B (2025)"
    assert public.snippet.endswith("Revenue $1.1B in 2025, up 13% on 2024.")
    assert next(s for s in result.sources if s.name == "openFDA").ok  # 404 means no matches


@pytest.mark.asyncio
async def test_wikipedia_interest_compares_the_last_year_with_the_one_before():
    from app.services.ideas import public_data

    def handler(request):
        views = [100] * 12 + [150] * 12
        return httpx.Response(200, json={"items": [{"views": v} for v in views]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        [signal] = await public_data.wikipedia_interest(
            client,
            [
                landscape.LandscapeItem(
                    kind="concept",
                    title="Meal kit",
                    source="Wikipedia",
                    url="https://en.wikipedia.org/wiki/Meal_kit",
                )
            ],
        )
    assert signal.title == "“Meal kit” on Wikipedia: 150 readers a month"
    assert signal.snippet == "1.8k views in the last 12 months, up 50% on the 12 months before."


def test_idioms_are_not_the_idea():
    terms = ["dog food", "fresh dog"]
    item = lambda title: landscape.LandscapeItem(kind="discussion", title=title, source="HN")  # noqa: E731
    kept = landscape._relevant(
        [item("Eating our own dog food at Cloud9"), item("Fresh dog food delivery startup")], terms
    )
    assert [i.title for i in kept] == ["Fresh dog food delivery startup"]


def test_garbled_abstracts_and_short_reviews_are_skipped():
    L = landscape.LandscapeItem
    scanned = L(
        kind="research",
        title="Feeding",
        source="OpenAlex",
        snippet="The ef fect of the fee ding his to ry of dogs and of the ad di ti on",
    )
    clear = L(kind="research", title="Diets", source="OpenAlex", snippet="Dogs eat more in winter.")
    [papers] = landscape._say_research([(1, scanned), (2, clear)])
    assert papers.citations == [2, 1]  # the readable one leads
    short = L(
        kind="complaint", title="Watch Apple", source="App Store reviews", snippet="Watch Apple"
    )
    assert landscape._say_complaints([(1, short)]) == []


def test_evidence_reads_as_plain_sentences_without_brackets():
    L = landscape.LandscapeItem
    items = [
        L(
            "product",
            "Too Good To Go: End Food Waste",
            "App Store",
            metric="4.9★ from 625.2k ratings",
        ),
        L("product", "Samsung Food: Meal Planner", "App Store", metric="4.8★ from 6.5k ratings"),
        L("product", "MealBoard - Meal Planner", "App Store", metric="4.7★ from 3.3k ratings"),
        L(
            "complaint",
            "Bad",
            "App Store reviews",
            snippet="Не работает, второй и третий день нет.",
        ),
        L(
            "regulation",
            "Sleep feature",
            "openFDA",
            year=2026,
            metric="FDA 510(k) clearance · Acme",
        ),
        L("company", "Know Labs, Inc.", "SEC EDGAR", snippet="IPO registration statement."),
    ]
    paragraphs = landscape.summarize_from_sources(items)
    assert [x.text for p in paragraphs for x in p.sentences] == [
        "Too Good To Go looks like the most used option nearby",
        "Samsung Food and MealBoard come next",
        "It also comes up in filings from Know Labs",
        "The FDA cleared “Sleep feature” in 2026",
    ]


def test_compact_numbers_and_download_traction():
    from app.services.ideas.landscape_base import _compact

    assert _compact(1_744_100) == "1.7M"
    pkg = landscape.LandscapeItem(
        kind="product", title="flags", source="npm", metric="1.7M weekly downloads"
    )
    app = landscape.LandscapeItem(
        kind="product", title="App", source="App Store", metric="4.4★ from 2.2k ratings"
    )
    assert landscape.traction(pkg) == 17_000
    assert landscape.traction(app) == 2_200


def test_github_search_uses_the_server_token_when_set(monkeypatch):
    monkeypatch.setenv("MANIFEST_GITHUB_TOKEN", "test-token")
    assert landscape._github_headers()["Authorization"] == "Bearer test-token"
    monkeypatch.delenv("MANIFEST_GITHUB_TOKEN")
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    assert "Authorization" not in landscape._github_headers()


def test_emoji_are_dropped_from_source_text():
    from app.services.ideas.landscape_base import _clip

    assert _clip("🌴 Gradual feature flags ⛳🧪") == "Gradual feature flags"


def test_live_regressions_garbled_idioms_order_numbers_and_apostrophes():
    from app.services.ideas import public_data
    from app.services.ideas.landscape_base import title_case

    scanned = (
        "The ef fect of the fee ding his to ry of dogs and of the ad di ti on of dif fe rent fat "
        "sour ces (chic ken lard , ra pid har vested sal mon oil)"
    )
    assert landscape._garbled(scanned)
    assert not landscape._garbled(
        "Fresh-frozen dog diets are becoming increasingly popular, but little is known so far "
        "of how it is fed or to whom it goes in the US."
    )
    terms = ["fresh dog", "dog food"]
    item = lambda title: landscape.LandscapeItem(kind="discussion", title=title, source="HN")  # noqa: E731
    for idiom in (
        "Pay for your own dog food",
        "No dog food today – the annual report",
        "Dogfooding at work",
    ):
        assert landscape._idiomatic(item(idiom), terms), idiom
    assert not landscape._idiomatic(item("Fresh dog food delivery startup"), terms)

    assert title_case("HILL'S PET NUTRITION SALES LLC") == "Hill's Pet Nutrition Sales LLC"
    assert public_data._purpose("8510219502!DOG FOOD.") == "Dog food."


def _epo_document(family, country, number, title, applicant="ACME FOODS INC"):
    return {
        "@family-id": family,
        "bibliographic-data": {
            "publication-reference": {
                "document-id": [
                    {
                        "@document-id-type": "docdb",
                        "country": {"$": country},
                        "doc-number": {"$": number},
                        "kind": {"$": "A1"},
                        "date": {"$": "20240307"},
                    },
                    {"@document-id-type": "epodoc", "doc-number": {"$": f"{country}{number}"}},
                ]
            },
            "invention-title": [
                {"@lang": "de", "$": "Essensplan"},
                {"@lang": "en", "$": title},
            ],
            "parties": {
                "applicants": {
                    "applicant": [
                        {
                            "@data-format": "docdb",
                            "applicant-name": {"name": {"$": f"{applicant} [US]"}},
                        },
                        {"@data-format": "original", "applicant-name": {"name": {"$": "x"}}},
                    ]
                }
            },
        },
        "abstract": {"@lang": "en", "p": {"$": "A system that builds a meal plan from receipts."}},
    }


EPO_RESULTS = {
    "ops:world-patent-data": {
        "ops:biblio-search": {
            "ops:search-result": {
                "exchange-documents": [
                    {
                        "exchange-document": _epo_document(
                            "1", "US", "2024071234", "MEAL PLAN FROM RECEIPTS"
                        )
                    },
                    # The same invention filed in Europe: one result per family.
                    {
                        "exchange-document": _epo_document(
                            "1", "EP", "4400001", "Meal plan from receipts"
                        )
                    },
                    {
                        "exchange-document": _epo_document(
                            "2", "WO", "2023123456", "Pantry tracking"
                        )
                    },
                ]
            }
        }
    }
}


@pytest.mark.asyncio
async def test_epo_patents_one_per_family_in_english_with_a_reused_token(monkeypatch):
    from app.services.ideas import market_sources

    monkeypatch.setenv("EPO_OPS_KEY", "key")
    monkeypatch.setenv("EPO_OPS_SECRET", "secret")
    market_sources._epo_token.clear()
    calls = {"token": 0, "search": []}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/auth/accesstoken"):
            calls["token"] += 1
            assert request.headers["authorization"].startswith("Basic ")
            return httpx.Response(200, json={"access_token": "t0k", "expires_in": "1199"})
        assert request.headers["authorization"] == "Bearer t0k"
        calls["search"].append(request.url.params["q"])
        if "nothing" in request.url.params["q"]:
            return httpx.Response(404, text="<fault>No results</fault>")
        return httpx.Response(200, json=EPO_RESULTS)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        found = await market_sources.patents(client, 'meal "plan')
        assert await market_sources.patents(client, "nothing here") == []

    assert calls["token"] == 1
    assert calls["search"][0].startswith('ta="meal plan" and pd within "')
    assert [(p.title, p.metric, p.year) for p in found] == [
        ("Meal plan from receipts", "US2024071234A1 · Acme Foods Inc", 2024),
        ("Pantry tracking", "WO2023123456A1 · Acme Foods Inc", 2024),
    ]
    assert found[0].url == "https://worldwide.espacenet.com/patent/search?q=pn%3DUS2024071234A1"
    assert found[0].snippet == "A system that builds a meal plan from receipts."
    assert found[0].kind == "patent"


NAMED = (
    "Run ML experiments overnight. LabLoop tests every change against a baseline. For a "
    "Kaggle competition, LabLoop automates the experiments."
)


def test_the_ideas_own_made_up_name_does_not_steer_the_search():
    terms = landscape.extract_terms(NAMED, "Labloop")
    assert any("learning" in term for term in terms)
    assert not any("labloop" in term for term in terms)
    # A title made of ordinary words still leads.
    assert "compost" in " ".join(landscape.extract_terms("Turn compost into soil.", "Compost"))


def test_when_nothing_fits_the_whole_note_each_phrase_is_searched(monkeypatch):
    asked = []

    async def nothing(client, query):
        asked.append(query)
        return []

    async def angles(client, phrases):
        asked.append(("alone", *phrases))
        return []

    monkeypatch.setattr(landscape, "_SOURCES", (("OpenAlex", nothing, 4, "filter"),))
    monkeypatch.setattr(landscape, "_search_angles", angles)
    monkeypatch.setattr(landscape, "_follow_ups", _no_follow_ups)
    asyncio.new_event_loop().run_until_complete(landscape.search_landscape(NAMED, "Labloop"))
    phrases = [t for t in landscape.extract_terms(NAMED, "Labloop") if " " in t]
    assert ("alone", *phrases) in asked


async def _no_follow_ups(*_):
    return [], []


def test_an_empty_search_is_not_remembered_and_says_what_went_wrong(monkeypatch):
    from app.graphql.resolvers import ideas

    saved = []

    async def rejected(_):
        raise RuntimeError("OpenAI didn't accept your key (401).")

    async def empty(*_, **__):
        return landscape.Landscape(query="q", terms=["machine learning"])

    monkeypatch.setattr(landscape, "problem_angles", rejected)
    monkeypatch.setattr(landscape, "search_landscape", empty)
    monkeypatch.setattr(ideas, "_get_ai_cache", lambda *_: None)
    monkeypatch.setattr(ideas, "_set_ai_cache", lambda *args: saved.append(args))
    _, problem = asyncio.new_event_loop().run_until_complete(
        ideas._search_cached(NAMED, "Labloop", None, True)
    )
    assert "didn't accept your key" in problem
    assert saved == []


class ResearchDb:
    """Two tables, enough for saved research: one row per idea, and which ideas are public."""

    def __init__(self):
        self.rows, self.public = {}, {"theirs"}

    def table(self, name):
        db, wanted = self, {}

        class Query:
            def __getattr__(self, _):
                return lambda *a, **k: self

            def eq(self, column, value):
                wanted[column] = value
                return self

            def in_(self, column, values):
                wanted[column] = values
                return self

            def upsert(self, row, **_):
                db.rows[row["idea_id"]] = row
                return self

            def execute(self):
                if name == "ideas":
                    ids = wanted.get("idea_id") or []
                    return SimpleNamespace(data=[{"idea_id": i} for i in ids if i in db.public])
                row = db.rows.get(wanted.get("idea_id"))
                return SimpleNamespace(data=[row] if row else [])

        return Query()


@pytest.fixture
def research(monkeypatch):
    """read_landscape on a fake search and AI; ``calls`` counts the work done."""
    from app.graphql.resolvers import ideas

    db, calls = ResearchDb(), []
    ai = {"available": False, "agent": None}

    async def search(*_, **__):
        calls.append("search")
        return landscape.Landscape(query="q", terms=["meal plan"], items=_items()), None

    async def read(*_):
        calls.append("read")
        return {"take": []}, None

    L = landscape.LandscapeItem
    theirs = L(kind="idea", title="Meal plan", source="Manifest", idea_id="theirs")
    monkeypatch.setattr(ideas, "_search_cached", search)
    monkeypatch.setattr(ideas, "_read_cached", read)
    monkeypatch.setattr(ideas, "_published_ideas", lambda *_: [theirs])
    monkeypatch.setattr("app.services.ai.credentials.ai_available", lambda: ai["available"])
    monkeypatch.setattr("app.services.ai.credentials.current_agent_user", lambda: ai["agent"])

    def run(note=NOTE, **kwargs):
        calls.clear()
        kwargs = {"idea_id": "i1", **kwargs}
        found = asyncio.new_event_loop().run_until_complete(
            ideas.read_landscape(db, "me", note, case.title, **kwargs)
        )
        return found, list(calls)

    case = SimpleNamespace(run=run, db=db, ai=ai, title="Meals")
    return case


def test_research_is_saved_with_the_idea_and_not_done_again(research):
    first, work = research.run()
    assert work == ["search"]
    again, work = research.run(NOTE.replace(".", "!") + " And that is it.")
    assert work == []
    assert again == first


def test_a_changed_note_is_researched_again(research):
    research.run()
    changed = NOTE + " It also sells solar panels to schools through county purchasing offices."
    assert research.run(changed)[1] == ["search"]


def test_one_word_that_matters_is_enough_to_research_again(research):
    research.run("An app that tells bakeries what to order for tomorrow.")
    assert research.run("An app that tells dentists what to order for tomorrow.")[1] == ["search"]


def test_a_new_title_is_researched_again(research):
    research.run()
    research.title = "Solar panels"
    assert research.run()[1] == ["search"]


def test_ai_reads_it_once_it_can(research):
    research.run()
    research.ai["available"] = True
    assert research.run()[1] == ["search", "read"]
    assert research.run()[1] == []


def test_an_idea_made_private_since_is_not_shown(research):
    research.run()
    research.db.public.clear()
    assert research.run()[1] == ["search"]


def test_a_different_search_is_neither_kept_nor_answered_from_the_saved_one(research):
    research.run()
    saved = dict(research.db.rows)
    assert research.run(query="solar")[1] == ["search"]
    assert research.db.rows == saved


def test_research_that_ai_failed_to_read_waits_unless_an_agent_connects(research):
    research.run()
    row = research.db.rows["i1"]["research"]
    row.update(problem="AI couldn't read these.", ai=True, agent=False)
    research.ai["available"] = True
    assert research.run()[1] == []
    research.ai["agent"] = "me"
    assert research.run()[1] == ["search", "read"]


def test_reviews_come_from_known_apps_when_the_closest_ones_are_new(monkeypatch):
    def app(title, ratings, url):
        metric = f"4.8★ from {ratings} ratings · Free"
        return landscape.LandscapeItem("product", title, "App Store", url, metric=metric)

    new = app("Koi: Calm Habit Tracker", "13", "u/1")
    found = [new, app("Habit Tracker", "150.1k", "u/2"), app("Sudoku", "900k", "u/3")]
    asked = []

    async def app_store(client, query):
        return found if query == "habit tracker" else [new]

    async def app_reviews(client, apps):
        asked.extend(item.title for item in apps)
        return []

    async def nothing(*_):
        return []

    monkeypatch.setattr(landscape.market_sources, "app_store", app_store)
    monkeypatch.setattr(landscape.market_sources, "app_reviews", app_reviews)
    monkeypatch.setattr(landscape.public_data, "papers_by_year", nothing)

    async def none(*_):
        return True

    monkeypatch.setattr(landscape.market_sources, "add_launch_years", none)
    work = landscape._follow_ups(None, [new], ["calm habit", "habit tracker"])
    _, extra = asyncio.new_event_loop().run_until_complete(work)
    assert asked == ["Habit Tracker", "Koi: Calm Habit Tracker"]
    assert [item.title for item in extra] == ["Habit Tracker"]
