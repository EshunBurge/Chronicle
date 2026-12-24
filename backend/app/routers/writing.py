"""Reflections (about an experience) and the free-form journal."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import serialize
from ..db import get_db
from ..models import JournalEntry, JournalMedia, JournalTag, MediaExperience, Reflection, Tag, User
from ..sanitize import rich_text
from ..schemas import JournalIn, JournalPatch, ReflectionIn, ReflectionPatch
from ..security import current_user
from .common import check_version, existing, like, owned, owned_media, tags_for

reflections = APIRouter(prefix="/reflections", tags=["reflections"])
journal = APIRouter(prefix="/journal", tags=["journal"])


def page_of(db, query, serializer, page: int, page_size: int = 30):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    rows = db.scalars(query.offset((page - 1) * page_size).limit(page_size)).unique()
    return {"items": [serializer(r) for r in rows], "total": total, "page": page,
            "page_size": page_size, "has_more": page * page_size < total}


def apply(record, data: dict) -> None:
    if any(v is None for v in data.values()):
        raise HTTPException(422, "Those fields cannot be empty.")
    if "body_html" in data:
        data["body_html"], data["body_text"] = rich_text(data["body_html"])
    for key, value in data.items():
        setattr(record, key, value)


@reflections.get("")
def list_reflections(user: User = Depends(current_user), db: Session = Depends(get_db), page: int = Query(1, ge=1)):
    query = select(Reflection).where(Reflection.user_id == user.id).order_by(
        Reflection.entry_date.desc(), Reflection.created_at.desc())
    return page_of(db, query, lambda r: serialize.reflection(r, with_media=True), page)


@reflections.get("/{reflection_id}")
def show_reflection(reflection_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return serialize.reflection(owned(db, Reflection, reflection_id, user.id), with_media=True)


@reflections.post("", status_code=201)
def create_reflection(body: ReflectionIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if found := existing(db, Reflection, body.id, user.id):
        return serialize.reflection(found)
    owned(db, MediaExperience, body.experience_id, user.id)
    record = Reflection(user_id=user.id, experience_id=body.experience_id)
    if body.id:
        record.id = body.id
    apply(record, body.model_dump(exclude={"id", "experience_id"}))
    db.add(record)
    db.commit()
    return serialize.reflection(record)


@reflections.patch("/{reflection_id}")
def update_reflection(reflection_id: str, body: ReflectionPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, Reflection, reflection_id, user.id, lock=True)
    check_version(record, body.version, serialize.reflection)
    apply(record, body.model_dump(exclude_unset=True, exclude={"version"}))
    record.version += 1
    db.commit()
    return serialize.reflection(record)


@reflections.delete("/{reflection_id}", status_code=204)
def delete_reflection(reflection_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, Reflection, reflection_id, user.id))
    db.commit()


@journal.get("")
def list_journal(user: User = Depends(current_user), db: Session = Depends(get_db),
                 q: str | None = Query(None, max_length=200), tag: str | None = None,
                 mood: str | None = None, media_id: str | None = None, page: int = Query(1, ge=1)):
    J = JournalEntry
    query = select(J).where(J.user_id == user.id)
    if q:
        query = query.where(or_(J.title.ilike(like(q), escape="\\"), J.body_text.ilike(like(q), escape="\\")))
    if tag:
        query = query.where(J.id.in_(select(JournalTag.journal_id).join(Tag)
                                     .where(Tag.user_id == user.id, Tag.name == tag.lower())))
    if mood:
        query = query.where(J.mood == mood)
    if media_id:
        query = query.where(J.id.in_(select(JournalMedia.journal_id).where(JournalMedia.media_id == media_id)))
    return page_of(db, query.order_by(J.entry_at.desc()), serialize.journal, page)


@journal.get("/{entry_id}")
def show_journal(entry_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return serialize.journal(owned(db, JournalEntry, entry_id, user.id))


@journal.post("", status_code=201)
def create_journal(body: JournalIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if found := existing(db, JournalEntry, body.id, user.id):
        return serialize.journal(found)
    record = JournalEntry(user_id=user.id)
    if body.id:
        record.id = body.id
    apply(record, body.model_dump(exclude={"id", "tags", "media_ids"}))
    record.tags = tags_for(db, body.tags, user.id)
    record.media = owned_media(db, body.media_ids, user.id)
    db.add(record)
    db.commit()
    return serialize.journal(record)


@journal.patch("/{entry_id}")
def update_journal(entry_id: str, body: JournalPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, JournalEntry, entry_id, user.id, lock=True)
    check_version(record, body.version, serialize.journal)
    apply(record, body.model_dump(exclude_unset=True, exclude={"version", "tags", "media_ids"}))
    if body.tags is not None:
        record.tags = tags_for(db, body.tags, user.id)
    if body.media_ids is not None:
        record.media = owned_media(db, body.media_ids, user.id)
    record.version += 1
    db.commit()
    return serialize.journal(record)


@journal.delete("/{entry_id}", status_code=204)
def delete_journal(entry_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, JournalEntry, entry_id, user.id))
    db.commit()
