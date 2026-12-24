import logging
import secrets
import smtplib
from datetime import timedelta
from email.message import EmailMessage

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import (NotificationPreference, PasswordReset, User, UserPreference, UserProfile,
                      UserSession, now)
from ..ratelimit import hit, limit
from ..schemas import Credentials, PasswordChange, Register, ResetConfirm, ResetRequest
from ..security import (COOKIE, current_session, current_user, digest, hash_password, new_token,
                        start_session, verify_password)

router = APIRouter(prefix="/auth", tags=["auth"])
log = logging.getLogger("chronicle")


def account(user: User) -> dict:
    return {"id": user.id, "email": user.email}


@router.post("/register", status_code=201, dependencies=[Depends(limit("register", 10, 3600))])
def register(body: Register, response: Response, db: Session = Depends(get_db)):
    code = get_settings().signup_code
    if code and not secrets.compare_digest(body.signup_code.encode(), code.encode()):
        raise HTTPException(403, "That invite code is not right.")
    user = User(email=body.email.lower(), password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "An account with that email already exists.") from None
    db.add_all([UserProfile(user_id=user.id, display_name=body.display_name),
                UserPreference(user_id=user.id), NotificationPreference(user_id=user.id)])
    start_session(db, response, user.id)
    return account(user)


@router.post("/login", dependencies=[Depends(limit("login", 10, 60))])
def login(body: Credentials, response: Response, db: Session = Depends(get_db)):
    # Also limited per account, so guessing from many addresses does not help.
    if get_settings().rate_limit_enabled and hit(f"login-account:{digest(body.email.lower())}", 900) > 30:
        raise HTTPException(429, "Too many attempts. Wait a few minutes and try again.")
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not verify_password(user.password_hash if user else None, body.password):
        raise HTTPException(401, "That email and password do not match.")
    db.execute(delete(UserSession).where(UserSession.expires_at < now()))
    start_session(db, response, user.id)
    return account(user)


@router.post("/logout", status_code=204)
def logout(response: Response, session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    db.delete(session)
    db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.post("/refresh")
def refresh(response: Response, session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    """Rotate the session token and extend its life."""
    user = db.get(User, session.user_id)
    db.delete(session)
    start_session(db, response, user.id)
    return account(user)


@router.get("/me")
def me(user: User = Depends(current_user)):
    return account(user)


def send_reset(email: str, link: str) -> None:
    settings = get_settings()
    subject = "Reset your Chronicle password"
    text = (f"Use this link within one hour to choose a new password:\n\n{link}\n\n"
            "If you did not ask for this, you can ignore it.")
    if not settings.email_enabled:
        if not settings.production:
            log.warning("Email is not configured. Development reset link: %s", link)
        else:
            log.error("Password reset requested but email is not configured")
        return
    try:
        if settings.resend_api_key:
            httpx.post("https://api.resend.com/emails", timeout=15,
                       headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                       json={"from": settings.smtp_from, "to": [email], "subject": subject,
                             "text": text}).raise_for_status()
            return
        message = EmailMessage()
        message["Subject"], message["From"], message["To"] = subject, settings.smtp_from, email
        message.set_content(text)
        implicit_tls = settings.smtp_port == 465
        connect = smtplib.SMTP_SSL if implicit_tls else smtplib.SMTP
        with connect(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            if not implicit_tls:
                smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(message)
    except (OSError, httpx.HTTPError):
        log.exception("Could not send a password reset email")


@router.post("/password-change", status_code=204, dependencies=[Depends(limit("change", 10, 3600))])
def change_password(body: PasswordChange, session: UserSession = Depends(current_session),
                    db: Session = Depends(get_db)):
    user = db.get(User, session.user_id)
    if not verify_password(user.password_hash, body.current_password):
        raise HTTPException(403, "Your current password is not right.")
    user.password_hash = hash_password(body.new_password)
    # Sign every other device out, and cancel any reset link still waiting.
    db.execute(delete(UserSession).where(UserSession.user_id == user.id,
                                         UserSession.token_hash != session.token_hash))
    db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    db.commit()


@router.post("/password-reset", status_code=202, dependencies=[Depends(limit("reset", 5, 3600))])
def request_reset(body: ResetRequest, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user:
        token = new_token()
        db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
        db.add(PasswordReset(token_hash=digest(token), user_id=user.id, expires_at=now() + timedelta(hours=1)))
        db.commit()
        # The token sits after "#" so it never reaches server or proxy logs.
        tasks.add_task(send_reset, user.email, f"{get_settings().app_url}/reset-password#{token}")
    return {"message": "If that account exists, a reset link is on its way."}


@router.post("/password-reset/confirm", status_code=204, dependencies=[Depends(limit("confirm", 10, 3600))])
def confirm_reset(body: ResetConfirm, db: Session = Depends(get_db)):
    reset = db.get(PasswordReset, digest(body.token))
    if reset is None or reset.expires_at < now():
        raise HTTPException(400, "That reset link has expired. Request a new one.")
    db.get(User, reset.user_id).password_hash = hash_password(body.password)
    db.execute(delete(UserSession).where(UserSession.user_id == reset.user_id))
    db.delete(reset)
    db.commit()
