const requestWindows = new Map<string, number[]>();

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 90;

/**
 * Lightweight per-admin sliding window rate limiter protecting Firebase Spark quotas.
 */
export function checkVisitApiRateLimit(actorEmail: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const key = (actorEmail || 'anonymous').toLowerCase();
  const now = Date.now();
  const cutoff = now - WINDOW_MS;

  const recent = (requestWindows.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    requestWindows.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(now);
  requestWindows.set(key, recent);
  return { allowed: true };
}

