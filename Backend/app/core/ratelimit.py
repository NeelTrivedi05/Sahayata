"""Small in-memory sliding-window limiter. Correct for a single server process."""

import time
from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, limit: int, window_s: float) -> None:
        self.limit = limit
        self.window_s = window_s
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def hit(self, key: str) -> bool:
        """Record an attempt. Returns False when the key is over its limit."""
        t = time.monotonic()
        q = self._hits[key]
        while q and q[0] <= t - self.window_s:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(t)
        return True

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)


login_limiter = RateLimiter(limit=8, window_s=15 * 60)
signup_limiter = RateLimiter(limit=5, window_s=60 * 60)
