from ..config import get_settings
from .base import Provider, year_of

BASE = "https://api.themoviedb.org/3"
IMAGE = "https://image.tmdb.org/t/p/w500"
DOCUMENTARY = 99


class TMDB(Provider):
    name, label = "tmdb", "TMDB"
    setup_hint = "Film and TV search needs TMDB_API_KEY on the server. You can still add titles by hand."

    @property
    def configured(self):
        return bool(get_settings().tmdb_api_key)

    def _get(self, path: str, **params):
        key = get_settings().tmdb_api_key
        headers = {}
        if key.startswith("eyJ"):  # v4 read access token
            headers["Authorization"] = f"Bearer {key}"
        else:
            params["api_key"] = key
        return self.request("GET", f"{BASE}{path}", params=params, headers=headers)

    def _genres(self, kind: str) -> dict[int, str]:
        return {g["id"]: g["name"] for g in self._get(f"/genre/{kind}/list")["genres"]}

    def _list(self, media_type: str, rows: list[dict], kind: str):
        names = self._genres(kind)
        out = []
        for row in rows:
            ids = row.get("genre_ids", [])
            kind_of = "documentary" if media_type == "movie" and DOCUMENTARY in ids else media_type
            out.append(self.result(
                kind_of, row["id"], row.get("title") or row.get("name") or "Untitled",
                year=year_of(row.get("release_date") or row.get("first_air_date")),
                cover_url=f"{IMAGE}{row['poster_path']}" if row.get("poster_path") else "",
                genres=[names[i] for i in ids if i in names], details={"description": row.get("overview")}))
        return out

    def search(self, media_type, query):
        kind = "tv" if media_type == "tv" else "movie"
        rows = self._get(f"/search/{kind}", query=query)["results"]
        if media_type == "documentary":
            rows = [r for r in rows if DOCUMENTARY in r.get("genre_ids", [])]
        return self._list(media_type, rows[:20], kind)

    def details(self, media_type, external_id):
        if not external_id.isdigit():
            return {}
        kind = "tv" if media_type == "tv" else "movie"
        d = self._get(f"/{kind}/{external_id}", append_to_response="credits")
        credits = d.get("credits", {})
        if kind == "tv":
            creator = ", ".join(c["name"] for c in d.get("created_by", []))
            extra = {"seasons": [{"season": s["season_number"], "episodes": s["episode_count"]}
                                 for s in d.get("seasons", []) if s["season_number"] > 0]}
        else:
            creator = ", ".join(c["name"] for c in credits.get("crew", []) if c.get("job") == "Director")
            extra = {"runtime": d.get("runtime")}
        extra["cast"] = [c["name"] for c in credits.get("cast", [])[:10]]
        extra["description"] = d.get("overview")
        return {"creator": creator[:500], "details": {k: v for k, v in extra.items() if v}}

    def trending(self, media_type):
        kind = "tv" if media_type == "tv" else "movie"
        return self._list(media_type, self._get(f"/trending/{kind}/week")["results"][:18], kind)

    def by_genre(self, media_type, genre, year=None):
        kind = "tv" if media_type == "tv" else "movie"
        ids = {name.lower(): i for i, name in self._genres(kind).items()}
        if genre.lower() not in ids:
            return []
        params = {"with_genres": ids[genre.lower()], "sort_by": "popularity.desc", "vote_count.gte": 200}
        if year:
            params["primary_release_year" if kind == "movie" else "first_air_date_year"] = year
        return self._list(media_type, self._get(f"/discover/{kind}", **params)["results"][:12], kind)
