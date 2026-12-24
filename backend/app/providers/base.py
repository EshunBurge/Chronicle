import json
import re
import threading
import time

import httpx
from redis.exceptions import RedisError

from ..config import get_settings
from ..ratelimit import redis_client

_cache: dict[str, tuple[float, str]] = {}
_throttle_lock = threading.Lock()
_last_call: dict[str, float] = {}


class Provider:
    name = ""
    label = ""  # shown to people as the data source
    min_interval = 0.0  # seconds between requests, to respect the source's limits
    setup_hint = ""

    @property
    def configured(self) -> bool:
        return True

    def search(self, media_type: str, query: str) -> list[dict]:
        raise NotImplementedError

    def details(self, media_type: str, external_id: str) -> dict:
        return {}

    def trending(self, media_type: str) -> list[dict]:
        return []

    def by_genre(self, media_type: str, genre: str, year: int | None = None) -> list[dict]:
        return []

    def request(self, method: str, url: str, **kwargs):
        if self.min_interval:
            with _throttle_lock:
                wait = _last_call.get(self.name, 0) + self.min_interval - time.monotonic()
                if wait > 0:
                    time.sleep(wait)
                _last_call[self.name] = time.monotonic()
        contact = get_settings().contact_email or "no-contact-configured"
        headers = {"User-Agent": f"Chronicle/1.0 ({contact})", **kwargs.pop("headers", {})}
        for attempt in range(3):
            response = httpx.request(method, url, headers=headers, timeout=10, follow_redirects=True, **kwargs)
            if response.status_code not in (429, 503) or attempt == 2:
                break
            time.sleep(1.5 * (attempt + 1))  # the source is busy; back off before retrying
        response.raise_for_status()
        return response.json()

    def result(self, media_type: str, external_id, title: str, **fields) -> dict:
        return {
            "type": media_type, "provider": self.name, "external_id": str(external_id), "title": title[:500],
            "creator": (fields.get("creator") or "")[:500], "year": fields.get("year"),
            "cover_url": fields.get("cover_url") or "",
            "genres": [g.lower()[:40] for g in fields.get("genres") or []][:8],
            "details": {k: v for k, v in (fields.get("details") or {}).items() if v},
        }


def year_of(value) -> int | None:
    match = re.match(r"(\d{4})", str(value or ""))
    return int(match.group(1)) if match else None


def cached(key: str, ttl: int, fetch):
    client = redis_client()
    if client is not None:
        try:
            if hit := client.get(key):
                return json.loads(hit)
            value = fetch()
            client.setex(key, ttl, json.dumps(value))
            return value
        except RedisError:
            pass
    hit = _cache.get(key)
    if hit and hit[0] > time.time():
        return json.loads(hit[1])
    value = fetch()
    if len(_cache) > 2000:
        _cache.clear()
    _cache[key] = (time.time() + ttl, json.dumps(value))
    return value
