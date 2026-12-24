"""Relational model.

A MediaItem is the work itself. A MediaExperience is one time a person spent with it,
so a second viewing is a second row and nothing is ever overwritten.

Every row that holds user data carries user_id and cascades from users, which makes
account deletion complete. Media items are per user: nothing one person types or
imports can show up in another person's library.
"""

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import (LargeBinary, 
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

MEDIA_TYPES = ("book", "movie", "tv", "album", "podcast", "game", "documentary", "custom")
STATUSES = ("want", "current", "completed", "paused", "abandoned")


def new_id() -> str:
    return str(uuid.uuid4())


def now() -> datetime:
    return datetime.now(timezone.utc)


def pk():
    return mapped_column(String(36), primary_key=True, default=new_id)


def user_fk(**kw):
    return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), **kw)


class Stamped:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class User(Base, Stamped):
    __tablename__ = "users"
    id: Mapped[str] = pk()
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))


class UserSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = user_fk(index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordReset(Base):
    __tablename__ = "password_resets"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = user_fk(index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class UserProfile(Base):
    __tablename__ = "user_profiles"
    user_id: Mapped[str] = user_fk(primary_key=True)
    display_name: Mapped[str] = mapped_column(String(80), default="")
    username: Mapped[str | None] = mapped_column(String(32), unique=True)
    bio: Mapped[str] = mapped_column(Text, default="")
    avatar_image_id: Mapped[str | None] = mapped_column(ForeignKey("images.id", ondelete="SET NULL"))
    favorite_categories: Mapped[list] = mapped_column(JSONB, default=list)
    favorite_genres: Mapped[list] = mapped_column(JSONB, default=list)
    is_public: Mapped[bool] = mapped_column(Boolean, default=False)
    onboarded: Mapped[bool] = mapped_column(Boolean, default=False)


class UserPreference(Base):
    __tablename__ = "user_preferences"
    user_id: Mapped[str] = user_fk(primary_key=True)
    rating_scale: Mapped[str] = mapped_column(String(4), default="5")
    status_labels: Mapped[dict] = mapped_column(JSONB, default=dict)


class NotificationPreference(Base):
    __tablename__ = "notification_preferences"
    user_id: Mapped[str] = user_fk(primary_key=True)
    reading_reminder: Mapped[bool] = mapped_column(Boolean, default=False)
    weekly_reflection: Mapped[bool] = mapped_column(Boolean, default=False)
    monthly_recap: Mapped[bool] = mapped_column(Boolean, default=False)
    want_list: Mapped[bool] = mapped_column(Boolean, default=False)
    last_sent: Mapped[dict] = mapped_column(JSONB, default=dict)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    endpoint: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = user_fk(index=True)
    keys: Mapped[dict] = mapped_column(JSONB)


class Image(Base):
    __tablename__ = "images"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk(index=True)
    content_type: Mapped[str] = mapped_column(String(40))


class ImageData(Base):
    __tablename__ = "image_data"
    image_id: Mapped[str] = mapped_column(ForeignKey("images.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)


class MediaItem(Base, Stamped):
    __tablename__ = "media_items"
    __table_args__ = (
        UniqueConstraint("user_id", "provider", "external_id", name="uq_media_source"),
        CheckConstraint(f"type IN {MEDIA_TYPES}", name="ck_media_type"),
    )
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk(index=True)
    type: Mapped[str] = mapped_column(String(16))
    custom_type: Mapped[str] = mapped_column(String(40), default="")
    title: Mapped[str] = mapped_column(String(500))
    creator: Mapped[str] = mapped_column(String(500), default="")
    year: Mapped[int | None] = mapped_column(Integer)
    genres: Mapped[list] = mapped_column(JSONB, default=list)
    cover_url: Mapped[str] = mapped_column(String(1000), default="")
    cover_image_id: Mapped[str | None] = mapped_column(ForeignKey("images.id", ondelete="SET NULL"))
    provider: Mapped[str | None] = mapped_column(String(32))
    external_id: Mapped[str | None] = mapped_column(String(200))
    # Type-specific metadata: ISBN, page count, runtime, cast, track list, platform...
    details: Mapped[dict] = mapped_column(JSONB, default=dict)


class Tag(Base):
    __tablename__ = "tags"
    __table_args__ = (UniqueConstraint("user_id", "name"),)
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk()
    name: Mapped[str] = mapped_column(String(40))


class ExperienceTag(Base):
    __tablename__ = "experience_tags"
    experience_id: Mapped[str] = mapped_column(ForeignKey("media_experiences.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[str] = mapped_column(ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True, index=True)


class JournalTag(Base):
    __tablename__ = "journal_tags"
    journal_id: Mapped[str] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[str] = mapped_column(ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True, index=True)


class JournalMedia(Base):
    __tablename__ = "journal_media"
    journal_id: Mapped[str] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), primary_key=True)
    media_id: Mapped[str] = mapped_column(ForeignKey("media_items.id", ondelete="CASCADE"), primary_key=True, index=True)


class MediaExperience(Base, Stamped):
    __tablename__ = "media_experiences"
    __table_args__ = (
        CheckConstraint(f"status IN {STATUSES}", name="ck_experience_status"),
        CheckConstraint("rating IS NULL OR rating BETWEEN 1 AND 10", name="ck_experience_rating"),
        CheckConstraint("finished_on IS NULL OR started_on IS NULL OR finished_on >= started_on", name="ck_experience_dates"),
        Index("ix_experience_user_finished", "user_id", "finished_on"),
        Index("ix_experience_user_status", "user_id", "status"),
    )
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk()
    media_id: Mapped[str] = mapped_column(ForeignKey("media_items.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="completed")
    status_note: Mapped[str] = mapped_column(String(1000), default="")
    started_on: Mapped[date | None] = mapped_column(Date)
    finished_on: Mapped[date | None] = mapped_column(Date)
    rating: Mapped[int | None] = mapped_column(Integer)  # always stored out of 10
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    is_repeat: Mapped[bool] = mapped_column(Boolean, default=False)
    review: Mapped[str] = mapped_column(Text, default="")
    review_public: Mapped[bool] = mapped_column(Boolean, default=False)
    progress: Mapped[int | None] = mapped_column(Integer)
    progress_total: Mapped[int | None] = mapped_column(Integer)
    version: Mapped[int] = mapped_column(Integer, default=1)

    media: Mapped[MediaItem] = relationship(lazy="joined")
    tags: Mapped[list[Tag]] = relationship(secondary="experience_tags", lazy="selectin")
    episodes: Mapped[list["EpisodeLog"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="(EpisodeLog.season, EpisodeLog.episode)")
    reflections: Mapped[list["Reflection"]] = relationship(
        back_populates="experience", lazy="selectin", cascade="all, delete-orphan",
        order_by="(Reflection.entry_date, Reflection.created_at)")


class EpisodeLog(Base):
    __tablename__ = "episode_logs"
    __table_args__ = (UniqueConstraint("experience_id", "season", "episode"),)
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk(index=True)
    experience_id: Mapped[str] = mapped_column(ForeignKey("media_experiences.id", ondelete="CASCADE"))
    season: Mapped[int] = mapped_column(Integer)
    episode: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(300), default="")
    watched_on: Mapped[date | None] = mapped_column(Date)


class Reflection(Base, Stamped):
    __tablename__ = "reflections"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk(index=True)
    experience_id: Mapped[str] = mapped_column(ForeignKey("media_experiences.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200), default="")
    body_html: Mapped[str] = mapped_column(Text, default="")
    body_text: Mapped[str] = mapped_column(Text, default="")
    entry_date: Mapped[date] = mapped_column(Date)
    mood: Mapped[str] = mapped_column(String(32), default="")
    prompt: Mapped[str] = mapped_column(String(300), default="")
    private_notes: Mapped[str] = mapped_column(Text, default="")
    quotes: Mapped[list] = mapped_column(JSONB, default=list)
    spoiler: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)

    experience: Mapped[MediaExperience] = relationship(back_populates="reflections")


class JournalEntry(Base, Stamped):
    __tablename__ = "journal_entries"
    __table_args__ = (Index("ix_journal_user_at", "user_id", "entry_at"),)
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk()
    title: Mapped[str] = mapped_column(String(200), default="")
    body_html: Mapped[str] = mapped_column(Text, default="")
    body_text: Mapped[str] = mapped_column(Text, default="")
    entry_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    mood: Mapped[str] = mapped_column(String(32), default="")
    version: Mapped[int] = mapped_column(Integer, default=1)

    tags: Mapped[list[Tag]] = relationship(secondary="journal_tags", lazy="selectin")
    media: Mapped[list[MediaItem]] = relationship(secondary="journal_media", lazy="selectin")


class Collection(Base, Stamped):
    __tablename__ = "collections"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = user_fk(index=True)
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    cover_image_id: Mapped[str | None] = mapped_column(ForeignKey("images.id", ondelete="SET NULL"))
    is_public: Mapped[bool] = mapped_column(Boolean, default=False)

    items: Mapped[list["CollectionItem"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="CollectionItem.position")


class CollectionItem(Base):
    __tablename__ = "collection_items"
    collection_id: Mapped[str] = mapped_column(ForeignKey("collections.id", ondelete="CASCADE"), primary_key=True)
    media_id: Mapped[str] = mapped_column(ForeignKey("media_items.id", ondelete="CASCADE"), primary_key=True, index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)

    media: Mapped[MediaItem] = relationship(lazy="joined")
