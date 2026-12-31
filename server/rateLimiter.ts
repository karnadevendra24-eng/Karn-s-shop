interface BucketEntry {
  timestamps: number[];
}

export class RateLimiter {
  private buckets = new Map<string, BucketEntry>();

  check(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const entry = this.buckets.get(key) || { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs);

    if (entry.timestamps.length >= maxRequests) {
      const oldest = entry.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      this.buckets.set(key, entry);
      return { allowed: false, retryAfterSec };
    }

    entry.timestamps.push(now);
    this.buckets.set(key, entry);

    if (this.buckets.size > 5000) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.timestamps.length === 0 || now - v.timestamps[v.timestamps.length - 1] > windowMs) {
          this.buckets.delete(k);
        }
      }
    }

    return { allowed: true, retryAfterSec: 0 };
  }
}

export const rateLimiter = new RateLimiter();
