import base64

from .conftest import log, new_uuid

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


def test_nobody_else_can_read_or_change_private_entries(alice, bob):
    film = log(alice, "Secret")
    r = alice.post("/api/reflections", json={"experience_id": film["id"], "entry_date": "2026-03-02",
                                             "body_html": "<p>private</p>"}).json()
    j = alice.post("/api/journal", json={"entry_at": "2026-03-05T12:00:00Z", "body_html": "<p>mine</p>"}).json()
    c = alice.post("/api/collections", json={"title": "Hidden"}).json()
    image = alice.post("/api/images", files={"file": ("a.png", PNG, "image/png")}).json()
    media_id = film["media"]["id"]

    for url in (f"/api/experiences/{film['id']}", f"/api/reflections/{r['id']}", f"/api/journal/{j['id']}",
                f"/api/collections/{c['id']}", f"/api/media/{media_id}", image["url"]):
        assert alice.get(url).status_code == 200, url
        assert bob.get(url).status_code == 404, url
    assert bob.patch(f"/api/reflections/{r['id']}", json={"version": 1, "title": "x"}).status_code == 404
    assert bob.delete(f"/api/journal/{j['id']}").status_code == 404
    assert bob.post("/api/experiences", json={"media_id": media_id}).status_code == 404
    assert bob.post("/api/reflections", json={"experience_id": film["id"],
                                              "entry_date": "2026-03-02"}).status_code == 404
    assert bob.post("/api/journal", json={"entry_at": "2026-03-05T12:00:00Z",
                                          "media_ids": [media_id]}).status_code == 404
    assert bob.post("/api/reflections", json={"id": r["id"], "experience_id": new_uuid(),
                                              "entry_date": "2026-03-02"}).status_code == 409
    assert bob.get("/api/search?q=private").json()["reflections"] == []
    assert bob.get("/api/export?format=json").json()["experiences"] == []


def test_signed_out_requests_are_refused(anon):
    for url in ("/api/experiences", "/api/journal", "/api/export", "/api/profile", "/api/search?q=a"):
        assert anon.get(url).status_code == 401


def test_public_profile_shows_only_what_was_shared(alice, anon):
    film = log(alice, "Shared", review="Public words", review_public=True)
    log(alice, "Quiet", review="Private words")
    alice.post("/api/reflections", json={"experience_id": film["id"], "entry_date": "2026-03-02",
                                         "body_html": "<p>never shown</p>"})
    alice.post("/api/collections", json={"title": "Open", "is_public": True})
    alice.post("/api/collections", json={"title": "Closed"})
    alice.patch("/api/profile", json={"username": "alice"})
    assert anon.get("/api/public/alice").status_code == 404  # private until switched on
    alice.patch("/api/profile", json={"is_public": True})
    text = anon.get("/api/public/alice").text
    assert "Public words" in text and "Open" in text
    for hidden in ("Private words", "never shown", "Closed", "alice@example.com"):
        assert hidden not in text


def test_uploads_must_be_images(alice):
    assert alice.post("/api/images", files={"file": ("a.png", b"<svg/>", "image/png")}).status_code == 415
