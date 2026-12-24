from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, model_validator

MediaType = Literal["book", "movie", "tv", "album", "podcast", "game", "documentary", "custom"]
Status = Literal["want", "current", "completed", "paused", "abandoned"]
ClientId = Annotated[UUID, AfterValidator(str)]  # clients create ids so offline retries are safe


def _clean_tags(tags: list[str]) -> list[str]:
    return list(dict.fromkeys(t.strip().lower()[:40] for t in tags if t.strip()))[:30]


def _https(url: str) -> str:
    if url and not url.startswith("https://"):
        raise ValueError("Cover links must start with https://")
    return url


Tags = Annotated[list[str], AfterValidator(_clean_tags)]
Url = Annotated[str, Field(max_length=1000), AfterValidator(_https)]
Password = Annotated[str, Field(min_length=10, max_length=200)]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Credentials(In):
    email: EmailStr
    password: str = Field(max_length=200)


class Register(In):
    email: EmailStr
    password: Password
    display_name: str = Field(default="", max_length=80)
    signup_code: str = Field(default="", max_length=100)


class PasswordChange(In):
    current_password: str = Field(max_length=200)
    new_password: Password


class ResetRequest(In):
    email: EmailStr


class ResetConfirm(In):
    token: str = Field(max_length=200)
    password: Password


class MediaIn(In):
    id: ClientId | None = None
    type: MediaType
    custom_type: str = Field(default="", max_length=40)
    title: str = Field(min_length=1, max_length=500)
    creator: str = Field(default="", max_length=500)
    year: int | None = Field(default=None, ge=0, le=3000)
    genres: Tags = []
    cover_url: Url = ""
    cover_image_id: str | None = None
    provider: str | None = Field(default=None, max_length=32)
    external_id: str | None = Field(default=None, max_length=200)
    details: dict = {}

    @model_validator(mode="after")
    def bounded(self):
        if len(str(self.details)) > 40_000:
            raise ValueError("Metadata is too large")
        return self


class MediaPatch(In):
    custom_type: str | None = Field(default=None, max_length=40)
    title: str | None = Field(default=None, min_length=1, max_length=500)
    creator: str | None = Field(default=None, max_length=500)
    year: int | None = Field(default=None, ge=0, le=3000)
    genres: Tags | None = None
    cover_url: Url | None = None
    cover_image_id: str | None = None
    details: dict | None = None


class ExperienceFields(In):
    status: Status = "completed"
    status_note: str = Field(default="", max_length=1000)
    started_on: date | None = None
    finished_on: date | None = None
    rating: int | None = Field(default=None, ge=1, le=10)
    favorite: bool = False
    is_repeat: bool | None = None
    review: str = Field(default="", max_length=20_000)
    review_public: bool = False
    progress: int | None = Field(default=None, ge=0, le=1_000_000)
    progress_total: int | None = Field(default=None, ge=0, le=1_000_000)
    tags: Tags = []

    @model_validator(mode="after")
    def dates_in_order(self):
        if self.started_on and self.finished_on and self.finished_on < self.started_on:
            raise ValueError("The finish date is before the start date")
        return self


class ExperienceIn(ExperienceFields):
    id: ClientId | None = None
    media_id: str | None = None
    media: MediaIn | None = None

    @model_validator(mode="after")
    def one_media(self):
        if bool(self.media_id) == bool(self.media):
            raise ValueError("Send either media_id or media")
        return self


class ExperiencePatch(In):
    version: int
    status: Status | None = None
    status_note: str | None = Field(default=None, max_length=1000)
    started_on: date | None = None
    finished_on: date | None = None
    rating: int | None = Field(default=None, ge=1, le=10)
    favorite: bool | None = None
    is_repeat: bool | None = None
    review: str | None = Field(default=None, max_length=20_000)
    review_public: bool | None = None
    progress: int | None = Field(default=None, ge=0, le=1_000_000)
    progress_total: int | None = Field(default=None, ge=0, le=1_000_000)
    tags: Tags | None = None


class EpisodeIn(In):
    season: int = Field(ge=0, le=200)
    episode: int = Field(ge=0, le=10_000)
    title: str = Field(default="", max_length=300)
    watched_on: date | None = None


Quotes = Annotated[list[Annotated[str, Field(max_length=2000)]], Field(max_length=50)]


class ReflectionIn(In):
    id: ClientId | None = None
    experience_id: str
    title: str = Field(default="", max_length=200)
    body_html: str = Field(default="", max_length=200_000)
    entry_date: date
    mood: str = Field(default="", max_length=32)
    prompt: str = Field(default="", max_length=300)
    private_notes: str = Field(default="", max_length=20_000)
    quotes: Quotes = []
    spoiler: bool = False


class ReflectionPatch(In):
    version: int
    title: str | None = Field(default=None, max_length=200)
    body_html: str | None = Field(default=None, max_length=200_000)
    entry_date: date | None = None
    mood: str | None = Field(default=None, max_length=32)
    prompt: str | None = Field(default=None, max_length=300)
    private_notes: str | None = Field(default=None, max_length=20_000)
    quotes: Quotes | None = None
    spoiler: bool | None = None


class JournalIn(In):
    id: ClientId | None = None
    title: str = Field(default="", max_length=200)
    body_html: str = Field(default="", max_length=200_000)
    entry_at: datetime
    mood: str = Field(default="", max_length=32)
    tags: Tags = []
    media_ids: list[str] = Field(default=[], max_length=50)


class JournalPatch(In):
    version: int
    title: str | None = Field(default=None, max_length=200)
    body_html: str | None = Field(default=None, max_length=200_000)
    entry_at: datetime | None = None
    mood: str | None = Field(default=None, max_length=32)
    tags: Tags | None = None
    media_ids: list[str] | None = Field(default=None, max_length=50)


class CollectionIn(In):
    id: ClientId | None = None
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=5000)
    cover_image_id: str | None = None
    is_public: bool = False


class CollectionPatch(In):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    cover_image_id: str | None = None
    is_public: bool | None = None
    media_ids: list[str] | None = Field(default=None, max_length=2000)  # full ordered list


class ProfilePatch(In):
    display_name: str | None = Field(default=None, max_length=80)
    username: str | None = Field(default=None, pattern=r"^([a-z0-9_]{3,32})?$")
    bio: str | None = Field(default=None, max_length=2000)
    avatar_image_id: str | None = None
    favorite_categories: list[MediaType] | None = None
    favorite_genres: Tags | None = None
    is_public: bool | None = None
    onboarded: bool | None = None
    rating_scale: Literal["5", "10", "none"] | None = None
    status_labels: dict[Status, Annotated[str, Field(max_length=40)]] | None = None
    notifications: dict[Literal["reading_reminder", "weekly_reflection", "monthly_recap", "want_list"], bool] | None = None


class DeleteAccount(In):
    password: str = Field(max_length=200)


class PushIn(In):
    endpoint: Url
    keys: dict[str, str]
