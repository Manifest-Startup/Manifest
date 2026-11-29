"""Rate-limit counters shared by every worker.

With ``REDIS_URL`` set (and Redis reachable) each bucket is a fixed-window
counter in Redis: one atomic INCR + EXPIRE per hit, no database round trips.
Without Redis, or when a Redis call fails, the counter lives in Postgres
(``rate_limit_events``, a sliding window), exactly as before Redis existed.
Either way limits hold across workers and instances.
"""

import hashlib
import time
from datetime import datetime, timedelta, timezone

from app.db.database import get_db_connection
from app.services.shared.cache import cache_incr
from app.utils.logger import logger


def _hash_bucket(bucket_key: str) -> str:
    return hashlib.sha256(bucket_key.encode("utf-8")).hexdigest()


def _allow_in_redis(bucket_hash: str, *, limit: int, window_seconds: int) -> bool | None:
    """Count this hit in the current fixed window; None when Redis is not in use."""
    window = max(1, int(window_seconds))
    slot = int(time.time() // window)
    count = cache_incr(f"ratelimit:{bucket_hash}:{slot}", window)
    if count is None:
        return None
    return count <= limit


class RateLimitService:
    def allow(self, bucket_key: str, *, limit: int, window_seconds: int) -> bool:
        if limit <= 0:
            return False
        bucket_hash = _hash_bucket(bucket_key)
        shared = _allow_in_redis(bucket_hash, limit=limit, window_seconds=window_seconds)
        if shared is not None:
            return shared
        now = datetime.now(timezone.utc)
        window_start = now - timedelta(seconds=window_seconds)
        expires_at = now + timedelta(seconds=window_seconds)
        try:
            with get_db_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM rate_limit_events WHERE expires_at < NOW()")
                    cur.execute(
                        """
                        SELECT COUNT(*) AS hit_count
                        FROM rate_limit_events
                        WHERE bucket_hash = %s AND created_at >= %s
                        """,
                        (bucket_hash, window_start),
                    )
                    row = cur.fetchone() or {}
                    hit_count = int(row.get("hit_count") or 0)
                    if hit_count >= limit:
                        conn.commit()
                        return False
                    cur.execute(
                        """
                        INSERT INTO rate_limit_events (bucket_hash, bucket_key_hint, created_at, expires_at)
                        VALUES (%s, %s, NOW(), %s)
                        """,
                        (bucket_hash, bucket_key[:120], expires_at),
                    )
                conn.commit()
            return True
        except Exception as exc:
            logger.warning("[rate_limit] Falling back to allow for %s: %s", bucket_key, exc)
            return True


rate_limit_service = RateLimitService()
