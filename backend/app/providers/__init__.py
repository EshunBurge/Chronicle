"""Modular metadata providers. To add a source, write a class and put it in PROVIDERS."""

import logging

import httpx

from .base import Provider, cached
from .igdb import IGDB
from .itunes import ITunes
from .musicbrainz import MusicBrainz
from .openlibrary import OpenLibrary
from .tmdb import TMDB

log = logging.getLogger("chronicle")

PROVIDERS: dict[str, Provider] = {p.name: p for p in (OpenLibrary(), TMDB(), MusicBrainz(), ITunes(), IGDB())}
BY_TYPE = {"book": "openlibrary", "movie": "tmdb", "tv": "tmdb", "documentary": "tmdb",
           "album": "musicbrainz", "podcast": "itunes", "game": "igdb"}


def safely(key: str, ttl: int, fetch):
    """Run a provider call, turning network and parsing failures into a readable message."""
    try:
        return cached(key, ttl, fetch), ""
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        log.warning("Provider call failed (%s)", type(error).__name__)
        return [], "The source did not respond. Try again, or add this by hand."


def search(media_type: str, query: str) -> dict:
    provider = PROVIDERS.get(BY_TYPE.get(media_type, ""))
    if provider is None:
        return {"results": [], "source": None, "message": "Custom media is added by hand."}
    if not provider.configured:
        return {"results": [], "source": provider.label, "message": provider.setup_hint}
    key = f"search:{provider.name}:{media_type}:{query.lower()}"
    results, message = safely(key, 3600, lambda: provider.search(media_type, query))
    if message and media_type == "album":
        fallback, failed = safely(f"search:apple-albums:{query.lower()}", 3600,
                                  lambda: PROVIDERS["itunes"].albums(query))
        if not failed:
            return {"results": fallback, "source": "Apple (MusicBrainz is busy)", "message": ""}
    return {"results": results, "source": provider.label, "message": message}


def details(provider_name: str, media_type: str, external_id: str) -> dict:
    provider = PROVIDERS.get(provider_name)
    if provider is None or not provider.configured:
        return {}
    found, _ = safely(f"details:{provider_name}:{media_type}:{external_id}", 86400,
                      lambda: provider.details(media_type, external_id))
    return found or {}
