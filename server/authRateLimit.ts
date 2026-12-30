/**
 * In-memory consecutive failed attempt limiter for password authentication.
 * Uses injected clock (no background timers) and bounded map size to resist memory DoS.
 */

export interface AuthRateLimitOptions {
  maxConsecutiveFailures: number;
  lockDurationMs: number;
  maxEntries?: number;
}

interface FailureBucket {
  consecutiveFailures: number;
  lockedUntilMs: number;
  lastAttemptMs: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  reason?: string;
}

export interface AuthRateLimiter {
  check(keys: string[], nowMs: number): RateLimitCheckResult;
  recordFailure(keys: string[], nowMs: number): RateLimitCheckResult;
  reset(keys: string[]): void;
}

const DEFAULT_MAX_ENTRIES = 10_000;

export function createAuthRateLimiter(options: AuthRateLimitOptions): AuthRateLimiter {
  const maxFailures = Math.max(1, options.maxConsecutiveFailures);
  const lockDurationMs = Math.max(1_000, options.lockDurationMs);
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const buckets = new Map<string, FailureBucket>();

  function pruneIfNeeded(nowMs: number) {
    if (buckets.size < maxEntries) {
      return;
    }
    const staleThreshold = nowMs - lockDurationMs * 2;
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.lockedUntilMs <= nowMs && bucket.lastAttemptMs < staleThreshold) {
        buckets.delete(key);
      }
    }
    if (buckets.size >= maxEntries) {
      // Evict oldest insertion-order keys if still full
      const toRemove = Math.ceil(maxEntries * 0.25);
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= toRemove) break;
      }
    }
  }

  function formatLockReason(retryAfterSeconds: number): string {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return `Bạn đã thử sai quá nhiều lần liên tiếp. Vui lòng thử lại sau ${minutes} phút.`;
  }

  function check(keys: string[], nowMs: number): RateLimitCheckResult {
    let maxRemainingMs = 0;

    for (const rawKey of keys) {
      const key = rawKey.trim();
      if (!key) continue;
      const bucket = buckets.get(key);
      if (!bucket) continue;

      if (bucket.lockedUntilMs > nowMs) {
        maxRemainingMs = Math.max(maxRemainingMs, bucket.lockedUntilMs - nowMs);
      } else if (bucket.lockedUntilMs > 0 && bucket.lockedUntilMs <= nowMs) {
        // Lock window expired -> reset consecutive failures cleanly
        buckets.delete(key);
      }
    }

    if (maxRemainingMs > 0) {
      const retryAfterSeconds = Math.ceil(maxRemainingMs / 1000);
      return {
        allowed: false,
        retryAfterSeconds,
        reason: formatLockReason(retryAfterSeconds),
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  function recordFailure(keys: string[], nowMs: number): RateLimitCheckResult {
    pruneIfNeeded(nowMs);
    let maxRemainingMs = 0;

    for (const rawKey of keys) {
      const key = rawKey.trim();
      if (!key) continue;
      const existing = buckets.get(key);
      const expiredLock = existing && existing.lockedUntilMs > 0 && existing.lockedUntilMs <= nowMs;
      const staleWindow = existing && nowMs - existing.lastAttemptMs > lockDurationMs;

      const nextCount =
        !existing || expiredLock || staleWindow ? 1 : existing.consecutiveFailures + 1;
      const lockedUntilMs =
        nextCount >= maxFailures ? nowMs + lockDurationMs : 0;

      buckets.set(key, {
        consecutiveFailures: nextCount,
        lockedUntilMs,
        lastAttemptMs: nowMs,
      });

      if (lockedUntilMs > nowMs) {
        maxRemainingMs = Math.max(maxRemainingMs, lockedUntilMs - nowMs);
      }
    }

    if (maxRemainingMs > 0) {
      const retryAfterSeconds = Math.ceil(maxRemainingMs / 1000);
      return {
        allowed: false,
        retryAfterSeconds,
        reason: formatLockReason(retryAfterSeconds),
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  function reset(keys: string[]): void {
    for (const rawKey of keys) {
      const key = rawKey.trim();
      if (!key) continue;
      buckets.delete(key);
    }
  }

  return { check, recordFailure, reset };
}
