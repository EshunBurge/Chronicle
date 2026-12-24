"""Operator commands. Usage: python -m app.admin reset-link someone@example.com"""

import sys
from datetime import timedelta

from sqlalchemy import delete, select

from .config import get_settings
from .db import SessionLocal
from .models import PasswordReset, User, now
from .security import digest, new_token


def reset_link(email: str) -> str | None:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email.lower()))
        if user is None:
            return None
        token = new_token()
        db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
        db.add(PasswordReset(token_hash=digest(token), user_id=user.id, expires_at=now() + timedelta(hours=1)))
        db.commit()
        return f"{get_settings().app_url}/reset-password#{token}"


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "reset-link":
        sys.exit(__doc__)
    sys.exit(None if print(reset_link(sys.argv[2]) or "No account has that email.") else 0)
