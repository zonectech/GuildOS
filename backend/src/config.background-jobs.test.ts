import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('background job configuration', () => {
  it('keeps jobs enabled by default', async () => {
    vi.stubEnv('DISABLE_BACKGROUND_JOBS', '');
    const { config } = await import('./config');
    expect(config.backgroundJobsEnabled).toBe(true);
  });

  it('disables jobs only when explicitly requested', async () => {
    vi.stubEnv('DISABLE_BACKGROUND_JOBS', 'true');
    const { config } = await import('./config');
    expect(config.backgroundJobsEnabled).toBe(false);
  });
});