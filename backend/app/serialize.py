"""One place that decides what each record looks like over the wire."""

from .models import (Collection, JournalEntry, MediaExperience, MediaItem, Reflection)


def image_url(image_id: str | None) -> str:
    return f"/api/images/{image_id}" if image_id else ""


def media(m: MediaItem) -> dict:
    return {
        "id": m.id, "type": m.type, "custom_type": m.custom_type, "title": m.title, "creator": m.creator,
        "year": m.year, "genres": m.genres, "cover": image_url(m.cover_image_id) or m.cover_url,
        "cover_url": m.cover_url, "cover_image_id": m.cover_image_id,
        "provider": m.provider, "external_id": m.external_id, "details": m.details,
    }


def reflection(r: Reflection, with_media: bool = False) -> dict:
    data = {
        "id": r.id, "experience_id": r.experience_id, "title": r.title, "body_html": r.body_html,
        "body_text": r.body_text, "entry_date": r.entry_date, "mood": r.mood, "prompt": r.prompt,
        "private_notes": r.private_notes, "quotes": r.quotes, "spoiler": r.spoiler,
        "version": r.version, "updated_at": r.updated_at,
    }
    if with_media:
        data["media"] = media(r.experience.media)
    return data


def experience(e: MediaExperience) -> dict:
    return {
        "id": e.id, "media": media(e.media), "status": e.status, "status_note": e.status_note,
        "started_on": e.started_on, "finished_on": e.finished_on, "rating": e.rating,
        "favorite": e.favorite, "is_repeat": e.is_repeat, "review": e.review,
        "review_public": e.review_public, "progress": e.progress, "progress_total": e.progress_total,
        "tags": sorted(t.name for t in e.tags), "version": e.version,
        "created_at": e.created_at, "updated_at": e.updated_at,
        "episodes": [{"id": x.id, "season": x.season, "episode": x.episode, "title": x.title,
                      "watched_on": x.watched_on} for x in e.episodes],
        "reflections": [reflection(r) for r in e.reflections],
    }


def journal(j: JournalEntry) -> dict:
    return {
        "id": j.id, "title": j.title, "body_html": j.body_html, "body_text": j.body_text,
        "entry_at": j.entry_at, "mood": j.mood, "tags": sorted(t.name for t in j.tags),
        "media": [media(m) for m in j.media], "version": j.version, "updated_at": j.updated_at,
    }


def collection(c: Collection) -> dict:
    return {
        "id": c.id, "title": c.title, "description": c.description, "is_public": c.is_public,
        "cover": image_url(c.cover_image_id), "cover_image_id": c.cover_image_id,
        "items": [media(i.media) for i in c.items], "updated_at": c.updated_at,
    }
