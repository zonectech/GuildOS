import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cached, clearResponseCache, shortPublicCacheHeader } from './response-cache';

beforeEach(() => clearResponseCache());

describe('response cache', () => {
  it('runs the loader once within the TTL and reuses the result', async () => {
    const loader = vi.fn(async () => 'v1');
    const a = await cached('k', 1000, loader);
    const b = await cached('k', 1000, loader);
    expect(a).toBe('v1');
    expect(b).toBe('v1');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('shares one query across a concurrent burst', async () => {
    const loader = vi.fn(async () => { await new Promise((r) => setTimeout(r, 20)); return 42; });
    const all = await Promise.all(Array.from({ length: 50 }, () => cached('burst', 1000, loader)));
    expect(all.every((v) => v === 42)).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('reloads after the TTL expires', async () => {
    const loader = vi.fn(async () => Math.random());
    await cached('ttl', 5, loader);
    await new Promise((r) => setTimeout(r, 15));
    await cached('ttl', 5, loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed load', async () => {
    const loader = vi.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('ok');
    await expect(cached('fail', 1000, loader as any)).rejects.toThrow('boom');
    await expect(cached('fail', 1000, loader as any)).resolves.toBe('ok');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('builds a stale-while-revalidate cache header', () => {
    expect(shortPublicCacheHeader(20)).toBe('public, max-age=20, stale-while-revalidate=40');
  });
});
