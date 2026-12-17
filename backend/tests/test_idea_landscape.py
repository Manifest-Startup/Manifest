"""Idea landscape: keyless public search for competitors, research and discussion."""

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
        "Hacker News",
        "GitHub",
        "Wikipedia",
        "App Store",
        "SEC EDGAR",
        "Federal Register",
        "App Store reviews",
        "Wayback Machine",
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

    async def fake_search(text, title="", query=None, client=None):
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
        "Competitive landscape",
        "Market conversation",
        "Research evidence",
    ]
    for paragraph in paragraphs:
        for sentence in paragraph.sentences:
            assert sentence.citations
            source = _items()[sentence.citations[0] - 1]
            if sentence.quote:
                assert sentence.quote.lower() in f"{source.title} {source.snippet or ''}".lower()
    assert (
        paragraphs[0].sentences[0].text
        == "Planner: meal plans from your pantry (Hacker News: 747 points)"
    )
    assert (
        paragraphs[1].sentences[0].text
        == "“AI recipe bot suggests chlorine gas” (Hacker News, 340 points)"
    )
    assert (
        paragraphs[2].sentences[0].text
        == "Published research (2025): Shopping frequency drives food waste."
    )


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
    monkeypatch.delenv("PATENTSVIEW_API_KEY", raising=False)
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
    assert launch.snippet.endswith("Online since 2017 (Wayback Machine).")
    assert {s.name for s in result.sources}.isdisjoint({"US Census", "USPTO"})  # no keys set


@pytest.mark.asyncio
async def test_sec_never_searches_a_single_word():
    from app.services.ideas import market_sources

    async with _fake_client() as client:
        assert await market_sources.sec_filings(client, "library") == []


def test_keyed_sources_join_only_when_their_key_is_set(monkeypatch):
    monkeypatch.delenv("PATENTSVIEW_API_KEY", raising=False)
    assert "USPTO" not in [s[0] for s in landscape._active_sources()]
    monkeypatch.setenv("PATENTSVIEW_API_KEY", "test")
    assert "USPTO" in [s[0] for s in landscape._active_sources()]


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
        "Competitive landscape",
        "Funding and market activity",
        "Customer pain points",
        "Market sizing",
        "Regulatory and IP considerations",
    ]
    assert paragraphs[0].sentences[0].text.startswith("Big app")  # most traction leads
    assert (
        paragraphs[2].sentences[0].text == "“I was charged after cancelling.” (1★ review · Big app)"
    )
    assert paragraphs[1].sentences[0].text == (
        "Mealthy, LLC — equity crowdfunding offering (Form C, 2022) referencing “meal plan”."
    )
    assert paragraphs[4].sentences[0].text == "Final rule (2025, FDA): “Food labeling”"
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
    sentence = landscape._complaint_sentence(1, item)
    assert sentence.text == "“But it crashes every time I scan a receipt.”"
    assert sentence.quote in item.snippet


def test_study_labels_are_dropped_from_findings():
    item = landscape.LandscapeItem(
        kind="research",
        title="Study",
        source="OpenAlex",
        snippet="Aim: Families plan meals weekly. More.",
    )
    assert (
        landscape._paper_sentence(1, item).text == "Published research: Families plan meals weekly."
    )
