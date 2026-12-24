import re

from .base import Provider

BASE = "https://openlibrary.org"
FIELDS = "key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median,publisher,subject"


class OpenLibrary(Provider):
    name, label, min_interval = "openlibrary", "Open Library", 0.4

    def _book(self, doc: dict) -> dict:
        cover = doc.get("cover_i") or doc.get("cover_id")
        authors = doc.get("author_name") or [a.get("name", "") for a in doc.get("authors", [])]
        subjects = [s for s in doc.get("subject", []) if len(s) < 30 and ":" not in s and "," not in s]
        return self.result(
            "book", doc["key"].rsplit("/", 1)[-1], doc["title"], creator=", ".join(authors[:3]),
            year=doc.get("first_publish_year"),
            cover_url=f"https://covers.openlibrary.org/b/id/{cover}-L.jpg" if cover else "",
            genres=subjects[:5],
            details={"isbn": (doc.get("isbn") or [None])[0], "pages": doc.get("number_of_pages_median"),
                     "publisher": (doc.get("publisher") or [None])[0]},
        )

    def search(self, media_type, query):
        data = self.request("GET", f"{BASE}/search.json", params={"q": query, "limit": 20, "fields": FIELDS})
        return [self._book(d) for d in data["docs"] if d.get("title")]

    def details(self, media_type, external_id):
        if not re.fullmatch(r"OL\d+W", external_id):
            return {}
        work = self.request("GET", f"{BASE}/works/{external_id}.json")
        text = work.get("description") or ""
        text = text.get("value", "") if isinstance(text, dict) else text
        return {"details": {"description": text[:5000]}} if text else {}

    def trending(self, media_type):
        data = self.request("GET", f"{BASE}/trending/weekly.json", params={"limit": 18})
        return [self._book(d) for d in data["works"] if d.get("title")]

    def by_genre(self, media_type, genre, year=None):
        params = {"subject": genre, "sort": "rating", "limit": 12, "fields": FIELDS}
        if year:
            params["q"] = f"first_publish_year:{int(year)}"
        data = self.request("GET", f"{BASE}/search.json", params=params)
        return [self._book(d) for d in data["docs"] if d.get("title")]
