"""Fixed-window rate limiting. Uses Redis when configured, otherwise process memory."""

import logging
import threading
import time

from fastapi import HTTPException, Request

from .config import get_settings

log = logging.getLogger("chronicle")
_memory: dict[str, int] = {}
_lock = threading.Lock()
_redis = None


def redis_client():
    global _redis
    url = get_settings().redis_url
    if url and _redis is None:
        import redis

        _redis = redis.Redis.from_url(url, socket_timeout=1, decode_responses=True)
    return _redis


def hit(key: str, seconds: int) -> int:
    bucket = f"rl:{key}:{int(time.time() // seconds)}"
    client = redis_client()
    if client is not None:
        try:
            count = client.incr(bucket)
            client.expire(bucket, seconds)
            return count
        except Exception:
            log.warning("Redis unavailable; rate limiting in memory")
    with _lock:
        if len(_memory) > 10_000:
            _memory.clear()
        _memory[bucket] = _memory.get(bucket, 0) + 1
        return _memory[bucket]


def client_ip(request: Request) -> str:
    header = get_settings().client_ip_header
    if header and (value := request.headers.get(header)):
        return value.strip()
    return request.client.host if request.client else "unknown"


def limit(name: str, times: int, seconds: int):
    def dependency(request: Request) -> None:
        if not get_settings().rate_limit_enabled:
            return
        if hit(f"{name}:{client_ip(request)}", seconds) > times:
            raise HTTPException(429, "Too many attempts. Wait a minute and try again.")

    return dependency
