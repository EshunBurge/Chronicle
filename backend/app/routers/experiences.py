from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import serialize
from ..db import get_db
from ..models import CollectionItem, EpisodeLog, ExperienceTag, MediaExperience, MediaItem, Tag, User
from ..schemas import EpisodeIn, ExperienceIn, ExperiencePatch, MediaType, Status
from ..security import current_user
from .common import check_version, existing, like, owned, tags_for
from .media import create_media

router = APIRouter(prefix="/experiences", tags=["experiences"])
E, M = MediaExperience, MediaItem

Sort = Literal["added", "completed", "oldest", "highest", "lowest", "title"]
ORDER = {
    "added": [E.created_at.desc()],
    "completed": [E.finished_on.desc().nulls_last(), E.created_at.desc()],
    "oldest": [func.coalesce(E.finished_on, E.started_on, func.date(E.created_at)).asc()],
    "highest": [E.rating.desc().nulls_last(), E.created_at.desc()],
    "lowest": [E.rating.asc().nulls_last(), E.created_at.desc()],
    "title": [func.lower(M.title).asc()],
}


@router.get("")
def index(user: User = Depends(current_user), db: Session = Depends(get_db),
          type: MediaType | None = None, status: Status | None = None, favorite: bool | None = None,
          min_rating: int | None = Query(None, ge=1, le=10), genre: str | None = None,
          tag: str | None = None, collection_id: str | None = None,
          date_from: date | None = None, date_to: date | None = None,
          q: str | None = Query(None, max_length=200), repeated: bool | None = None,
          sort: Sort = "added", page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=100)):
    query = select(E).join(M, E.media_id == M.id).where(E.user_id == user.id)
    if type:
        query = query.where(M.type == type)
    if status:
        query = query.where(E.status == status)
    if favorite is not None:
        query = query.where(E.favorite == favorite)
    if min_rating:
        query = query.where(E.rating >= min_rating)
    if genre:
        query = query.where(M.genres.contains([genre.lower()]))
    if tag:
        query = query.where(E.id.in_(select(ExperienceTag.experience_id).join(Tag)
                                     .where(Tag.user_id == user.id, Tag.name == tag.lower())))
    if collection_id:
        query = query.where(M.id.in_(select(CollectionItem.media_id)
                                     .where(CollectionItem.collection_id == collection_id)))
    day = func.coalesce(E.finished_on, E.started_on, func.date(E.created_at))
    if date_from:
        query = query.where(day >= date_from)
    if date_to:
        query = query.where(day <= date_to)
    if q:
        query = query.where(or_(M.title.ilike(like(q), escape="\\"), M.creator.ilike(like(q), escape="\\")))
    if repeated:
        query = query.where(E.media_id.in_(select(E.media_id).where(E.user_id == user.id, E.status == "completed")
                                           .group_by(E.media_id).having(func.count() > 1)))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(*ORDER[sort], E.id).offset((page - 1) * page_size).limit(page_size)).unique()
    return {"items": [serialize.experience(e) for e in rows], "total": total, "page": page,
            "page_size": page_size, "has_more": page * page_size < total}


@router.get("/facets")
def facets(user: User = Depends(current_user), db: Session = Depends(get_db)):
    genres = sorted({g for row in db.scalars(select(M.genres).where(M.user_id == user.id)) for g in row})
    tags = list(db.scalars(select(Tag.name).where(Tag.user_id == user.id).order_by(Tag.name)))
    return {"genres": genres, "tags": tags}


@router.post("", status_code=201)
def create(body: ExperienceIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if found := existing(db, E, body.id, user.id):
        return serialize.experience(found)
    item = create_media(db, user.id, body.media) if body.media else owned(db, M, body.media_id, user.id)
    data = body.model_dump(exclude={"id", "media", "media_id", "tags", "is_repeat"})
    repeat = body.is_repeat
    if repeat is None:
        repeat = body.status != "want" and db.scalar(select(func.count()).where(
            E.media_id == item.id, E.status == "completed")) > 0
    record = E(user_id=user.id, media=item, is_repeat=repeat, **data)
    if body.id:
        record.id = body.id
    record.tags = tags_for(db, body.tags, user.id)
    db.add(record)
    db.commit()
    db.refresh(record)
    return serialize.experience(record)


@router.get("/{experience_id}")
def show(experience_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return serialize.experience(owned(db, E, experience_id, user.id))


@router.patch("/{experience_id}")
def update(experience_id: str, body: ExperiencePatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, E, experience_id, user.id, lock=True)
    check_version(record, body.version, serialize.experience)
    data = body.model_dump(exclude_unset=True, exclude={"version", "tags"})
    required = ("status", "status_note", "favorite", "is_repeat", "review", "review_public")
    if any(k in data and data[k] is None for k in required):
        raise HTTPException(422, "Those fields cannot be empty.")
    for key, value in data.items():
        setattr(record, key, value)
    if record.started_on and record.finished_on and record.finished_on < record.started_on:
        raise HTTPException(422, "The finish date is before the start date.")
    if body.tags is not None:
        record.tags = tags_for(db, body.tags, user.id)
    record.version += 1
    db.commit()
    db.refresh(record)
    return serialize.experience(record)


@router.delete("/{experience_id}", status_code=204)
def remove(experience_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, E, experience_id, user.id))
    db.commit()


@router.post("/{experience_id}/episodes", status_code=201)
def log_episode(experience_id: str, body: EpisodeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, E, experience_id, user.id)
    entry = next((x for x in record.episodes if (x.season, x.episode) == (body.season, body.episode)), None)
    if entry is None:
        record.episodes.append(EpisodeLog(user_id=user.id, **body.model_dump()))
    else:
        for key, value in body.model_dump().items():
            setattr(entry, key, value)
    db.commit()
    db.refresh(record)
    return serialize.experience(record)


@router.delete("/{experience_id}/episodes/{episode_id}", status_code=204)
def remove_episode(experience_id: str, episode_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    entry = owned(db, EpisodeLog, episode_id, user.id)
    if entry.experience_id != experience_id:
        raise HTTPException(404, "Not found.")
    db.delete(entry)
    db.commit()
