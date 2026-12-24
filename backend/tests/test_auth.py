from app.routers import auth

from .conftest import client_for


def test_register_login_logout(alice):
    assert alice.get("/api/auth/me").json()["email"] == "alice@example.com"
    assert alice.post("/api/auth/logout").status_code == 204
    assert alice.get("/api/auth/me").status_code == 401
    bad = alice.post("/api/auth/login", json={"email": "alice@example.com", "password": "nope"})
    unknown = alice.post("/api/auth/login", json={"email": "who@example.com", "password": "nope"})
    assert bad.status_code == unknown.status_code == 401 and bad.json() == unknown.json()
    assert alice.post("/api/auth/login", json={"email": "ALICE@example.com",
                                               "password": "correct horse battery"}).status_code == 200


def test_cookie_is_http_only_and_password_is_hashed(anon):
    response = anon.post("/api/auth/register", json={"email": "c@example.com", "password": "long enough pw"})
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    from app.db import SessionLocal
    from app.models import User
    with SessionLocal() as db:
        assert db.query(User).one().password_hash.startswith("$argon2")


def test_duplicate_and_weak_passwords_rejected(alice, anon):
    assert anon.post("/api/auth/register", json={"email": "alice@example.com",
                                                 "password": "another password"}).status_code == 409
    assert anon.post("/api/auth/register", json={"email": "d@example.com", "password": "short"}).status_code == 422


def test_refresh_rotates_the_session(alice):
    old = alice.cookies["chronicle_session"]
    assert alice.post("/api/auth/refresh").status_code == 200
    assert alice.cookies["chronicle_session"] != old
    stale = client_for()
    stale.cookies.set("chronicle_session", old)
    assert stale.get("/api/auth/me").status_code == 401


def test_cross_site_writes_are_blocked(alice):
    assert alice.post("/api/auth/logout", headers={"X-Chronicle": ""}).status_code == 403
    assert alice.post("/api/auth/logout", headers={"Origin": "https://evil.example"}).status_code == 403


def test_password_reset_ends_other_sessions(alice, anon, monkeypatch):
    links = []
    monkeypatch.setattr(auth, "send_reset", lambda email, link: links.append(link))
    assert anon.post("/api/auth/password-reset", json={"email": "alice@example.com"}).status_code == 202
    assert anon.post("/api/auth/password-reset", json={"email": "none@example.com"}).status_code == 202
    assert len(links) == 1
    token = links[0].split("#")[1]
    body = {"token": token, "password": "a brand new password"}
    assert anon.post("/api/auth/password-reset/confirm", json=body).status_code == 204
    assert anon.post("/api/auth/password-reset/confirm", json=body).status_code == 400
    assert alice.get("/api/auth/me").status_code == 401
