import time
from datetime import datetime, timezone

from ..config import get_settings
from .base import Provider

FIELDS = ("fields name,cover.image_id,first_release_date,genres.name,platforms.name,summary,"
          "involved_companies.developer,involved_companies.company.name;")


class IGDB(Provider):
    name, label, min_interval = "igdb", "IGDB", 0.3
    setup_hint = ("Game search needs IGDB_CLIENT_ID and IGDB_CLIENT_SECRET on the server. "
                  "You can still add games by hand.")
    _token: tuple[str, float] = ("", 0)

    @property
    def configured(self):
        s = get_settings()
        return bool(s.igdb_client_id and s.igdb_client_secret)

    def _query(self, body: str) -> list[dict]:
        s = get_settings()
        token, expires = self._token
        if time.time() > expires:
            data = self.request("POST", "https://id.twitch.tv/oauth2/token", data={
                "client_id": s.igdb_client_id, "client_secret": s.igdb_client_secret,
                "grant_type": "client_credentials"})
            token = data["access_token"]
            IGDB._token = (token, time.time() + data["expires_in"] - 60)
        rows = self.request("POST", "https://api.igdb.com/v4/games", content=f"{FIELDS} {body}",
                            headers={"Client-ID": s.igdb_client_id, "Authorization": f"Bearer {token}"})
        return [self._game(g) for g in rows]

    def _game(self, g: dict) -> dict:
        released = g.get("first_release_date")
        cover = g.get("cover", {}).get("image_id")
        return self.result(
            "game", g["id"], g["name"],
            creator=", ".join(c["company"]["name"] for c in g.get("involved_companies", []) if c.get("developer")),
            year=datetime.fromtimestamp(released, timezone.utc).year if released else None,
            cover_url=f"https://images.igdb.com/igdb/image/upload/t_cover_big/{cover}.jpg" if cover else "",
            genres=[x["name"] for x in g.get("genres", [])],
            details={"platforms": [p["name"] for p in g.get("platforms", [])], "description": g.get("summary")})

    def search(self, media_type, query):
        safe = query.replace("\\", " ").replace('"', " ")
        return self._query(f'search "{safe}"; limit 20;')

    def trending(self, media_type):
        since = int(time.time()) - 180 * 86400
        return self._query(f"where first_release_date > {since} & total_rating_count > 5; "
                           "sort total_rating_count desc; limit 18;")

    def by_genre(self, media_type, genre, year=None):
        safe = genre.replace('"', "").replace("\\", "")
        return self._query(f'where genres.name ~ *"{safe}"* & total_rating_count > 50; '
                           "sort total_rating desc; limit 12;")
