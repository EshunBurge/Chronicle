"""Tests run against a real PostgreSQL database: set TEST_DATABASE_URL to override."""

import os
import tempfile
import uuid

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://chronicle:chronicle@localhost:5432/chronicle_test")
os.environ.update(RATE_LIMIT_ENABLED="false", UPLOAD_DIR=tempfile.mkdtemp(), TMDB_API_KEY="",
                  IGDB_CLIENT_ID="", SIGNUP_CODE="", REDIS_URL="", SMTP_HOST="", ENVIRONMENT="development")

import pytest
from fastapi.testclient import TestClient

from app import providers
from app.db import Base, engine
from app.main import app


@pytest.fixture(autouse=True)
def database(monkeypatch):
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    # Tests never call outside services.
    monkeypatch.setattr(providers, "details", lambda *a: {})
    yield


def client_for(email: str | None = None) -> TestClient:
    client = TestClient(app, headers={"X-Chronicle": "1"})
    if email:
        response = client.post("/api/auth/register", json={"email": email, "password": "correct horse battery"})
        assert response.status_code == 201, response.text
    return client


@pytest.fixture
def anon():
    return client_for()


@pytest.fixture
def alice():
    return client_for("alice@example.com")


@pytest.fixture
def bob():
    return client_for("bob@example.com")


def log(client, title="Arrival", type="movie", **fields):
    body = {"media": {"type": type, "title": title}, "status": "completed", "finished_on": "2026-03-01", **fields}
    response = client.post("/api/experiences", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def new_uuid() -> str:
    return str(uuid.uuid4())
