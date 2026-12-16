from datetime import datetime, timezone

from app.services.documents.patents import list_patent_drafts


class _Query:
    def __init__(self, rows):
        self.rows = rows
        self.filters = {}

    def select(self, *_):
        return self

    def eq(self, column, value):
        self.filters[column] = value
        return self

    def order(self, *_, **__):
        return self

    def execute(self):
        rows = [row for row in self.rows if all(row.get(k) == v for k, v in self.filters.items())]
        return type("R", (), {"data": rows})()


class _Db:
    def __init__(self, rows):
        self.rows = rows

    def table(self, name):
        assert name == "ideas"
        return _Query(self.rows)


def test_lists_only_this_persons_ideas_with_a_real_draft():
    rows = [
        {
            "idea_id": "a",
            "user_id": "me",
            "title": "Solar kettle",
            "provisional_patent": "# Title\n\nA kettle that boils water with a folding solar mirror.\n\n## Claims",
            "created_at": "2026-12-01T10:00:00+00:00",
            "updated_at": "2026-12-10T10:00:00Z",
        },
        {
            "idea_id": "b",
            "user_id": "me",
            "title": "No draft",
            "provisional_patent": None,
            "created_at": "2026-12-01T10:00:00+00:00",
        },
        {
            "idea_id": "c",
            "user_id": "me",
            "title": "Blank",
            "provisional_patent": "   ",
            "created_at": "2026-12-01T10:00:00+00:00",
        },
        {
            "idea_id": "d",
            "user_id": "someone-else",
            "title": "Not mine",
            "provisional_patent": "Theirs.",
            "created_at": "2026-12-01T10:00:00+00:00",
        },
        {
            "idea_id": "e",
            "user_id": "me",
            "title": "",
            "provisional_patent": "Plain text draft.",
            "created_at": "2026-12-02T10:00:00+00:00",
        },
    ]

    drafts = list_patent_drafts(_Db(rows), "me")

    assert [d.patent_id for d in drafts] == ["a", "e"]
    assert drafts[0].title == "Solar kettle"
    assert drafts[0].description == "A kettle that boils water with a folding solar mirror."
    assert drafts[0].created_at == datetime(2026, 12, 10, 10, tzinfo=timezone.utc)
    assert drafts[1].title == "Untitled idea"


def test_long_summaries_are_cut_with_an_ellipsis():
    rows = [
        {
            "idea_id": "a",
            "user_id": "me",
            "title": "T",
            "provisional_patent": "word " * 200,
            "created_at": "2026-12-01T10:00:00+00:00",
        }
    ]
    (draft,) = list_patent_drafts(_Db(rows), "me")
    assert (
        draft.description is not None
        and draft.description.endswith("…")
        and len(draft.description) <= 280
    )
