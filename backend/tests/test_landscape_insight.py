"""The read of a landscape: what it may claim, what it must drop, and which facts it compares."""

import httpx
import pytest
from app.services.ideas import landscape, market_sources, public_data
from app.services.ideas import landscape_insight as insight
from app.services.ideas.landscape_base import LandscapeItem, SourceStatus


def _app(title, **facts):
    return LandscapeItem(kind="product", title=title, source="App Store", **facts)


def _items():
    return [
        _app("Planner: Meals", price="Free", rating="4.8★ (2k)", year=2016),
        _app("Pantry Pal", price="Free", rating="4.1★ (90)", year=2021),
        LandscapeItem(
            kind="complaint",
            title="Too slow",
            source="App Store reviews",
            snippet="I have to type every item by hand.",
            topic="Planner",
        ),
    ]


def test_the_keyless_read_cites_what_it_observes_and_says_what_is_open():
    read = insight.insight_from_sources(
        _items(), [SourceStatus("GitHub", ok=False), SourceStatus("npm", ok=False)]
    )
    assert all(s.citations for s in read.take if s.basis == "observed")
    assert read.take[0].text == "People can already turn to Planner and Pantry Pal"
    opened = " ".join(s.text for s in read.take if s.basis == "open")
    assert "whether people would pay" in opened and "GitHub didn't answer" in opened
    assert [c.source for c in read.cards] == [1, 2]
    assert read.next_step and "Planner" in read.next_step.text


def test_finding_no_product_is_never_reported_as_proof():
    read = insight.insight_from_sources(
        [LandscapeItem(kind="research", title="A study", source="OpenAlex", year=2024)], []
    )
    assert read.take[0].basis == "open" and "doesn't mean" in read.take[0].text


def test_comparisons_use_only_stated_facts():
    [comparison] = insight.insight_from_sources(_items(), []).visuals
    assert comparison.kind == "comparison"
    assert [row.cells for row in comparison.rows] == [
        ["Free", "4.8★ (2k)", "2016"],
        ["Free", "4.1★ (90)", "2021"],
    ]
    assert insight.insight_from_sources([_app("Only one", price="Free")], []).visuals == []


def test_the_ai_read_drops_invented_numbers_citations_and_quotes():
    read = insight.clean_insight(
        {
            "take": [
                {"text": "Planner is free.", "basis": "observed", "citations": [1, 99]},
                {"text": "The market is worth 40 billion.", "basis": "observed", "citations": [1]},
                {"text": "Nobody cites this.", "basis": "observed", "citations": []},
                {
                    "text": "Typing hurts.",
                    "basis": "observed",
                    "citations": [3],
                    "quote": "made up",
                },
            ],
            "cards": [
                {"source": 2, "problem": "Tracks food", "difference": "Used by 5000 families"},
                {"source": 2, "problem": "Twice"},
                {"source": 50, "problem": "Not a source"},
            ],
            "lead_visual": "positioning",
            "next": {"text": "Ask three families"},
        },
        _items(),
        "Ask 3 families",
    )
    assert [(s.text, s.citations, s.basis) for s in read.take] == [
        ("Planner is free.", [1], "observed"),
        ("Nobody cites this.", [], "reading"),
        ("Typing hurts.", [3], "observed"),
    ]
    assert read.take[2].quote is None
    assert [(c.source, c.problem, c.difference) for c in read.cards] == [(2, "Tracks food", None)]
    assert [v.kind for v in read.visuals] == ["comparison"]


@pytest.mark.parametrize("junk", [None, [], "text", {"take": "x", "cards": [1], "next": []}])
def test_a_malformed_answer_is_an_empty_read_not_an_error(junk):
    read = insight.clean_insight(junk, _items())
    assert read.take == [] and read.cards == [] and read.next_step is None


def test_a_positioning_map_is_coarse_and_needs_three_products():
    def places(n):
        return [{"source": i + 1, "x": "low", "y": "high"} for i in range(n)]

    raw = {"x": ["Manual", "Automatic"], "y": ["Solo", "Family"], "takeaway": "Few are automatic"}
    assert insight._positioning({**raw, "places": places(2)}, _items()) is None
    mapped = insight._positioning({**raw, "places": places(3)}, _items())
    assert {(p.x, p.y) for p in mapped.points} == {(0.0, 1.0)}
    assert "not a measurement" in mapped.note


def test_problem_searches_stay_short_and_plain():
    assert insight.clean_angles({"searches": ["Food waste!", "one two three four five", 7]}) == [
        "food waste"
    ]
    assert insight.clean_angles(None) == []


