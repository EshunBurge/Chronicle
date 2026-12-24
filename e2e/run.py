"""End-to-end run of the ten core scenarios against the built app and a real database.

    cd frontend && npm run build && cd .. && python e2e/run.py
"""

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PORT = 8765
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("SHOTS", tempfile.mkdtemp()))
DB = os.environ.get("E2E_DATABASE_URL", "postgresql+psycopg://chronicle:chronicle@localhost:5432/chronicle_test")
env = {**os.environ, "DATABASE_URL": DB, "ALLOWED_ORIGINS": BASE, "UPLOAD_DIR": tempfile.mkdtemp(),
       "RATE_LIMIT_ENABLED": "false", "SIGNUP_CODE": "", "ENVIRONMENT": "development", "TMDB_API_KEY": "", "IGDB_CLIENT_ID": ""}
backend = ROOT / "backend"
subprocess.run([sys.executable, "-c", "from app.db import Base,engine; import app.models; "
                "Base.metadata.drop_all(engine); Base.metadata.create_all(engine)"], cwd=backend, env=env, check=True)
server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(PORT), "--log-level", "warning"],
                          cwd=backend, env=env)
for _ in range(50):
    try:
        urllib.request.urlopen(f"{BASE}/api/health")
        break
    except OSError:
        time.sleep(0.2)

errors: list[str] = []


def step(name):
    print("ok:", name, flush=True)


def log_manual(page, kind, title, status="completed", finished=None, rating=None, thought=None, tags=""):
    page.get_by_role("button", name="Log Something").first.click()
    d = page.get_by_role("dialog")
    d.get_by_role("group", name="Kind of media").get_by_role("button", name=kind, exact=True).click()
    by_hand = d.get_by_role("button", name="Can't find it? Add it by hand")
    if by_hand.count():
        by_hand.click()
    d.get_by_label("Title", exact=True).fill(title)
    d.get_by_role("button", name="Continue").click()
    d.get_by_label("Status").select_option(status)
    if finished:
        d.get_by_label("Finished").fill(finished)
    if rating:
        d.get_by_role("button", name=f"Rate {rating} out of 5").click()
    if thought:
        d.get_by_label("A first thought, optional").fill(thought)
    d.get_by_label("Tags, separated by commas").fill(tags)
    d.get_by_role("button", name="Save", exact=True).click()
    expect(d).to_be_hidden()


