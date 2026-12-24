"""Image storage behind a small interface: the database (default) or a disk volume."""

import shutil
from pathlib import Path
from typing import Protocol

from sqlalchemy.orm import Session

from .config import get_settings
from .models import ImageData


class Storage(Protocol):
    def save(self, db: Session, user_id: str, image_id: str, data: bytes) -> None: ...
    def read(self, db: Session, user_id: str, image_id: str) -> bytes | None: ...
    def delete_user(self, user_id: str) -> None: ...


class DatabaseStorage:
    """Survives redeploys on hosts with no disk, and is covered by database backups."""

    def save(self, db: Session, user_id: str, image_id: str, data: bytes) -> None:
        db.add(ImageData(image_id=image_id, data=data))

    def read(self, db: Session, user_id: str, image_id: str) -> bytes | None:
        row = db.get(ImageData, image_id)
        return row.data if row else None

    def delete_user(self, user_id: str) -> None:
        pass  # rows are removed by the cascade from users


class DiskStorage:
    def __init__(self, root: str):
        self.root = Path(root)

    def save(self, db: Session, user_id: str, image_id: str, data: bytes) -> None:
        folder = self.root / user_id
        folder.mkdir(parents=True, exist_ok=True)
        (folder / image_id).write_bytes(data)

    def read(self, db: Session, user_id: str, image_id: str) -> bytes | None:
        path = self.root / user_id / image_id
        return path.read_bytes() if path.is_file() else None

    def delete_user(self, user_id: str) -> None:
        shutil.rmtree(self.root / user_id, ignore_errors=True)


def get_storage() -> Storage:
    settings = get_settings()
    return DiskStorage(settings.upload_dir) if settings.image_storage == "disk" else DatabaseStorage()
