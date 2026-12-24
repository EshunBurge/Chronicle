from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import serialize
from ..db import get_db
from ..models import Collection, CollectionItem, User, now
from ..schemas import CollectionIn, CollectionPatch
from ..security import current_user
from .common import check_image, existing, owned, owned_media

router = APIRouter(prefix="/collections", tags=["collections"])


@router.get("")
def index(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Collection).where(Collection.user_id == user.id).order_by(Collection.title)).unique()
    return [serialize.collection(c) for c in rows]


@router.post("", status_code=201)
def create(body: CollectionIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if found := existing(db, Collection, body.id, user.id):
        return serialize.collection(found)
    check_image(db, body.cover_image_id, user.id)
    record = Collection(user_id=user.id, **body.model_dump(exclude={"id"}))
    if body.id:
        record.id = body.id
    db.add(record)
    db.commit()
    db.refresh(record)
    return serialize.collection(record)


@router.get("/{collection_id}")
def show(collection_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return serialize.collection(owned(db, Collection, collection_id, user.id))


@router.patch("/{collection_id}")
def update(collection_id: str, body: CollectionPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, Collection, collection_id, user.id, lock=True)
    data = body.model_dump(exclude_unset=True, exclude={"media_ids"})
    check_image(db, data.get("cover_image_id"), user.id)
    for key, value in data.items():
        if value is not None or key == "cover_image_id":
            setattr(record, key, value)
    if body.media_ids is not None:
        set_items(db, record, [m.id for m in owned_media(db, body.media_ids, user.id)])
    record.updated_at = now()
    db.commit()
    db.refresh(record)
    return serialize.collection(record)


def set_items(db: Session, record: Collection, media_ids: list[str]) -> None:
    keep = {i.media_id: i for i in record.items}
    record.items = [keep.get(mid) or CollectionItem(collection_id=record.id, media_id=mid) for mid in media_ids]
    for position, item in enumerate(record.items):
        item.position = position


# Single-item changes are safer than replacing the list when devices are out of date.
@router.put("/{collection_id}/items/{media_id}")
def add_item(collection_id: str, media_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, Collection, collection_id, user.id, lock=True)
    owned_media(db, [media_id], user.id)
    ids = [i.media_id for i in record.items]
    if media_id not in ids:
        set_items(db, record, [*ids, media_id])
        db.commit()
        db.refresh(record)
    return serialize.collection(record)


@router.delete("/{collection_id}/items/{media_id}")
def remove_item(collection_id: str, media_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    record = owned(db, Collection, collection_id, user.id, lock=True)
    set_items(db, record, [i.media_id for i in record.items if i.media_id != media_id])
    db.commit()
    db.refresh(record)
    return serialize.collection(record)


@router.delete("/{collection_id}", status_code=204)
def remove(collection_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, Collection, collection_id, user.id))
    db.commit()
