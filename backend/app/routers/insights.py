"""Statistics, calendar and global search, all computed from the user's own records."""

import calendar as cal
from collections import Counter, defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import cast, or_, select, String
from sqlalchemy.orm import Session

from .. import serialize
from ..db import get_db
from ..models import (Collection, JournalEntry, MediaExperience, MediaItem, Reflection, Tag, User)
from ..security import current_user
from .common import like

statistics = APIRouter(prefix="/statistics", tags=["statistics"])
calendar = APIRouter(prefix="/calendar", tags=["calendar"])
search = APIRouter(prefix="/search", tags=["search"])

E, M = MediaExperience, MediaItem
PLURAL = {"book": "books", "movie": "films", "tv": "shows", "album": "albums", "podcast": "podcasts",
          "game": "games", "documentary": "documentaries", "custom": "other works"}


def load(db: Session, user_id: str) -> list[MediaExperience]:
    return list(db.scalars(select(E).where(E.user_id == user_id)).unique())


def day_of(e: MediaExperience) -> date:
    return e.finished_on or e.started_on or e.created_at.date()


def ranked(counter: Counter, n: int = 10) -> list[dict]:
    return [{"name": k, "count": v} for k, v in counter.most_common(n)]


def mean(values: list[int]) -> float | None:
    return round(sum(values) / len(values), 2) if values else None


def summary(db: Session, user_id: str, year: int | None) -> dict:
    everything = load(db, user_id)
    logged = [e for e in everything if e.status != "want" and (year is None or day_of(e).year == year)]
    done = [e for e in logged if e.status == "completed"]
    reflections = [d for d in db.scalars(select(Reflection.entry_date).where(Reflection.user_id == user_id))
                   if year is None or d.year == year]
    genres, rated_genres, months = Counter(), defaultdict(list), Counter()
    for e in logged:
        genres.update(e.media.genres)
        months[day_of(e).strftime("%Y-%m")] += 1
        if e.rating:
            for g in e.media.genres:
                rated_genres[g].append(e.rating)
    ratings_by_month = defaultdict(list)
    for e in done:
        if e.rating:
            ratings_by_month[day_of(e).strftime("%Y-%m")].append(e.rating)
    release_years = Counter(e.media.year for e in done if e.media.type == "movie" and e.media.year)
    return {
        "year": year,
        "totals": {"entries": len(logged), "completed": dict(Counter(e.media.type for e in done)),
                   "reflections": len(reflections), "favorites": sum(e.favorite for e in logged),
                   "abandoned": sum(e.status == "abandoned" for e in logged),
                   "pages_read": sum(e.media.details.get("pages") or e.progress_total or 0
                                     for e in done if e.media.type == "book"
                                     and isinstance(e.media.details.get("pages") or e.progress_total or 0, int))},
        "monthly": [{"month": k, "count": v} for k, v in sorted(months.items())],
        "yearly": [{"name": str(k), "count": v} for k, v in
                   sorted(Counter(day_of(e).year for e in everything if e.status != "want").items())],
        "categories": ranked(Counter(e.media.type for e in logged)),
        "genres": ranked(genres),
        "top_rated_genres": sorted(
            [{"name": g, "average": mean(v), "count": len(v)} for g, v in rated_genres.items() if len(v) >= 2],
            key=lambda x: (-x["average"], -x["count"]))[:8],
        "average_ratings": [{"month": k, "average": mean(v)} for k, v in sorted(ratings_by_month.items())],
        "movies_by_release_year": [{"name": str(k), "count": v} for k, v in sorted(release_years.items())],
        "years": sorted({day_of(e).year for e in everything if e.status != "want"}, reverse=True),
        "highlights": [serialize.experience(e) for e in
                       sorted([e for e in done if e.favorite or (e.rating or 0) >= 9],
                              key=lambda e: (-(e.rating or 0), day_of(e)))[:8]],
        "insights": insights(logged, done, len(reflections), genres, months, year),
    }


