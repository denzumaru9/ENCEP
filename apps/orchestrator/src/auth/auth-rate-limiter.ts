import { createHash } from 'node:crypto';
import type Redis from 'ioredis';

const WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
return { count, ttl }
`;

export interface AuthRateLimit {
  consume(scope: string, clientAddress: string, limit: number, windowMs: number): Promise<boolean>;
}

/**
 * Shared, atomic Redis-backed limiter for auth HTTP endpoints.
 * The caller must use the TCP peer address, not an untrusted forwarded header.
 * Failures propagate so callers can fail closed rather than silently disable limits.
 */
export class RedisAuthRateLimit implements AuthRateLimit {
  constructor(private readonly redis: Redis) {}

  async consume(scope: string, clientAddress: string, limit: number, windowMs: number): Promise<boolean> {
    if (!scope || !clientAddress || !Number.isSafeInteger(limit) || limit < 1 ||
        !Number.isSafeInteger(windowMs) || windowMs < 1) {
      throw new Error('Invalid authentication rate-limit parameters');
    }
    const digest = createHash('sha256').update(clientAddress, 'utf8').digest('hex');
    const result = await this.redis.eval(WINDOW_SCRIPT, 1, `encep:auth-rate:${scope}:${digest}`, String(windowMs)) as [number, number];
    return Number(result[0]) <= limit;
  }
}
