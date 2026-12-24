from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Image, MediaItem, Tag


def owned(db: Session, model, record_id: str, user_id: str, lock: bool = False):
    """Fetch a record only if it belongs to the user. Other people's ids look missing."""
    query = select(model).where(model.id == record_id, model.user_id == user_id)
    if lock:
        query = query.with_for_update(of=model)
    record = db.scalars(query).unique().first()
    if record is None:
        raise HTTPException(404, "Not found.")
    return record


def existing(db: Session, model, record_id: str | None, user_id: str):
    """For idempotent creates: return the user's record if this id was already saved."""
    if not record_id:
        return None
    record = db.get(model, record_id)
    if record is not None and record.user_id != user_id:
        raise HTTPException(409, "That id cannot be used.")
    return record


def check_version(record, version: int, serializer) -> None:
    if record.version != version:
        raise HTTPException(409, {"code": "conflict", "message": "This was changed somewhere else.",
                                  "current": jsonable_encoder(serializer(record))})


def check_image(db: Session, image_id: str | None, user_id: str) -> None:
    if image_id:
        owned(db, Image, image_id, user_id)


def owned_media(db: Session, ids: list[str], user_id: str) -> list[MediaItem]:
    ids = list(dict.fromkeys(ids))
    found = {m.id: m for m in db.scalars(
        select(MediaItem).where(MediaItem.id.in_(ids), MediaItem.user_id == user_id))}
    if len(found) != len(ids):
        raise HTTPException(404, "Media not found.")
    return [found[i] for i in ids]


def tags_for(db: Session, names: list[str], user_id: str) -> list[Tag]:
    found = {t.name: t for t in db.scalars(select(Tag).where(Tag.user_id == user_id, Tag.name.in_(names)))}
    for name in names:
        if name not in found:
            found[name] = Tag(user_id=user_id, name=name)
            db.add(found[name])
    return [found[n] for n in names]


def like(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