@pytest.mark.asyncio
async def test_comments_keep_only_the_sentence_with_the_frustration():
    def handler(request):
        assert request.url.params["tags"] == "comment"
        return httpx.Response(
            200,
            json={
                "hits": [
                    {
                        "objectID": "7",
                        "story_title": "Meal planning",
                        "comment_text": "<p>Nice post. I hate meal planning because it&#x27;s tedious every week.",
                        "created_at": "2025-01-01T00:00:00Z",
                    },
                    {"objectID": "8", "comment_text": "Meal planning is a topic."},
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        [item] = await landscape._hacker_news_comments(client, "meal planning")
    assert item.snippet == "I hate meal planning because it's tedious every week."
    assert (item.kind, item.year, item.url) == (
        "complaint",
        2025,
        "https://news.ycombinator.com/item?id=7",
    )


def test_store_copy_gives_the_sentence_that_says_what_the_app_does():
    copy = "You've tried meal planning before.\nThis plan is where takeout stops winning again.\n"
    does = "Chow builds a weekly meal plan and a grocery list from your pantry."
    assert market_sources._what_it_does(copy + does, "grocery receipt meal plan") == does
    assert market_sources._what_it_does("A calm timer. More.", "meal plan") == "A calm timer."


def test_each_kind_of_evidence_gets_a_picture_from_its_own_numbers():
    def app(name, count):
        return _app(name, metric=f"4.5★ from {count} ratings · Free")

    def award(name, amount, about):
        return LandscapeItem(
            "grant", name, "USAspending", snippet=about, metric=f"{amount} federal grant"
        )

    def review(topic, low):
        spread = [["low", low], ["all", 50]]
        return LandscapeItem("complaint", "Slow", "App Store reviews", topic=topic, series=spread)

    items = [
        app("Small", "90"),
        app("Big", "6.5k"),
        app("Middle", "2.2k"),
        award("A lab", "$3.9M", "Sleep apnea wearables"),
        award("B lab", "$298.4k", "Treating sleep apnea"),
        award("A dormitory", "$9M", "Sleep furniture"),
        review("Big", 10),
        review("Small", 25),
        LandscapeItem(
            "signal",
            "Papers",
            "OpenAlex by year",
            topic="sleep apnea",
            series=[["2024", 4], ["2025", 6]],
        ),
        LandscapeItem(
            "market",
            "Pharmacies: 9 US business locations",
            "US Census",
            year=2022,
            series=[["business locations", 9], ["paid in wages a year", 2_000_000]],
        ),
    ]
    read = landscape.read_from_sources(items, [], ["sleep apnea", "wearable"])
    drawn = {v.takeaway: [(p.label, p.y) for p in v.points] for v in read.visuals}
    assert list(drawn.values()) == [
        [("Big", 6500), ("Middle", 2200), ("Small", 90)],
        [("A lab", 3_900_000), ("B lab", 298_400)],  # the dormitory is off the subject
        [("Small", 50), ("Big", 20)],
        [("business locations", 9), ("paid in wages a year", 2_000_000)],
        [("2024", 4), ("2025", 6)],
    ]
    assert all(v.note for v in read.visuals)
    words = str(landscape.summarize_from_sources(items, ["sleep apnea", "wearable"]))
    assert "A lab" in words and "A dormitory" not in words


@pytest.mark.asyncio
async def test_papers_by_year_skips_phrases_researchers_do_not_use():
    last = public_data.date.today().year - 1

    def handler(request):
        busy = "meal plan" in request.url.params["filter"]
        groups = [{"key": str(last - 1), "count": 90}, {"key": str(last), "count": 120}]
        groups.append({"key": str(last + 1), "count": 5})  # this year isn't over
        return httpx.Response(200, json={"group_by": groups if busy else []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        found = await public_data.papers_by_year(
            client, ["grocery receipt", "meal plan", "kitchen"]
        )
    assert [i.topic for i in found] == ["meal plan"]
    assert found[0].series[-2:] == [[str(last - 1), 90], [str(last), 120]]


def test_one_giant_is_named_in_the_caption_so_the_other_bars_stay_readable():
    counts = {"Giant": "625.2k", "Big": "6.5k", "Middle": "2.2k", "Small": "90"}
    items = [_app(name, metric=f"4.5★ from {n} ratings · Free") for name, n in counts.items()]
    bars = next(v for v in insight.insight_from_sources(items, []).visuals if v.kind == "bars")
    assert bars.takeaway == "Giant is far ahead at 625.2K ratings. Here's everyone else"
    assert [(p.label, p.y) for p in bars.points] == [("Big", 6500), ("Middle", 2200), ("Small", 90)]


@pytest.mark.asyncio
async def test_a_rejected_github_token_falls_back_to_public_search(monkeypatch):
    monkeypatch.setenv("MANIFEST_GITHUB_TOKEN", "expired")
    repos = {"items": [{"full_name": "a/pantry", "stargazers_count": 5}]}

    def handler(request):
        rejected = "authorization" in request.headers
        return httpx.Response(401 if rejected else 200, json=repos)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert [i.title for i in await landscape._github(client, "pantry")] == ["a/pantry"]


@pytest.mark.asyncio
async def test_a_single_npm_package_is_counted():
    package = {"name": "meal-plan", "description": "A meal plan kit", "links": {}}

    def handler(request):
        if request.url.host == "api.npmjs.org":
            return httpx.Response(200, json={"downloads": 52000, "package": "meal-plan"})
        return httpx.Response(200, json={"objects": [{"package": package}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        [found] = await public_data.npm_packages(client, "meal plan")
    assert found.metric == "52k weekly downloads"


def test_a_failed_key_is_explained_without_the_providers_message():
    from app.graphql.resolvers.ideas import _key_problem

    assert "didn't accept your key" in _key_problem("Error code: 401 - expired_secret_key sk-abc")
    assert "sk-abc" not in _key_problem("Error code: 401 - expired_secret_key sk-abc")
    assert "out of credit" in _key_problem("Error code: 429 - insufficient_quota")


def test_agents_get_the_whole_read():
    import json
    from pathlib import Path

    catalog = Path(__file__).parents[2] / "mcp_server/src/manifest_cli/catalog.json"
    text = json.dumps(json.loads(catalog.read_text()))
    assert "insight { take { text" in text and "points { label x y source }" in text


def test_someone_who_is_happy_is_not_counted_as_complaining():
    assert landscape._complains("I hate typing every item in by hand")
    assert not landscape._complains("I have had it for years and never had an issue finding one")
