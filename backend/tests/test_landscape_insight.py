"""The read of a landscape: what it may claim, what it must drop, and which facts it compares."""

import httpx
import pytest
from app.services.ideas import landscape, market_size, market_sources, public_data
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
    # One review with no counts still names the pain, as one voice.
    assert [s.basis for s in read.gap.sentences] == ["observed", "reading"]
    assert "one person's" in read.gap.sentences[0].text and read.gap.visual is None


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
            "gap": [
                {"text": "Nobody reads receipts.", "basis": "reading", "citations": [1, 2]},
                {"text": "800 people want it.", "basis": "observed", "citations": [1]},
            ],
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
    assert [s.text for s in read.gap.sentences] == ["Nobody reads receipts."]


@pytest.mark.parametrize("junk", [None, [], "text", {"take": "x", "cards": [1], "gap": "x"}])
def test_a_malformed_answer_is_an_empty_read_not_an_error(junk):
    read = insight.clean_insight(junk, _items())
    assert read.take == [] and read.cards == []
    assert "one person's" in read.gap.sentences[0].text  # from the reviews, not the answer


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


def _reviewed(app, low, everyone, paid, **pains):
    counts = [["low", low], ["all", everyone], ["paid", paid]]
    counts += [[name.replace("_", " "), n] for name, n in pains.items()]
    return LandscapeItem(
        "complaint",
        "Meh",
        "App Store reviews",
        snippet="It keeps charging me every month.",
        topic=app,
        series=counts,
    )


def test_the_gap_counts_shared_pains_and_who_pays_and_never_gives_orders():
    items = [
        _reviewed("Planner", 30, 50, 4, price_or_subscriptions=20, ads=3),
        _reviewed("Planner", 30, 50, 4, price_or_subscriptions=20, ads=3),  # same app, same counts
        _reviewed("Pantry Pal", 10, 50, 1, price_or_subscriptions=4, ads=6),
    ]
    gap = insight.insight_from_sources(items, []).gap
    assert [(s.text, s.citations) for s in gap.sentences] == [
        (
            "The complaint people share most is price or subscriptions, "
            "in 24 of the 40 low reviews I read",
            [1, 3],
        ),
        ("Still, some do pay: 5 of 100 reviewers say they did", [1, 3]),
    ]
    assert [(p.label, p.y) for p in gap.visual.points] == [
        ("Price or subscriptions", 24),
        ("Ads", 9),
    ]
    assert "approximate" in gap.visual.note


def test_a_thin_gap_says_so_instead_of_naming_a_pattern():
    gap = insight.insight_from_sources([_reviewed("Planner", 4, 50, 0, ads=3)], []).gap
    assert all(s.basis == "open" for s in gap.sentences) and gap.visual is None
    assert "too few" in gap.sentences[0].text


def test_what_no_listing_mentions_may_be_open_space_or_no_demand():
    apps = [_app(f"App {n}", listing="Plan meals for the week") for n in range(4)]
    terms = ["meal plan", "grocery receipt"]
    [missing] = insight.gap_from_reviews(apps, terms).sentences
    assert "None of the 4" in missing.text and "grocery receipt" in missing.text
    assert "few people look for it" in missing.text and missing.basis == "reading"
    assert insight.gap_from_reviews(apps[:3], terms) is None  # too few listings to say


def test_the_model_adds_to_the_counted_gap_and_cannot_replace_it():
    items = [_reviewed("Planner", 30, 50, 4, price_or_subscriptions=20)]
    measured = insight.gap_from_reviews(items)
    raw = {"gap": [{"text": "Nobody fixes billing.", "basis": "reading", "citations": [1]}]}
    said = insight.clean_insight(raw, items, measured=measured).gap.sentences
    assert said[:2] == measured.sentences and said[2].text == "Nobody fixes billing."
    assert "price or subscriptions 20" in insight.review_facts(items[0])


def test_reviews_are_sorted_by_what_they_are_about():
    assert market_sources._pains("The subscription is a scam. It crashed.") == [
        "price or subscriptions",
        "crashes and bugs",
    ]
    assert market_sources._pains("I bought groceries and it was lovely") == []
    assert market_sources._PAID.search("Super happy I bought it")
    assert not market_sources._PAID.search("I bought groceries last week")


