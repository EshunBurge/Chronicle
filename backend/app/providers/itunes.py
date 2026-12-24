"""Apple's public search API and chart feeds (podcasts, and album charts for Discover)."""

from .base import Provider, year_of


class ITunes(Provider):
    name, label, min_interval = "itunes", "Apple Podcasts directory", 3.0  # about 20 calls a minute

    def albums(self, query: str) -> list[dict]:
        """Used when MusicBrainz is busy. Ids are Apple's, so they are labelled as such."""
        data = self.request("GET", "https://itunes.apple.com/search",
                            params={"term": query, "media": "music", "entity": "album", "limit": 20})
        out = []
        for a in data["results"]:
            item = self.result("album", a["collectionId"], a["collectionName"], creator=a.get("artistName"),
                               year=year_of(a.get("releaseDate")),
                               cover_url=a.get("artworkUrl100", "").replace("100x100", "600x600"),
                               genres=[a["primaryGenreName"]] if a.get("primaryGenreName") else [])
            item["provider"] = "apple-charts"
            out.append(item)
        return out

    def search(self, media_type, query):
        data = self.request("GET", "https://itunes.apple.com/search",
                            params={"term": query, "media": "podcast", "limit": 20})
        return [self.result(
            "podcast", p["collectionId"], p["collectionName"], creator=p.get("artistName"),
            year=year_of(p.get("releaseDate")), cover_url=p.get("artworkUrl600", ""),
            genres=[g for g in p.get("genres", []) if g != "Podcasts"],
        ) for p in data["results"] if p.get("collectionName")]

    def trending(self, media_type):
        feed = "toppodcasts" if media_type == "podcast" else "topalbums"
        data = self.request("GET", f"https://itunes.apple.com/us/rss/{feed}/limit=18/json")
        items = []
        for entry in data["feed"].get("entry", []):
            category = entry.get("category", {}).get("attributes", {}).get("label")
            image = entry.get("im:image", [{}])[-1].get("label", "").replace("170x170", "600x600")
            item = self.result(
                media_type, entry["id"]["attributes"]["im:id"], entry["im:name"]["label"],
                creator=entry.get("im:artist", {}).get("label"), cover_url=image,
                year=year_of(entry.get("im:releaseDate", {}).get("label")),
                genres=[category] if category else [])
            # Chart album ids are Apple's, not MusicBrainz ids, so keep them apart.
            if media_type == "album":
                item["provider"] = "apple-charts"
            items.append(item)
        return items