try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1280, "height": 900}, base_url=BASE)
        page = context.new_page()
        page.set_default_timeout(10000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())

        page.goto("/")
        page.get_by_role("button", name="Create an account").click()
        page.get_by_label("Your name, optional").fill("Sam Reader")
        page.get_by_label("Email").fill("sam@example.com")
        page.get_by_label("Password, at least 10 characters").fill("a long passphrase")
        page.get_by_role("button", name="Create account").click()
        page.get_by_role("button", name="Skip setup").click()
        expect(page.get_by_role("heading", name="Sam")).to_be_visible()
        step("register and onboarding")

        log_manual(page, "Book", "Piranesi", finished="2026-11-09", rating=5, tags="fantasy",
                   thought="The house felt kinder than any place I have read about.")
        step("1 log a book")
        log_manual(page, "Film", "Arrival", finished="2025-02-14", rating=4, tags="family")
        step("2 log a movie")
        log_manual(page, "Album", "Blonde", status="current")

        page.goto("/chronicle")
        page.get_by_role("link", name="Arrival").click()
        page.get_by_role("button", name="Log it again").click()
        d = page.get_by_role("dialog")
        d.get_by_role("button", name="Rate 5 out of 5").click()
        d.get_by_role("button", name="Save", exact=True).click()
        expect(page.get_by_role("heading", name="Completed, again")).to_be_visible()
        expect(page.get_by_role("heading", name="Completed", exact=True)).to_be_visible()
        step("3 watch the same movie again, history kept")

        for text in ("Language shapes how you hold time.", "Second viewing: it is about grief."):
            page.get_by_role("button", name="Write a reflection").first.click()
            page.get_by_role("textbox", name="Reflection", exact=True).fill(text)
            page.get_by_role("button", name="Save reflection").click()
            expect(page.get_by_role("textbox", name="Reflection", exact=True)).to_have_count(0)
            expect(page.locator(".prose-journal", has_text=text)).to_be_visible()
        step("4 multiple reflections on one item")

        page.goto("/collections")
        page.get_by_role("button", name="New collection").click()
        d = page.get_by_role("dialog")
        d.get_by_label("Title").fill("Films that stayed")
        d.get_by_role("button", name="Create collection").click()
        expect(page.get_by_role("heading", name="Films that stayed")).to_be_visible()
        page.goto("/chronicle")
        page.get_by_role("link", name="Arrival").first.click()
        page.get_by_role("checkbox", name="Films that stayed").click()
        expect(page.get_by_role("checkbox", name="Films that stayed")).to_be_checked()
        step("5 create a collection and add to it")

        page.goto("/chronicle?view=list")
        page.get_by_text("Filters", exact=True).click()
        page.get_by_label("Media type").select_option("book")
        expect(page.get_by_text("1 entry")).to_be_visible()
        step("6 filter the archive")

        page.goto("/statistics")
        page.get_by_role("combobox", name="Year").select_option("2026")
        expect(page.get_by_role("heading", name="Your 2026")).to_be_visible()
        expect(page.get_by_text("You wrote 3 reflections in 2026.")).to_be_visible()
        page.screenshot(path=SHOTS / "stats.png")
        step("7 yearly statistics")

        page.goto("/journal/new")
        page.get_by_label("Entry title").fill("On rereading")
        page.get_by_role("textbox", name="Journal entry").fill("Some books are places.")
        page.get_by_role("button", name="Save entry").click()
        expect(page.get_by_role("heading", name="On rereading")).to_be_visible()
        step("journal entry")

        # Offline: the app shell and cached data must survive a reload.
        page.goto("/chronicle")
        page.evaluate("navigator.serviceWorker.ready.then(() => true)")
        page.goto("/chronicle")
        expect(page.get_by_role("link", name="Piranesi").first).to_be_visible()
        page.get_by_role("link", name="Piranesi").first.click()
        expect(page.get_by_role("heading", name="Piranesi")).to_be_visible()
        time.sleep(1.5)
        context.set_offline(True)
        page.reload()
        expect(page.get_by_role("heading", name="Piranesi")).to_be_visible()
        expect(page.get_by_text("You're offline").first).to_be_visible()
        step("offline: cached entry opens after reload")

        page.get_by_role("button", name="Write a reflection").click()
        page.get_by_role("textbox", name="Reflection", exact=True).fill("Written on a train with no signal.")
        time.sleep(0.5)
        page.reload()
        page.get_by_role("button", name="Write a reflection").click()
        expect(page.get_by_role("textbox", name="Reflection", exact=True)).to_have_text("Written on a train with no signal.")
        step("offline: draft survives reload")
        page.get_by_role("button", name="Save reflection").click()
        log_manual(page, "Book", "Logged offline")
        expect(page.get_by_text("2 waiting to sync").or_(page.get_by_text("You're offline")).first).to_be_visible()
        context.set_offline(False)
        page.evaluate("window.dispatchEvent(new Event('online'))")

        def server_data():
            return page.evaluate("fetch('/api/export?format=json').then(r => r.json())")

        for _ in range(30):
            text = json.dumps(server_data())
            if "no signal" in text and "Logged offline" in text:
                break
            time.sleep(0.3)
        assert "no signal" in text and "Logged offline" in text, "offline changes did not sync"
        step("8 offline drafting and logging sync on reconnect")

        # Conflict: the same reflection is edited elsewhere while this device is offline.
        data = server_data()
        entry = next(e for e in data["experiences"] if e["media"]["title"] == "Piranesi")
        target = next(r for r in entry["reflections"] if "no signal" in r["body_text"])
        page.goto(f"/media/{entry['media']['id']}")
        expect(page.locator(".prose-journal", has_text="no signal")).to_be_visible()
        other = browser.new_context(base_url=BASE)
        headers = {"X-Chronicle": "1"}
        other.request.post("/api/auth/login", headers=headers, data={"email": "sam@example.com", "password": "a long passphrase"})
        context.set_offline(True)
        other.request.patch(f"/api/reflections/{target['id']}", headers=headers, data={"version": 1, "body_html": "<p>Edited on the laptop.</p>"})
        page.locator("div.border-t", has_text="no signal").get_by_role("button", name="Edit reflection").click()
        page.get_by_role("textbox", name="Reflection", exact=True).fill("Edited on the phone.")
        page.get_by_role("button", name="Save reflection").click()
        context.set_offline(False)
        page.evaluate("window.dispatchEvent(new Event('online'))")
        page.get_by_role("link", name="1 change needs your decision").click()
        expect(page.get_by_text("Edited on the laptop.")).to_be_visible()
        expect(page.get_by_text("Edited on the phone.")).to_be_visible()
        page.screenshot(path=SHOTS / "conflict.png")
        assert "Edited on the laptop." in json.dumps(server_data()) and "on the phone" not in json.dumps(server_data())
        page.get_by_role("button", name="Keep both").click()
        for _ in range(30):
            text = json.dumps(server_data())
            if "on the phone" in text:
                break
            time.sleep(0.3)
        assert "Edited on the laptop." in text and "Edited on the phone." in text
        step("sync conflict keeps both versions")

        page.goto("/settings")
        with page.expect_download() as download:
            page.get_by_role("link", name="Export JSON").click()
        exported = json.loads(Path(download.value.path()).read_text())
        assert len(exported["experiences"]) == 5 and len(exported["journal"]) == 1
        step("9 export")

        stranger = browser.new_context(base_url=BASE)
        stranger.request.post("/api/auth/register", headers=headers, data={"email": "eve@example.com", "password": "another passphrase"})
        assert stranger.request.get(f"/api/reflections/{target['id']}").status == 404
        assert stranger.request.get(f"/api/experiences/{entry['id']}").status == 404
        step("10 another user cannot read private entries")

        for name, url in [("home", "/"), ("grid", "/chronicle"), ("calendar", "/calendar"), ("media", f"/media/{entry['media']['id']}")]:
            page.goto(url)
            page.wait_for_load_state("networkidle")
            page.screenshot(path=SHOTS / f"{name}.png")

        phone = browser.new_context(viewport={"width": 375, "height": 780}, base_url=BASE, color_scheme="dark")
        phone.request.post("/api/auth/login", headers=headers, data={"email": "sam@example.com", "password": "a long passphrase"})
        small = phone.new_page()
        small.on("pageerror", lambda e: errors.append(str(e)))
        for url in ["/", "/chronicle", "/journal/new", "/discover", "/settings", "/search?q=grief", "/calendar", "/profile", "/statistics", "/collections", f"/media/{entry['media']['id']}"]:
            small.goto(url)
            small.wait_for_load_state("networkidle")
            width = small.evaluate("document.documentElement.scrollWidth")
            wide = small.evaluate("[...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > 376).slice(0,5).map(e => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().width))")
            assert width <= 376, f"{url} scrolls sideways ({width}px) {wide}"
            if url in ("/", f"/media/{entry['media']['id']}"):
                small.screenshot(path=SHOTS / ("phone-home.png" if url == "/" else "phone-media.png"))
        step("phone layout has no sideways scroll")
finally:
    server.terminate()

assert not errors, errors
print("ALL PASSED. Screenshots in", SHOTS)