def insights(logged, done, reflections: int, genres: Counter, months: Counter, year) -> list[str]:
    """Only statements the data supports: thresholds and clear winners, never guesses."""
    when = f"in {year}" if year else "so far"
    out = []
    top = genres.most_common(2)
    if top and top[0][1] >= 3 and (len(top) == 1 or top[0][1] > top[1][1]):
        out.append(f"{top[0][0].capitalize()} was your most logged genre {when}, with {top[0][1]} entries.")
    busiest = months.most_common(2)
    if len(months) >= 2 and busiest[0][1] > busiest[1][1]:
        y, m = busiest[0][0].split("-")
        label = cal.month_name[int(m)] + ("" if year else f" {y}")
        out.append(f"{label} was your most active month, with {busiest[0][1]} entries.")
    if reflections:
        out.append(f"You wrote {reflections} reflection{'s' if reflections != 1 else ''} {when}.")
    for media_type in ("movie", "book"):
        liked = Counter((e.media.year // 10) * 10 for e in done
                        if e.media.type == media_type and e.media.year and (e.rating or 0) >= 8)
        total = sum(liked.values())
        if total >= 4:
            decade, count = liked.most_common(1)[0]
            if count * 2 > total:
                out.append(f"Most of your highest-rated {PLURAL[media_type]} came from the {decade}s.")
    again = sum(e.is_repeat for e in done)
    if again:
        out.append(f"You returned to something you already knew {again} time{'s' if again != 1 else ''}.")
    return out


@statistics.get("/overview")
def overview(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return summary(db, user.id, None)


@statistics.get("/yearly")
def yearly(year: int = Query(ge=1900, le=2200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    return summary(db, user.id, year)


@statistics.get("/categories")
def categories(user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = summary(db, user.id, None)
    return {k: data[k] for k in ("categories", "genres", "top_rated_genres")}


@calendar.get("")
def events(start: date, end: date, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if end < start or (end - start).days > 800:
        raise HTTPException(422, "Choose a range of up to two years.")
    out = []

    def add(day, kind, item, link, detail=""):
        if day and start <= day <= end:
            out.append({"date": day, "kind": kind, "link": link, "detail": detail,
                        "media": serialize.media(item) if item else None})

    for e in load(db, user.id):
        link = f"/media/{e.media_id}"
        if e.status != "want":
            add(e.started_on, "started", e.media, link)
        if e.status == "completed":
            add(e.finished_on, "finished", e.media, link)
        for x in e.episodes:
            add(x.watched_on, "episode", e.media, link, f"Season {x.season}, episode {x.episode}")
        for r in e.reflections:
            add(r.entry_date, "reflection", e.media, link, r.title or r.body_text[:120])
    for j in db.scalars(select(JournalEntry).where(
            JournalEntry.user_id == user.id, JournalEntry.entry_at >= start - timedelta(days=1),
            JournalEntry.entry_at < end + timedelta(days=2))).unique():
        # The browser places journal entries by its own time zone, using entry_at.
        out.append({"date": j.entry_at.date(), "at": j.entry_at, "kind": "journal",
                    "link": f"/journal/{j.id}", "detail": j.title or j.body_text[:120], "media": None})
    return sorted(out, key=lambda x: x["date"], reverse=True)


@search.get("")
def everywhere(q: str = Query(min_length=1, max_length=200), user: User = Depends(current_user),
               db: Session = Depends(get_db)):
    term = like(q)

    def match(*columns):
        return or_(*[c.ilike(term, escape="\\") for c in columns])

    media = db.scalars(select(M).where(M.user_id == user.id, match(M.title, M.creator, cast(M.genres, String)))
                       .order_by(M.title).limit(20))
    reflections = db.scalars(select(Reflection).where(
        Reflection.user_id == user.id, match(Reflection.title, Reflection.body_text, Reflection.private_notes,
                                             cast(Reflection.quotes, String)))
        .order_by(Reflection.entry_date.desc()).limit(20))
    notes = db.scalars(select(JournalEntry).where(
        JournalEntry.user_id == user.id, match(JournalEntry.title, JournalEntry.body_text))
        .order_by(JournalEntry.entry_at.desc()).limit(20)).unique()
    groups = db.scalars(select(Collection).where(
        Collection.user_id == user.id, match(Collection.title, Collection.description)).limit(20)).unique()
    logs = db.scalars(select(E).join(M).where(E.user_id == user.id, match(E.review, E.status_note))
                      .limit(20)).unique()
    tags = db.scalars(select(Tag.name).where(Tag.user_id == user.id, match(Tag.name)).limit(20))
    return {
        "media": [serialize.media(m) for m in media],
        "reflections": [serialize.reflection(r, with_media=True) for r in reflections],
        "experiences": [serialize.experience(e) for e in logs],
        "journal": [serialize.journal(j) for j in notes],
        "collections": [serialize.collection(c) for c in groups],
        "tags": list(tags),
    }
