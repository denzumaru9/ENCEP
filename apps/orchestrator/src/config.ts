import { z } from 'zod';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Load .env from monorepo root if env vars aren't already set
function loadDotenv(): void {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    dir = resolve(dir, '..');
    try {
      const envContent = readFileSync(resolve(dir, '.env'), 'utf-8');
      for (const line of envContent.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const value = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key]) process.env[key] = value;
      }
      return;
    } catch {
      // No .env here, keep walking
    }
  }
}

loadDotenv();

const envSchema = z.object({
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  AICOMP_ADAPTER: z.enum(['claude', 'mock']).default('mock'),
  AICOMP_MAX_CONCURRENT_AGENTS: z.coerce.number().default(10),
  AICOMP_TOKEN_BUDGET_DAILY: z.coerce.number().default(1_000_000),
  AICOMP_ORCHESTRATOR_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  AICOMP_BACKGROUND_WORKER_ENABLED: z.enum(['true', 'false']).default('true'),
  AICOMP_BACKGROUND_WORKER_ID: z.string().min(1).max(128).optional(),
  AICOMP_HOOK_SECRET: z.string().min(32).optional(),
  AICOMP_AUTH_SECRET: z.string().min(32),
  AICOMP_WEB_ORIGIN: z.string().url().optional(),
  AICOMP_ALLOW_PUBLIC_REGISTRATION: z.enum(['true', 'false']).default('false'),
  AICOMP_CREATOR_BOOTSTRAP_TOKEN: z.string().min(32).optional(),
});

export type Config = z.infer<typeof envSchema>;

export function assertAuthSecret(env: NodeJS.ProcessEnv = process.env): void {
  if (!env.AICOMP_AUTH_SECRET || env.AICOMP_AUTH_SECRET.length < 32) {
    throw new Error('AICOMP_AUTH_SECRET with at least 32 characters is required');
  }
}

export type BackgroundWorkerConfig = {
  DATABASE_URL: string;
  AICOMP_BACKGROUND_WORKER_ID?: string;
};

/**
 * Validate only the environment required by the isolated background worker.
 * The worker does not serve HTTP or authenticate Creator requests, so it must
 * not require the orchestrator's web authentication secret.
 */
export function loadBackgroundWorkerConfig(env: NodeJS.ProcessEnv = process.env): BackgroundWorkerConfig {
  const result = z.object({
    DATABASE_URL: z.string().startsWith('postgresql://'),
    AICOMP_BACKGROUND_WORKER_ID: z.string().min(1).max(128).optional(),
  }).safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid background worker environment: ${result.error.message}`);
  }
  return result.data;
}

export function loadConfig(): Config {
  assertAuthSecret();
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error('Invalid environment variables:', result.error.format());
    process.exit(1);
  }
  return result.data;
}
