import io
import zipfile

from .conftest import log


def test_collections_keep_order_and_share_items(alice):
    a, b = log(alice, "A")["media"]["id"], log(alice, "B")["media"]["id"]
    one = alice.post("/api/collections", json={"title": "Comfort"}).json()
    two = alice.post("/api/collections", json={"title": "Rainy days"}).json()
    for cid in (one["id"], two["id"]):
        alice.put(f"/api/collections/{cid}/items/{a}")
    alice.put(f"/api/collections/{one['id']}/items/{b}")
    reordered = alice.patch(f"/api/collections/{one['id']}", json={"media_ids": [b, a]}).json()
    assert [m["title"] for m in reordered["items"]] == ["B", "A"]
    assert len(alice.delete(f"/api/collections/{two['id']}/items/{a}").json()["items"]) == 0


def test_filtering_and_sorting(alice):
    log(alice, "Zed", "book", rating=4, favorite=True, tags=["family"])
    log(alice, "Amy", "movie", rating=10, finished_on="2025-05-05")
    log(alice, "100% Wolf", "movie")
    titles = lambda qs: [e["media"]["title"] for e in alice.get(f"/api/experiences?{qs}").json()["items"]]
    assert titles("type=book") == ["Zed"]
    assert titles("favorite=true") == ["Zed"] == titles("tag=family") == titles("q=zed")
    assert titles("min_rating=8") == ["Amy"]
    assert titles("date_to=2025-12-31") == ["Amy"]
    assert titles("sort=title") == ["100% Wolf", "Amy", "Zed"]
    assert titles("sort=highest")[0] == "Amy"
    assert titles("q=100%25") == ["100% Wolf"]
    page = alice.get("/api/experiences?page_size=2").json()
    assert page["has_more"] and len(page["items"]) == 2


def test_yearly_statistics_use_only_real_data(alice):
    for i in range(3):
        alice.post("/api/experiences", json={
            "media": {"type": "book", "title": f"SF {i}", "genres": ["science fiction"]},
            "finished_on": f"2026-10-0{i + 1}", "rating": 8})
    log(alice, "Old", finished_on="2024-01-01")
    stats = alice.get("/api/statistics/yearly?year=2026").json()
    assert stats["totals"]["completed"] == {"book": 3} and stats["totals"]["entries"] == 3
    assert stats["years"] == [2026, 2024]
    assert any("Science fiction" in line for line in stats["insights"])
    empty = alice.get("/api/statistics/yearly?year=2001").json()
    assert empty["insights"] == [] and empty["totals"]["entries"] == 0


def test_calendar_and_search(alice):
    film = log(alice, "Arrival", started_on="2026-03-01")
    alice.post("/api/reflections", json={"experience_id": film["id"], "entry_date": "2026-03-04",
                                         "body_html": "<p>heptapods</p>"})
    alice.post("/api/journal", json={"title": "On language", "entry_at": "2026-03-05T12:00:00Z",
                                     "media_ids": [film["media"]["id"]], "body_html": "<p>circular</p>"})
    events = alice.get("/api/calendar?start=2026-03-01&end=2026-03-31").json()
    assert sorted(e["kind"] for e in events) == ["finished", "journal", "reflection", "started"]
    assert len(alice.get("/api/search?q=heptapod").json()["reflections"]) == 1
    assert len(alice.get("/api/search?q=circular").json()["journal"]) == 1
    assert len(alice.get(f"/api/journal?media_id={film['media']['id']}").json()["items"]) == 1


def test_export_json_and_csv(alice):
    log(alice, "=HYPERLINK(1)", review="Lovely")
    data = alice.get("/api/export?format=json").json()
    assert data["experiences"][0]["review"] == "Lovely" and "password" not in str(data)
    archive = zipfile.ZipFile(io.BytesIO(alice.get("/api/export?format=csv").content))
    assert "'=HYPERLINK(1)" in archive.read("experiences.csv").decode()


def test_delete_account_removes_everything(alice):
    log(alice)
    assert alice.post("/api/account/delete", json={"password": "wrong"}).status_code == 403
    assert alice.post("/api/account/delete", json={"password": "correct horse battery"}).status_code == 204
    from app.db import Base, SessionLocal
    with SessionLocal() as db:
        for table in Base.metadata.sorted_tables:
            assert db.execute(table.select()).first() is None, table.name
