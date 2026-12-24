import io

from app.config import Settings, get_settings

from .conftest import client_for

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20


def test_host_database_addresses_and_render_url():
    s = Settings(_env_file=None, database_url="postgres://u:p@h/d?sslmode=require",
                 render_external_url="https://x.onrender.com")
    assert s.database_url == "postgresql+psycopg://u:p@h/d?sslmode=require"
    assert s.app_url == "https://x.onrender.com" and s.origins == ["https://x.onrender.com"]


def test_images_are_stored_private_and_capped(alice, bob, monkeypatch):
    made = alice.post("/api/images", files={"file": ("a.png", io.BytesIO(PNG), "image/png")})
    assert made.status_code == 201
    assert alice.get(made.json()["url"]).content == PNG
    assert bob.get(made.json()["url"]).status_code == 404
    monkeypatch.setattr(get_settings(), "max_images_per_user", 1)
    assert alice.post("/api/images", files={"file": ("b.png", io.BytesIO(PNG), "image/png")}).status_code == 409


def test_invite_code(monkeypatch):
    monkeypatch.setattr(get_settings(), "signup_code", "open-sesame")
    body = {"email": "n@example.com", "password": "correct horse battery"}
    anon = client_for()
    assert anon.get("/api/config").json()["signup_code_required"] is True
    assert anon.post("/api/auth/register", json=body).status_code == 403
    assert anon.post("/api/auth/register", json={**body, "signup_code": "open-sesame"}).status_code == 201


def test_password_change_signs_out_other_devices(alice):
    other = client_for()
    login = {"email": "alice@example.com", "password": "correct horse battery"}
    assert other.post("/api/auth/login", json=login).status_code == 200
    wrong = {"current_password": "nope", "new_password": "a brand new passphrase"}
    assert alice.post("/api/auth/password-change", json=wrong).status_code == 403
    right = {**wrong, "current_password": "correct horse battery"}
    assert alice.post("/api/auth/password-change", json=right).status_code == 204
    assert alice.get("/api/auth/me").status_code == 200
    assert other.get("/api/auth/me").status_code == 401
    assert other.post("/api/auth/login", json=login).status_code == 401


def test_operator_reset_link(alice):
    from app.admin import reset_link

    token = reset_link("alice@example.com").split("#")[1]
    body = {"token": token, "password": "set by the operator"}
    assert client_for().post("/api/auth/password-reset/confirm", json=body).status_code == 204
    assert reset_link("nobody@example.com") is None
