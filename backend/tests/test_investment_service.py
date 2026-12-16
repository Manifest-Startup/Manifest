"""Contribution records (investments): who may create, change and read them."""

import uuid

import pytest
from app.services.social.investments import InvestmentService, create_investment_service


class _Result:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.op, self.payload, self._limit = [], "select", None, None

    def select(self, *_a, **_k):
        return self

    def eq(self, column, value):
        self.filters.append((column, value))
        return self

    def in_(self, column, values):
        self.filters.append((column, set(values)))
        return self

    def order(self, *_a, **_k):
        return self

    def limit(self, n):
        self._limit = n
        return self

    def single(self):
        self._limit = 1
        self.op = "single" if self.op == "select" else self.op
        return self

    def insert(self, row):
        self.op, self.payload = "insert", row
        return self

    def upsert(self, row, on_conflict=""):
        self.op, self.payload, self.keys = "upsert", row, on_conflict.split(",")
        return self

    def update(self, row):
        self.op, self.payload = "update", row
        return self

    def delete(self):
        self.op = "delete"
        return self

    def _match(self, row):
        for column, value in self.filters:
            have = row.get(column)
            if isinstance(value, set):
                if have not in value:
                    return False
            elif str(have) != str(value):
                return False
        return True

    def execute(self):
        rows = self.db.tables.setdefault(self.name, [])
        if self.op == "insert":
            row = {"investment_id": str(uuid.uuid4()), **self.payload}
            rows.append(row)
            return _Result([row])
        if self.op == "upsert":
            for row in rows:
                if all(str(row.get(k)) == str(self.payload.get(k)) for k in self.keys):
                    row.update(self.payload)
                    return _Result([row])
            rows.append(dict(self.payload, entry_id=str(uuid.uuid4())))
            return _Result([rows[-1]])
        hits = [r for r in rows if self._match(r)]
        if self.op == "update":
            for r in hits:
                r.update(self.payload)
            return _Result(hits)
        if self.op == "delete":
            self.db.tables[self.name] = [r for r in rows if r not in hits]
            return _Result(hits)
        if self.op == "single":
            return _Result(dict(hits[0]) if hits else None)
        return _Result([dict(r) for r in hits[: self._limit or None]])


class FakeDb:
    def __init__(self):
        self.tables = {
            "ideas": [
                {"idea_id": "pub", "user_id": "owner", "is_published": True},
                {"idea_id": "priv", "user_id": "owner", "is_published": False},
            ],
            "users": [{"user_id": u, "first_name": u} for u in ("owner", "alice", "mallory")],
            "idea_collaborators": [],
        }

    def table(self, name):
        return _Query(self, name)


@pytest.fixture
def db():
    return FakeDb()


@pytest.fixture
def service(db):
    return create_investment_service(db)


async def _offer(service, investor="alice", idea="pub", equity=5.0):
    return await service.create_investment(
        idea_id=idea, investor_id=investor, cash_amount=1000, equity_percentage=equity
    )


@pytest.mark.asyncio
async def test_offer_starts_pending_and_leaves_cap_table_alone(service, db):
    row = await _offer(service)
    assert row["status"] == "pending"
    assert db.tables.get("cap_table_entries", []) == []


@pytest.mark.asyncio
async def test_cannot_offer_on_private_or_own_idea(service):
    with pytest.raises(PermissionError):
        await _offer(service, idea="priv")
    with pytest.raises(PermissionError):
        await _offer(service, investor="owner")
    with pytest.raises(ValueError):
        await _offer(service, equity=150)


@pytest.mark.asyncio
async def test_repeat_offer_keeps_confirmed_status(service, db):
    row = await _offer(service)
    await service.update_investment_status(row["investment_id"], "confirmed", "owner")
    await _offer(service, equity=7)
    stored = db.tables["investments"][0]
    assert stored["status"] == "confirmed"
    assert stored["equity_percentage"] == 7


@pytest.mark.asyncio
async def test_only_owner_confirms_and_confirmation_writes_cap_table(service, db):
    row = await _offer(service)
    for actor in ("mallory", "alice"):
        with pytest.raises(PermissionError):
            await service.update_investment_status(row["investment_id"], "confirmed", actor)
    await service.update_investment_status(row["investment_id"], "confirmed", "owner")
    assert db.tables["cap_table_entries"][0]["equity_percentage"] == 5.0


@pytest.mark.asyncio
async def test_contributor_may_cancel_and_cancelling_clears_cap_table(service, db):
    row = await _offer(service)
    await service.update_investment_status(row["investment_id"], "confirmed", "owner")
    await service.update_investment_status(row["investment_id"], "cancelled", "alice")
    assert db.tables["cap_table_entries"] == []


@pytest.mark.asyncio
async def test_status_must_be_known(service):
    row = await _offer(service)
    with pytest.raises(ValueError):
        await service.update_investment_status(row["investment_id"], "paid", "owner")


@pytest.mark.asyncio
async def test_only_contributor_adds_contributions(service):
    row = await _offer(service)
    with pytest.raises(PermissionError):
        await service.add_contribution(row["investment_id"], "mallory", "cash", amount=1)
    with pytest.raises(ValueError):
        await service.add_contribution(row["investment_id"], "alice", "gift", amount=1)


@pytest.mark.asyncio
async def test_reads_are_scoped_to_owner_collaborators_and_self(service, db):
    await _offer(service)
    await _offer(service, investor="mallory")
    assert len(await service.get_idea_investments("pub", "owner")) == 2
    mine = await service.get_idea_investments("pub", "mallory")
    assert [r["investor_id"] for r in mine] == ["mallory"]
    assert await service.get_idea_investments("pub", None) == []
    assert await service.get_cap_table("pub", "mallory") == []

    db.tables["idea_collaborators"].append(
        {"idea_id": "pub", "user_id": "mallory", "role": "viewer", "status": "accepted"}
    )
    assert len(await service.get_idea_investments("pub", "mallory")) == 2


@pytest.mark.asyncio
async def test_sweat_equity_math():
    result = await InvestmentService(FakeDb()).calculate_sweat_equity(100, 50, 100000)
    assert result == {
        "sweat_value": 5000,
        "equity_percentage": 5.0,
        "hours": 100,
        "hourly_rate": 50,
    }
