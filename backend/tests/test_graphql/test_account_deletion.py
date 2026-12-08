"""requestAccountDeletion erases the account (App Store Guideline 5.1.1(v))."""

import asyncio
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from app.graphql.resolvers.account import AccountMutation

R = "app.graphql.resolvers.account"


def _info():
    return SimpleNamespace(
        context={"db": MagicMock(), "request": MagicMock(), "response": MagicMock()}
    )


def _call(email):
    return asyncio.run(AccountMutation.request_account_deletion(None, _info(), email))


@patch(f"{R}.record_security_event")
@patch(f"{R}.clear_auth_cookies")
@patch(f"{R}.revoke_all_other_sessions")
@patch(f"{R}._load_user_auth_record", return_value={"email": "Founder@Example.com"})
@patch(f"{R}._require_full_account", return_value="u1")
def test_deletion_purges_the_account(_req, _load, revoke, clear, record):
    with patch("app.services.compliance.tenant_purge.purge_tenant") as purge:
        assert _call(" founder@example.com ") is True
    purge.assert_called_once()
    assert purge.call_args.args == ("u1",)
    revoke.assert_called_once()
    clear.assert_called_once()


@patch(f"{R}._load_user_auth_record", return_value={"email": "founder@example.com"})
@patch(f"{R}._require_full_account", return_value="u1")
def test_wrong_email_deletes_nothing(_req, _load):
    with patch("app.services.compliance.tenant_purge.purge_tenant") as purge:
        with pytest.raises(Exception, match="confirm deletion"):
            _call("someone@else.com")
    purge.assert_not_called()


@patch(f"{R}.revoke_all_other_sessions")
@patch(f"{R}._load_user_auth_record", return_value={"email": "founder@example.com"})
@patch(f"{R}._require_full_account", return_value="u1")
def test_purge_failure_is_reported(_req, _load, _revoke):
    with patch("app.services.compliance.tenant_purge.purge_tenant", side_effect=RuntimeError("db")):
        with pytest.raises(Exception, match="couldn't delete"):
            _call("founder@example.com")
