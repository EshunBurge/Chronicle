from datetime import date

import httpx

from app import providers
from app.jobs import due
from app.models import NotificationPreference
from app.providers.openlibrary import OpenLibrary
from app.sanitize import rich_text

from .conftest import log


def test_rich_text_keeps_formatting():
    html, text = rich_text("<h2>A</h2><p>B <em>c</em></p>")
    assert "<em>c</em>" in html and text == "A\nB c"


def test_openlibrary_mapping_copes_with_missing_fields(monkeypatch):
    provider = OpenLibrary()
    monkeypatch.setattr(provider, "request", lambda *a, **k: {"docs": [{"key": "/works/OL1W", "title": "Bare"}]})
    [book] = provider.search("book", "bare")
    assert book["title"] == "Bare" and book["creator"] == "" and book["year"] is None and book["details"] == {}


def test_provider_failure_becomes_a_message():
    def boom():
        raise httpx.ConnectError("down")

    results, message = providers.safely("unit:boom", 1, boom)
    assert results == [] and "did not respond" in message


def test_missing_credentials_are_explained(alice):
    data = alice.get("/api/media/search?type=movie&q=arrival").json()
    assert data["results"] == [] and "TMDB_API_KEY" in data["message"]


def test_reminders_respect_preferences_and_gaps(alice):
    log(alice, "Middlemarch", "book", status="current", finished_on=None)
    from app.db import SessionLocal
    with SessionLocal() as db:
        pref = db.query(NotificationPreference).one()
        assert due(db, pref, date(2026, 3, 2)) == []  # everything is off by default
        pref.reading_reminder = True
        assert due(db, pref, date(2026, 3, 2))[0][0] == "reading_reminder"
        pref.last_sent = {"reading_reminder": "2026-03-01"}
        assert due(db, pref, date(2026, 3, 2)) == []
