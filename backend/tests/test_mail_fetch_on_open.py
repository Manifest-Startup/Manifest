"""Opening Messages fetches new mail (Open Media only fetches while its own app is open)."""

import time

from app.services.integrations.open_media import mail


def _fresh(monkeypatch, boxes, synced, *, slow=0.0, fail=False):
    monkeypatch.setattr(mail, "_last_fetch", {})

    def mailboxes(user_id):
        if fail:
            raise RuntimeError("Open Media is down")
        return boxes

    def sync(user_id, mailbox_id):
        time.sleep(slow)
        synced.append((user_id, mailbox_id))

    monkeypatch.setattr(mail, "mailboxes", mailboxes)
    monkeypatch.setattr(mail, "sync", sync)


def test_opening_messages_fetches_every_mailbox_once_per_two_minutes(monkeypatch):
    synced: list = []
    _fresh(monkeypatch, [{"id": "mb1"}, {"id": "mb2"}, {"email": "no-id"}], synced)
    assert mail.fetch_new_mail("u1") == 2
    assert sorted(synced) == [("u1", "mb1"), ("u1", "mb2")]
    assert mail.fetch_new_mail("u1") == 0  # throttled: the 5-minute poll won't hammer IMAP
    assert mail.fetch_new_mail("u2") == 2  # per person
    mail._last_fetch["u1"] -= mail.FETCH_ON_OPEN_EVERY_S + 1
    assert mail.fetch_new_mail("u1") == 2


def test_a_slow_fetch_never_holds_the_inbox_past_the_wait(monkeypatch):
    synced: list = []
    _fresh(monkeypatch, [{"id": "mb1"}], synced, slow=1.0)
    started = time.monotonic()
    assert mail.fetch_new_mail("u1", wait_s=0.1) == 1
    assert time.monotonic() - started < 0.6
    time.sleep(1.2)
    assert synced == [("u1", "mb1")]  # it finished in the background


def test_open_media_down_still_loads_the_inbox(monkeypatch):
    synced: list = []
    _fresh(monkeypatch, [], synced, fail=True)
    assert mail.fetch_new_mail("u1") == 0
    assert synced == []
