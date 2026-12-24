import csv
import io
import json
import zipfile
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile
from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import serialize
from ..config import get_settings
from ..db import get_db
from ..models import (Collection, Image, JournalEntry, MediaExperience, MediaItem,
                      NotificationPreference, PushSubscription, User, UserPreference, UserProfile)
from ..ratelimit import limit
from ..schemas import DeleteAccount, ProfilePatch, PushIn
from ..security import COOKIE, current_user, verify_password
from ..storage import get_storage

router = APIRouter(tags=["profile"])
NOTIFY = ("reading_reminder", "weekly_reflection", "monthly_recap", "want_list")
PREFS = ("rating_scale", "status_labels")


def view(db: Session, user: User) -> dict:
    p, prefs = db.get(UserProfile, user.id), db.get(UserPreference, user.id)
    notify = db.get(NotificationPreference, user.id)
    favorites = db.scalars(select(MediaExperience).where(
        MediaExperience.user_id == user.id, MediaExperience.favorite)).unique()
    shelves: dict[str, dict] = {}
    for e in favorites:
        shelves.setdefault(e.media.type, {})[e.media_id] = serialize.media(e.media)
    return {
        "email": user.email, "display_name": p.display_name, "username": p.username or "", "bio": p.bio,
        "avatar": serialize.image_url(p.avatar_image_id), "favorite_categories": p.favorite_categories,
        "favorite_genres": p.favorite_genres, "is_public": p.is_public, "onboarded": p.onboarded,
        "rating_scale": prefs.rating_scale, "status_labels": prefs.status_labels,
        "notifications": {k: getattr(notify, k) for k in NOTIFY},
        "push_public_key": get_settings().vapid_public_key,
        "joined": user.created_at.date(),
        "total_experiences": db.scalar(select(func.count()).where(
            MediaExperience.user_id == user.id, MediaExperience.status != "want")),
        "favorites": {k: list(v.values())[:12] for k, v in shelves.items()},
    }


