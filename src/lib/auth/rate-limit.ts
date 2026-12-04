interface AttemptRecord {
  failures: number;
  lockedUntil: number;
  lastAttempt: number;
}

const ENTRY_TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 1000;
const attempts = new Map<string, AttemptRecord>();

function pruneStaleAttempts(now: number): void {
  for (const [key, rec] of attempts.entries()) {
    if (rec.lockedUntil <= now && now - rec.lastAttempt > ENTRY_TTL_MS) {
      attempts.delete(key);
    }
  }
  if (attempts.size >= MAX_ENTRIES) {
    const excess = attempts.size - MAX_ENTRIES + 1;
    let removed = 0;
    for (const key of attempts.keys()) {
      attempts.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec) return { allowed: true, retryAfterSec: 0 };
  if (rec.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000) };
  }
  if (now - rec.lastAttempt > ENTRY_TTL_MS) {
    attempts.delete(ip);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  pruneStaleAttempts(now);
  const rec = attempts.get(ip) ?? { failures: 0, lockedUntil: 0, lastAttempt: now };
  rec.failures += 1;
  rec.lastAttempt = now;
  if (rec.failures >= 5) {
    const backoffMs = Math.min(15 * 60 * 1000, 15_000 * 2 ** (rec.failures - 5));
    rec.lockedUntil = now + backoffMs;
  }
  attempts.set(ip, rec);
}

export function clearAttempts(ip: string): void {
  attempts.delete(ip);
}
