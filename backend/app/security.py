import hashlib
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error, InvalidHashError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import User, UserSession, now

COOKIE = "chronicle_session"
_hasher = PasswordHasher()
_DUMMY = _hasher.hash("timing-equaliser")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    # Verify against a dummy hash for unknown emails so response time reveals nothing.
    try:
        _hasher.verify(password_hash or _DUMMY, password)
    except (Argon2Error, InvalidHashError):
        return False
    return password_hash is not None


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_token() -> str:
    return secrets.token_urlsafe(32)


def start_session(db: Session, response: Response, user_id: str) -> None:
    settings = get_settings()
    token = new_token()
    lifetime = timedelta(days=settings.session_days)
    db.add(UserSession(token_hash=digest(token), user_id=user_id, expires_at=now() + lifetime))
    db.commit()
    response.set_cookie(COOKIE, token, max_age=int(lifetime.total_seconds()), httponly=True,
                        secure=settings.production, samesite="lax", path="/")


def current_session(request: Request, db: Session = Depends(get_db)) -> UserSession:
    token = request.cookies.get(COOKIE)
    session = db.get(UserSession, digest(token)) if token else None
    if session is None or session.expires_at < now():
        raise HTTPException(401, "Sign in to continue.")
    return session


def current_user(session: UserSession = Depends(current_session), db: Session = Depends(get_db)) -> User:
    user = db.get(User, session.user_id)
    if user is None:
        raise HTTPException(401, "Sign in to continue.")
    return user
