import { describe, expect, it } from 'vitest';
import { assertAuthSecret } from './config.js';

describe('Creator authentication configuration', () => {
  it('requires a stable signing secret of at least 32 characters', () => {
    expect(() => assertAuthSecret({})).toThrow('AICOMP_AUTH_SECRET');
    expect(() => assertAuthSecret({ AICOMP_AUTH_SECRET: 'short' })).toThrow('AICOMP_AUTH_SECRET');
  });

  it('accepts a valid auth secret in development and production', () => {
    expect(() => assertAuthSecret({
      NODE_ENV: 'production',
      AICOMP_AUTH_SECRET: 'test-auth-secret-with-at-least-32-characters',
    })).not.toThrow();
    expect(() => assertAuthSecret({
      NODE_ENV: 'development',
      AICOMP_AUTH_SECRET: 'test-auth-secret-with-at-least-32-characters',
    })).not.toThrow();
  });
});

describe('loadBackgroundWorkerConfig', () => {
  it('accepts a database URL without requiring the orchestrator web auth secret', async () => {
    const { loadBackgroundWorkerConfig } = await import('./config.js');
    const config = loadBackgroundWorkerConfig({
      DATABASE_URL: 'postgresql://worker:local@localhost:5432/aicomp',
      AICOMP_BACKGROUND_WORKER_ID: 'worker-isolated',
    });
    expect(config).toEqual({
      DATABASE_URL: 'postgresql://worker:local@localhost:5432/aicomp',
      AICOMP_BACKGROUND_WORKER_ID: 'worker-isolated',
    });
  });

  it('rejects a missing or invalid database URL', async () => {
    const { loadBackgroundWorkerConfig } = await import('./config.js');
    expect(() => loadBackgroundWorkerConfig({})).toThrow('Invalid background worker environment');
    expect(() => loadBackgroundWorkerConfig({ DATABASE_URL: 'mysql://localhost/aicomp' }))
      .toThrow('Invalid background worker environment');
  });

  it('rejects an invalid worker identity', async () => {
    const { loadBackgroundWorkerConfig } = await import('./config.js');
    expect(() => loadBackgroundWorkerConfig({
      DATABASE_URL: 'postgresql://worker:local@localhost:5432/aicomp',
      AICOMP_BACKGROUND_WORKER_ID: '',
    })).toThrow('Invalid background worker environment');
  });
});