def test_papers_must_name_the_topic_not_just_share_its_words():
    traffic = LandscapeItem("research", "Traffic calming and driving habits", "OpenAlex")
    tracker = LandscapeItem("research", "Habit trackers for adults", "OpenAlex")
    terms = ["calm habit", "habit tracker"]
    assert not landscape._names_topic(traffic, terms) and landscape._names_topic(tracker, terms)


def test_the_market_picture_uses_published_spending_and_the_customers_in_the_note():
    item = market_size.market("An app that reads grocery receipts for busy families")
    spending = market_size._survey()["spending"]["FOODHOME"]
    whole = market_size.dollars(spending["total"])
    marked = {name for name, _, theirs in item.series if theirs}
    assert marked == {"Couples with children", "Single parents"}
    [donut] = [v for v in insight.insight_from_sources([item], []).visuals if v.kind == "donut"]
    theirs = sum(spending["household"][name] for name in marked)
    assert donut.columns == ["$", whole] and whole in item.snippet
    assert [row.cells[1] for row in donut.rows] == [
        whole,
        market_size.dollars(theirs),
        market_size.dollars(theirs / 1000),
    ]
    assert "not on products like yours" in donut.note and "not a forecast" in donut.note


def _sizes(item):
    [donut] = [v for v in insight.insight_from_sources([item], []).visuals if v.kind == "donut"]
    return donut, [row.cells for row in donut.rows]


@pytest.mark.parametrize(
    ("note", "topic", "customers"),
    [
        (
            "Run machine learning experiments overnight",
            "computing and math jobs",
            "Data scientists",
        ),
        ("Payroll for small businesses that run restaurants", "business and finance jobs", None),
        ("Software that helps companies", "all jobs", None),
        ("A calm habit tracker", "everything they buy", None),
        ("A marketplace for drones", "everything they buy", None),
        ("", "everything they buy", None),
    ],
)
def test_every_idea_gets_its_three_sizes_in_dollars(note, topic, customers):
    item = market_size.market(note)
    donut, sizes = _sizes(item)
    assert item.topic == topic and topic in donut.note
    assert [name[-5:] for name, _ in sizes] == ["(TAM)", "(SAM)", "(SOM)"]
    assert all(size.startswith("$") for _, size in sizes)
    assert "not a forecast" in donut.note
    if customers:
        assert [p.label for p in donut.points if p.x] == [customers]


def test_unnamed_customers_are_never_called_yours():
    donut, sizes = _sizes(market_size.market("Meal planning for people with cats"))
    assert sizes[1][0] == "Largest group (SAM)" and "used the largest group" in donut.note


def test_ai_may_only_pick_published_numbers():
    assert market_size.clean_pick({"code": "MADEUP"}) is None
    assert market_size.clean_pick("PETS") is None and market_size.clean_pick(None) is None
    pick = market_size.clean_pick({"code": "PETS", "who": ["65 and over", "Martians"]})
    item = market_size.market("Payroll for small businesses", pick)
    assert item.topic == "pets"
    assert [name for name, _, marked in item.series if marked] == ["65 and over"]
    assert market_size.market("x", market_size.clean_pick({"code": "231011"})).topic == "law jobs"


def test_jobs_fit_inside_their_group_and_groups_inside_the_total():
    wages = market_size._wages()
    assert sum(g["total"] for g in wages["groups"].values()) == pytest.approx(wages["total"], 0.01)
    for group in wages["groups"].values():
        assert sum(job["wages"] for job in group["jobs"].values()) <= group["total"]
    for code in market_size._JOBS:
        assert market_size._job_group(code), code


def test_the_pain_is_named_even_when_nobody_was_found_complaining():
    read = insight.insight_from_sources([market_size.market("A calm habit tracker")], [])
    [said] = read.gap.sentences
    assert said.basis == "open" and "still open" in said.text


def test_every_split_of_spending_adds_up_to_its_total():
    for spending in market_size._survey()["spending"].values():
        for cut in ("household", "age"):
            if cut in spending:
                assert sum(spending[cut].values()) == pytest.approx(spending["total"], rel=0.03)