@router.get("/profile")
def show(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return view(db, user)


@router.patch("/profile")
def update(body: ProfilePatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = body.model_dump(exclude_unset=True)
    profile, prefs = db.get(UserProfile, user.id), db.get(UserPreference, user.id)
    for key, value in data.pop("notifications", {}).items():
        setattr(db.get(NotificationPreference, user.id), key, value)
    if data.get("avatar_image_id"):
        image = db.get(Image, data["avatar_image_id"])
        if image is None or image.user_id != user.id:
            raise HTTPException(404, "Image not found.")
    for key, value in data.items():
        if key == "username":
            value = value or None
        elif value is None and key != "avatar_image_id":
            continue
        setattr(prefs if key in PREFS else profile, key, value)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "That username is taken.") from None
    return view(db, user)


@router.get("/public/{username}")
def public_profile(username: str, db: Session = Depends(get_db)):
    """Shows only what the owner switched on. Reflections and journal are never public."""
    p = db.scalar(select(UserProfile).where(UserProfile.username == username, UserProfile.is_public))
    if p is None:
        raise HTTPException(404, "There is no public profile here.")
    groups = db.scalars(select(Collection).where(Collection.user_id == p.user_id, Collection.is_public)).unique()
    reviews = db.scalars(select(MediaExperience).where(
        MediaExperience.user_id == p.user_id, MediaExperience.review_public, MediaExperience.review != "")
        .order_by(MediaExperience.created_at.desc())).unique()

    def work(m: MediaItem) -> dict:  # uploaded images stay private
        return {"id": m.id, "type": m.type, "custom_type": m.custom_type, "title": m.title,
                "creator": m.creator, "year": m.year, "cover": m.cover_url}

    return {
        "display_name": p.display_name, "username": p.username, "bio": p.bio,
        "collections": [{"id": c.id, "title": c.title, "description": c.description,
                         "items": [work(i.media) for i in c.items]} for c in groups],
        "reviews": [{"media": work(e.media), "review": e.review, "rating": e.rating} for e in reviews],
    }


@router.post("/images", status_code=201, dependencies=[Depends(limit("images", 60, 3600))])
def upload(file: UploadFile, user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = file.file.read(3 * 1024 * 1024 + 1)
    if len(data) > 3 * 1024 * 1024:
        raise HTTPException(413, "Choose an image under 3 MB.")
    if data[:3] == b"\xff\xd8\xff":
        kind = "image/jpeg"
    elif data[:8] == b"\x89PNG\r\n\x1a\n":
        kind = "image/png"
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        kind = "image/webp"
    else:
        raise HTTPException(415, "Use a JPEG, PNG or WebP image.")
    used = db.scalar(select(func.count()).select_from(Image).where(Image.user_id == user.id))
    if used >= get_settings().max_images_per_user:
        raise HTTPException(409, "You have reached the limit for uploaded images.")
    image = Image(user_id=user.id, content_type=kind)
    db.add(image)
    db.flush()
    get_storage().save(db, user.id, image.id, data)
    db.commit()
    return {"id": image.id, "url": serialize.image_url(image.id)}


@router.get("/images/{image_id}")
def read_image(image_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    image = db.get(Image, image_id)
    data = get_storage().read(db, user.id, image_id) if image and image.user_id == user.id else None
    if data is None:
        raise HTTPException(404, "Not found.")
    return Response(data, media_type=image.content_type, headers={"Cache-Control": "private, max-age=86400"})


@router.post("/push/subscribe", status_code=204)
def subscribe(body: PushIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # Only real push services, so the server cannot be pointed at internal addresses.
    host = body.endpoint.split("/")[2]
    allowed = ("googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com")
    if not any(host == d or host.endswith("." + d) for d in allowed):
        raise HTTPException(422, "That push service is not supported.")
    db.merge(PushSubscription(endpoint=body.endpoint, user_id=user.id, keys=body.keys))
    db.commit()


def safe_cell(value):
    """Stop spreadsheet programs from running exported text as a formula."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def export_data(db: Session, user: User) -> dict:
    def rows(model):
        return db.scalars(select(model).where(model.user_id == user.id)).unique()

    profile = view(db, user)
    profile.pop("favorites"), profile.pop("push_public_key")
    return jsonable_encoder({
        "app": "chronicle", "version": 1, "exported": date.today(), "profile": profile,
        "media": [serialize.media(m) for m in rows(MediaItem)],
        "experiences": [serialize.experience(e) for e in rows(MediaExperience)],
        "journal": [serialize.journal(j) for j in rows(JournalEntry)],
        "collections": [serialize.collection(c) for c in rows(Collection)],
    })


@router.get("/export", dependencies=[Depends(limit("export", 20, 3600))])
def export(format: str = "json", user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = export_data(db, user)
    stamp = date.today().isoformat()
    if format == "json":
        return Response(json.dumps(data, indent=2), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="chronicle-{stamp}.json"'})
    if format != "csv":
        raise HTTPException(422, "Choose json or csv.")
    tables = {
        "experiences": [{"title": e["media"]["title"], "type": e["media"]["type"], "creator": e["media"]["creator"],
                         **{k: e[k] for k in ("status", "started_on", "finished_on", "rating", "favorite",
                                              "is_repeat", "review", "status_note")},
                         "tags": "; ".join(e["tags"])} for e in data["experiences"]],
        "reflections": [{"title": e["media"]["title"], **{k: r[k] for k in (
            "entry_date", "mood", "prompt", "body_text", "private_notes")}, "quotes": " | ".join(r["quotes"])}
            for e in data["experiences"] for r in e["reflections"]],
        "journal": [{k: j[k] for k in ("entry_at", "title", "mood", "body_text")} for j in data["journal"]],
        "collections": [{"collection": c["title"], "position": n + 1, "title": m["title"]}
                        for c in data["collections"] for n, m in enumerate(c["items"])],
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, records in tables.items():
            out = io.StringIO()
            if records:
                writer = csv.DictWriter(out, fieldnames=list(records[0]))
                writer.writeheader()
                writer.writerows({k: safe_cell(v) for k, v in row.items()} for row in records)
            archive.writestr(f"{name}.csv", out.getvalue())
    return Response(buffer.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="chronicle-{stamp}-csv.zip"'})


@router.post("/account/delete", status_code=204, dependencies=[Depends(limit("delete", 5, 3600))])
def delete_account(body: DeleteAccount, response: Response, user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    if not verify_password(user.password_hash, body.password):
        raise HTTPException(403, "That password is not right.")
    user_id = user.id
    db.delete(user)  # every table cascades from users
    db.commit()
    get_storage().delete_user(user_id)
    response.delete_cookie(COOKIE, path="/")
