from datetime import date

from .conftest import log, new_uuid


def test_log_a_book_and_a_movie(alice):
    book = log(alice, "Piranesi", "book", rating=10, tags=["Fantasy", "fantasy "])
    film = log(alice, "Arrival", "movie")
    assert book["media"]["type"] == "book" and book["tags"] == ["fantasy"] and film["rating"] is None
    assert alice.get("/api/experiences").json()["total"] == 2


def test_watching_again_keeps_the_first_viewing(alice):
    first = log(alice, rating=6, finished_on="2025-01-02")
    second = alice.post("/api/experiences", json={"media_id": first["media"]["id"], "rating": 9,
                                                  "finished_on": "2026-01-02"}).json()
    assert second["is_repeat"] and not first["is_repeat"]
    history = alice.get(f"/api/media/{first['media']['id']}").json()["experiences"]
    assert sorted(e["rating"] for e in history) == [6, 9]
    assert alice.get("/api/experiences?repeated=true").json()["total"] == 2


def test_multiple_reflections(alice):
    film = log(alice)
    for text in ("The ending.", "A second thought."):
        r = alice.post("/api/reflections", json={"experience_id": film["id"], "entry_date": "2026-03-02",
                                                 "body_html": f"<p>{text}</p>"})
        assert r.status_code == 201
    assert len(alice.get(f"/api/experiences/{film['id']}").json()["reflections"]) == 2


def test_reflection_html_is_sanitized(alice):
    film = log(alice)
    r = alice.post("/api/reflections", json={
        "experience_id": film["id"], "entry_date": "2026-03-02",
        "body_html": '<p onclick="x()">Hi<script>alert(1)</script> <a href="javascript:x">there</a></p>'}).json()
    assert "script" not in r["body_html"] and "onclick" not in r["body_html"] and "javascript" not in r["body_html"]
    assert r["body_text"] == "Hi there"


def test_stale_edits_conflict_instead_of_overwriting(alice):
    film = log(alice)
    r = alice.post("/api/reflections", json={"experience_id": film["id"], "entry_date": "2026-03-02",
                                             "body_html": "<p>v1</p>"}).json()
    url = f"/api/reflections/{r['id']}"
    assert alice.patch(url, json={"version": 1, "body_html": "<p>from laptop</p>"}).status_code == 200
    stale = alice.patch(url, json={"version": 1, "body_html": "<p>from phone</p>"})
    assert stale.status_code == 409
    assert stale.json()["detail"]["current"]["body_text"] == "from laptop"
    assert alice.get(url).json()["body_text"] == "from laptop"


def test_replayed_offline_creates_do_not_duplicate(alice):
    body = {"id": new_uuid(), "status": "completed",
            "media": {"id": new_uuid(), "type": "book", "title": "Kindred"}}
    assert alice.post("/api/experiences", json=body).status_code == 201
    assert alice.post("/api/experiences", json=body).status_code == 201
    assert alice.get("/api/experiences").json()["total"] == 1


def test_validation(alice):
    bad = [{"media": {"type": "book", "title": "x"}, "started_on": "2026-02-02", "finished_on": "2026-01-01"},
           {"media": {"type": "book", "title": "x"}, "rating": 11},
           {"media": {"type": "book", "title": "x", "cover_url": "javascript:alert(1)"}},
           {"media": {"type": "nope", "title": "x"}}, {"status": "completed"}]
    for body in bad:
        assert alice.post("/api/experiences", json=body).status_code == 422, body


def test_episodes(alice):
    show = log(alice, "Severance", "tv", status="current", finished_on=None)
    url = f"/api/experiences/{show['id']}/episodes"
    alice.post(url, json={"season": 1, "episode": 1, "watched_on": "2026-03-01"})
    data = alice.post(url, json={"season": 1, "episode": 1, "watched_on": "2026-03-02"}).json()
    assert len(data["episodes"]) == 1 and data["episodes"][0]["watched_on"] == "2026-03-02"
    assert alice.delete(f"{url}/{data['episodes'][0]['id']}").status_code == 204
