import { describe, expect, it, vi } from 'vitest';
import type Redis from 'ioredis';
import { checkAuthRateLimit, RedisAuthRateLimit } from './auth-rate-limiter.js';

describe('RedisAuthRateLimit', () => {
  it('allows requests within the window and rejects requests over the limit', async () => {
    const evalScript = vi.fn()
      .mockResolvedValueOnce([1, 60_000])
      .mockResolvedValueOnce([2, 59_000])
      .mockResolvedValueOnce([3, 58_000]);
    const limiter = new RedisAuthRateLimit({ eval: evalScript } as unknown as Redis);

    await expect(limiter.consume('oauth-start', '127.0.0.1', 2, 60_000)).resolves.toBe(true);
    await expect(limiter.consume('oauth-start', '127.0.0.1', 2, 60_000)).resolves.toBe(true);
    await expect(limiter.consume('oauth-start', '127.0.0.1', 2, 60_000)).resolves.toBe(false);
    expect(evalScript).toHaveBeenCalledTimes(3);
    expect(evalScript.mock.calls[0][1]).toBe(1);
    expect(evalScript.mock.calls[0][3]).toBe('60000');
  });

  it('hashes client addresses and keeps endpoint scopes isolated', async () => {
    const evalScript = vi.fn().mockResolvedValue([1, 30_000]);
    const limiter = new RedisAuthRateLimit({ eval: evalScript } as unknown as Redis);

    await limiter.consume('passkey', '192.0.2.1', 10, 30_000);
    await limiter.consume('oauth', '192.0.2.1', 10, 30_000);

    const firstKey = evalScript.mock.calls[0][2] as string;
    const secondKey = evalScript.mock.calls[1][2] as string;
    expect(firstKey).not.toContain('192.0.2.1');
    expect(secondKey).not.toContain('192.0.2.1');
    expect(firstKey).not.toBe(secondKey);
  });

  it('fails closed when Redis is unavailable and rejects invalid limits', async () => {
    const limiter = new RedisAuthRateLimit({
      eval: vi.fn().mockRejectedValue(new Error('redis unavailable')),
    } as unknown as Redis);
    await expect(limiter.consume('oauth', '127.0.0.1', 5, 60_000)).rejects.toThrow('redis unavailable');
    await expect(limiter.consume('oauth', '127.0.0.1', 0, 60_000)).rejects.toThrow('Invalid');
  });

  it('uses the TCP peer address and does not trust forwarded client headers', async () => {
    const consume = vi.fn().mockResolvedValue(true);
    const limiter = { consume };
    await checkAuthRateLimit(limiter, {
      socket: { remoteAddress: '203.0.113.9' },
      headers: { 'x-forwarded-for': '198.51.100.7' },
    }, 'oauth', 5, 60_000);
    expect(consume).toHaveBeenCalledWith('oauth', '203.0.113.9', 5, 60_000);
  });

  it('allows isolated controller tests to omit a limiter without changing their behavior', async () => {
    await expect(checkAuthRateLimit(undefined, {}, 'oauth', 5, 60_000)).resolves.toBe(true);
  });
});
