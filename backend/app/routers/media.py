from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import providers, serialize
from ..db import get_db
from ..models import MediaExperience, MediaItem, User
from ..ratelimit import limit
from ..schemas import MediaIn, MediaPatch, MediaType
from ..security import current_user
from .common import check_image, existing, like, owned

router = APIRouter(prefix="/media", tags=["media"])


@router.get("/search", dependencies=[Depends(limit("search", 60, 60))])
def search(type: MediaType, q: str = Query(min_length=1, max_length=200),
           user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Search the user's own library and the external source for this media type."""
    mine = db.scalars(select(MediaItem).where(
        MediaItem.user_id == user.id, MediaItem.type == type,
        MediaItem.title.ilike(like(q), escape="\\")).order_by(MediaItem.title).limit(8))
    library = [serialize.media(m) for m in mine]
    found = providers.search(type, q)
    return {"library": library, **found}


def create_media(db: Session, user_id: str, body: MediaIn) -> MediaItem:
    """Add a work to the user's library, reusing it if it is already there."""
    if found := existing(db, MediaItem, body.id, user_id):
        return found
    if body.provider and body.external_id:
        found = db.scalar(select(MediaItem).where(
            MediaItem.user_id == user_id, MediaItem.provider == body.provider,
            MediaItem.external_id == body.external_id))
        if found:
            return found
    check_image(db, body.cover_image_id, user_id)
    data = body.model_dump(exclude={"id"})
    if body.provider and body.external_id:
        extra = providers.details(body.provider, body.type, body.external_id)
        for key, value in extra.items():
            if key == "details":
                data["details"] = {**value, **data["details"]}
            elif value and not data.get(key):
                data[key] = value
    else:
        data["provider"] = data["external_id"] = None
    item = MediaItem(user_id=user_id, **data)
    if body.id:
        item.id = body.id
    db.add(item)
    db.flush()
    return item


@router.post("", status_code=201)
def add(body: MediaIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = create_media(db, user.id, body)
    db.commit()
    return serialize.media(item)


@router.get("/custom-types")
def custom_types(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return list(db.scalars(select(MediaItem.custom_type).where(
        MediaItem.user_id == user.id, MediaItem.custom_type != "").distinct()))


@router.get("/{media_id}")
def show(media_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = owned(db, MediaItem, media_id, user.id)
    experiences = db.scalars(select(MediaExperience).where(MediaExperience.media_id == item.id)
                             .order_by(MediaExperience.created_at.desc())).unique()
    return {**serialize.media(item), "experiences": [serialize.experience(e) for e in experiences]}


@router.patch("/{media_id}")
def update(media_id: str, body: MediaPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = owned(db, MediaItem, media_id, user.id)
    data = body.model_dump(exclude_unset=True)
    if any(data.get(k, "") is None for k in ("title", "creator", "genres", "details", "cover_url", "custom_type")):
        raise HTTPException(422, "Those fields cannot be empty.")
    check_image(db, data.get("cover_image_id"), user.id)
    for key, value in data.items():
        setattr(item, key, value)
    db.commit()
    return serialize.media(item)


@router.delete("/{media_id}", status_code=204)
def remove(media_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Removes the work together with every experience and reflection attached to it."""
    db.delete(owned(db, MediaItem, media_id, user.id))
    db.commit()
