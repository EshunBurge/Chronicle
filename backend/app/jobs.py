"""Scheduled tasks. Run once an hour from cron, or keep running with --loop.

    python -m app.jobs --loop
"""

import json
import logging
import sys
import time
from datetime import date, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.exc import OperationalError, ProgrammingError

from .config import get_settings
from .db import SessionLocal
from .models import (MediaExperience, MediaItem, NotificationPreference, PasswordReset,
                     PushSubscription, Reflection, UserSession, now)

log = logging.getLogger("chronicle.jobs")


def due(db, pref: NotificationPreference, today: date) -> list[tuple[str, str]]:
    """Which reminders this person should get today. Each kind has its own minimum gap."""
    def waited(kind: str, days: int) -> bool:
        last = pref.last_sent.get(kind)
        return not last or date.fromisoformat(last) <= today - timedelta(days=days)

    def titles(status: str):
        return db.scalar(select(MediaItem.title).join(MediaExperience, MediaExperience.media_id == MediaItem.id)
                         .where(MediaExperience.user_id == pref.user_id, MediaExperience.status == status,
                                *([MediaItem.type == "book"] if status == "current" else []))
                         .order_by(MediaExperience.updated_at.desc()).limit(1))

    out = []
    if pref.reading_reminder and waited("reading_reminder", 3) and (title := titles("current")):
        out.append(("reading_reminder", f"{title} is waiting for you."))
    if pref.weekly_reflection and waited("weekly_reflection", 7):
        recent = db.scalar(select(func.count()).where(Reflection.user_id == pref.user_id,
                                                      Reflection.entry_date > today - timedelta(days=7)))
        if not recent:
            out.append(("weekly_reflection", "Is there something from this week you want to remember?"))
    if pref.monthly_recap and today.day == 1 and waited("monthly_recap", 27):
        out.append(("monthly_recap", "Your month in media is ready to look through."))
    if pref.want_list and waited("want_list", 30) and (title := titles("want")):
        out.append(("want_list", f"You wanted to get to {title}."))
    return out


def run() -> int:
    settings = get_settings()
    sent = 0
    with SessionLocal() as db:
        db.execute(delete(UserSession).where(UserSession.expires_at < now()))
        db.execute(delete(PasswordReset).where(PasswordReset.expires_at < now()))
        db.commit()
        if not settings.vapid_private_key:
            log.info("Reminders are off: set VAPID_PRIVATE_KEY and VAPID_PUBLIC_KEY to send them.")
            return 0
        from pywebpush import WebPushException, webpush

        today = date.today()
        for pref in db.scalars(select(NotificationPreference)).all():
            subscriptions = db.scalars(select(PushSubscription).where(PushSubscription.user_id == pref.user_id)).all()
            messages = due(db, pref, today) if subscriptions else []
            for kind, body in messages[:1]:  # never more than one notification per run
                for sub in subscriptions:
                    try:
                        webpush({"endpoint": sub.endpoint, "keys": sub.keys},
                                json.dumps({"title": "Chronicle", "body": body}),
                                vapid_private_key=settings.vapid_private_key,
                                vapid_claims={"sub": f"mailto:{settings.contact_email or settings.smtp_from}"},
                                timeout=10)
                        sent += 1
                    except WebPushException as error:
                        if error.response is not None and error.response.status_code in (404, 410):
                            db.delete(sub)
                        else:
                            log.warning("A push notification failed")
                pref.last_sent = {**pref.last_sent, kind: today.isoformat()}
                db.commit()
    return sent


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            log.info("Sent %s notifications", run())
        except OperationalError:
            log.warning("Database not reachable; will try again")
        except ProgrammingError:
            log.warning("Database is not migrated yet; will try again")
        if "--loop" not in sys.argv:
            break
        time.sleep(3600)
