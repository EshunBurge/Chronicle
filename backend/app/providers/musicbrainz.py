import re

from .base import Provider, year_of

BASE = "https://musicbrainz.org/ws/2"


class MusicBrainz(Provider):
    # MusicBrainz allows one request per second.
    name, label, min_interval = "musicbrainz", "MusicBrainz and Cover Art Archive", 1.1

    def search(self, media_type, query):
        escaped = re.sub(r'([+\-!(){}\[\]^"~*?:\\/&|])', r"\\\1", query)
        data = self.request("GET", f"{BASE}/release-group", params={
            "query": f"{escaped} AND primarytype:(album OR ep)", "limit": 20, "fmt": "json"})
        return [self.result(
            "album", g["id"], g["title"],
            creator=", ".join(c["name"] for c in g.get("artist-credit", []) if "name" in c),
            year=year_of(g.get("first-release-date")),
            cover_url=f"https://coverartarchive.org/release-group/{g['id']}/front-500",
            genres=[t["name"] for t in sorted(g.get("tags", []), key=lambda t: -t.get("count", 0))[:4]],
        ) for g in data["release-groups"]]

    def details(self, media_type, external_id):
        if not re.fullmatch(r"[0-9a-f-]{36}", external_id):
            return {}
        data = self.request("GET", f"{BASE}/release", params={
            "release-group": external_id, "inc": "recordings", "limit": 1, "fmt": "json"})
        if not data["releases"]:
            return {}
        tracks = [t for medium in data["releases"][0].get("media", []) for t in medium.get("tracks", [])]
        runtime = sum(t.get("length") or 0 for t in tracks) // 60000
        return {"details": {"tracks": [t["title"] for t in tracks][:100], **({"runtime": runtime} if runtime else {})}}
