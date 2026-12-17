"""Gravatar input: every form a person might paste resolves to the hash Gravatar serves images by."""

import hashlib
import uuid
from datetime import datetime
from unittest.mock import MagicMock, patch

import pytest

from app.services.identity import gravatar
from app.services.identity.gravatar import GravatarError, resolve_gravatar_hash

MD5 = "205e460b479e2e5b48aec07710c08d50"
SHA = "27205e5c51cb03f862138b22bcb5dc20f94a342e744ff6df1b8dc8af3c865109"


def _response(status: int, body: dict | None = None) -> MagicMock:
    resp = MagicMock()
    resp.status_code = status
    resp.json.return_value = body or {}
    return resp


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("", ""),
        ("   ", ""),
        (None, ""),
        (MD5, MD5),
        (SHA.upper(), SHA),
        (f"https://www.gravatar.com/avatar/{MD5}?s=200&d=mp", MD5),
        (f"https://0.gravatar.com/avatar/{SHA}", SHA),
        (f"gravatar.com/avatar/{SHA}.png", SHA),
        (" Person@Example.com ", hashlib.sha256(b"person@example.com").hexdigest()),
    ],
)
def test_resolves_without_network(value, expected):
    with patch("app.security.safe_http.safe_get") as get:
        assert resolve_gravatar_hash(value) == expected
    get.assert_not_called()


@pytest.mark.parametrize("value", ["https://gravatar.com/beau", "gravatar.com/beau/", "beau"])
def test_profile_link_or_name_is_looked_up(value):
    with patch("app.security.safe_http.safe_get", return_value=_response(200, {"hash": SHA})) as get:
        assert resolve_gravatar_hash(value) == SHA
    assert get.call_args[0][0] == gravatar.PROFILE_API + "beau"


def test_unknown_profile_explains():
    with patch("app.security.safe_http.safe_get", return_value=_response(404)):
        with pytest.raises(GravatarError, match="No Gravatar profile"):
            resolve_gravatar_hash("https://gravatar.com/nobody-here")


def test_unreachable_gravatar_explains():
    with patch("app.security.safe_http.safe_get", side_effect=OSError("down")):
        with pytest.raises(GravatarError, match="Couldn't reach Gravatar"):
            resolve_gravatar_hash("beau")


@pytest.mark.parametrize(
    "value",
    ["https://example.com/me.png", "https://gravatar.com/avatar/not-a-hash", "two words"],
)
def test_rejects_what_is_not_a_gravatar(value):
    with patch("app.security.safe_http.safe_get") as get, pytest.raises(GravatarError):
        resolve_gravatar_hash(value)
    get.assert_not_called()


@pytest.mark.asyncio
async def test_update_account_stores_the_hash_and_can_clear_the_uploaded_picture():
    from app.graphql.schema import AccountUpdateInput, Mutation

    user_id = str(uuid.uuid4())
    db = MagicMock()
    db.table.return_value.update.return_value.eq.return_value.execute.return_value.data = [
        {
            "user_id": user_id,
            "email": "test@example.com",
            "created_at": datetime(2026, 1, 1),
            "gravatar_hash": MD5,
            "profile_picture_url": "",
        }
    ]
    info = MagicMock()
    info.context = {"request": MagicMock(), "response": MagicMock(), "db": db}

    with patch("app.graphql.resolvers.account.get_current_user_id", return_value=user_id):
        result = await Mutation().update_account(
            info,
            AccountUpdateInput(gravatar_hash=f"https://www.gravatar.com/avatar/{MD5}", profile_picture_url=""),
        )

    payload = db.table.return_value.update.call_args[0][0]
    assert payload == {"gravatar_hash": MD5, "profile_picture_url": ""}
    assert result.gravatar_hash == MD5
