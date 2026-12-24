from collections import Counter

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import providers
from ..db import get_db
from ..models import MediaExperience, MediaItem, User, UserProfile
from ..ratelimit import limit
from ..schemas import MediaType
from ..security import current_user

router = APIRouter(prefix="/discover", tags=["discover"], dependencies=[Depends(limit("discover", 30, 60))])

SECTIONS = [("movie", "Trending films", "tmdb"), ("book", "Popular books", "openlibrary"),
            ("tv", "Trending television", "tmdb"), ("album", "Top albums", "itunes"),
            ("podcast", "Popular podcasts", "itunes"), ("game", "Games people are playing", "igdb")]
LABELS = {"itunes": {"album": "Apple album chart", "podcast": "Apple podcast chart"}}


def section(media_type: str, title: str, provider_name: str, items_from) -> dict:
    provider = providers.PROVIDERS[provider_name]
    source = LABELS.get(provider_name, {}).get(media_type, provider.label)
    base = {"type": media_type, "title": title, "source": source, "items": []}
    if not provider.configured:
        return {**base, "message": provider.setup_hint}
    items, message = items_from(provider)
    return {**base, "items": items, "message": message}


@router.get("/trending")
def trending(type: MediaType | None = None, user: User = Depends(current_user)):
    return [section(t, title, name, lambda p, t=t: providers.safely(f"trend:{p.name}:{t}", 6 * 3600,
                                                                    lambda: p.trending(t)))
            for t, title, name in SECTIONS if type in (None, t)]


def taste(db: Session, user_id: str) -> list[tuple[str, str]]:
    """(media type, genre) pairs the person has shown they like, strongest first."""
    score: Counter = Counter()
    rows = db.execute(select(MediaItem.type, MediaItem.genres, MediaExperience.rating, MediaExperience.favorite)
                      .join(MediaExperience, MediaExperience.media_id == MediaItem.id)
                      .where(MediaItem.user_id == user_id, MediaExperience.status != "want",
                             MediaExperience.status != "abandoned"))
    for media_type, genres, rating, favorite in rows:
        weight = 1 + (2 if favorite else 0) + (2 if rating and rating >= 8 else 0) - (2 if rating and rating <= 4 else 0)
        for genre in genres:
            score[(media_type, genre)] += weight
    return [pair for pair, value in score.most_common() if value > 0]


@router.get("/recommended")
def recommended(type: MediaType | None = None, genre: str | None = Query(None, max_length=40),
                year: int | None = Query(None, ge=1800, le=2200),
                user: User = Depends(current_user), db: Session = Depends(get_db)):
    supported = {"book": "openlibrary", "movie": "tmdb", "tv": "tmdb", "game": "igdb"}
    if genre:
        picks = [(t, genre.lower(), f"Matching {genre.lower()}") for t in ([type] if type else ["book", "movie", "tv"])]
    else:
        picks = [(t, g, f"Because of the {g} you have enjoyed") for t, g in taste(db, user.id)]
        profile = db.get(UserProfile, user.id)
        for g in profile.favorite_genres:
            picks += [(t, g, f"Because you chose {g} as an interest") for t in (profile.favorite_categories or ["book"])]
        if type:
            picks = [p for p in picks if p[0] == type]
    have = {(t, title.lower()) for t, title in db.execute(
        select(MediaItem.type, MediaItem.title).where(MediaItem.user_id == user.id))}
    out, seen = [], set()
    for media_type, g, reason in picks:
        if len(out) >= 4 or media_type not in supported or (media_type, g) in seen:
            continue
        seen.add((media_type, g))
        built = section(media_type, reason, supported[media_type], lambda p: providers.safely(
            f"genre:{p.name}:{media_type}:{g}:{year}", 6 * 3600, lambda: p.by_genre(media_type, g, year)))
        built["items"] = [i for i in built["items"] if (i["type"], i["title"].lower()) not in have]
        if built["items"] or built.get("message"):
            out.append(built)
    return out
