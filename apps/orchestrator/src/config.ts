import { z } from 'zod';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Load .env from monorepo root if env vars aren't already set
function loadDotenv(): void {
  // Walk up from this file to find the monorepo root .env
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
        if (!process.env[key]) {
          process.env[key] = value;
        }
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
  // Note: Claude Agent SDK uses Claude Code auth (CLI login), not an API key
  ENCEP_ADAPTER: z.enum(['claude', 'mock']).default('mock'),
  ENCEP_MAX_CONCURRENT_AGENTS: z.coerce.number().default(10),
  ENCEP_TOKEN_BUDGET_DAILY: z.coerce.number().default(1_000_000),
  ENCEP_ORCHESTRATOR_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  ENCEP_HOOK_SECRET: z.string().min(32).optional(),
  ENCEP_ACCESS_TOKEN: z.string().min(16).optional(),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(): Config {
  // ENCEP is the current public namespace; retain AICOMP aliases for existing deployments.
  const aliases: Record<string, string> = {
    AICOMP_ADAPTER: 'ENCEP_ADAPTER',
    AICOMP_MAX_CONCURRENT_AGENTS: 'ENCEP_MAX_CONCURRENT_AGENTS',
    AICOMP_TOKEN_BUDGET_DAILY: 'ENCEP_TOKEN_BUDGET_DAILY',
    AICOMP_ORCHESTRATOR_PORT: 'ENCEP_ORCHESTRATOR_PORT',
    AICOMP_HOOK_SECRET: 'ENCEP_HOOK_SECRET',
    AICOMP_ACCESS_TOKEN: 'ENCEP_ACCESS_TOKEN',
  };
  for (const [currentName, legacyName] of Object.entries(aliases)) {
    if (process.env[legacyName] === undefined && process.env[currentName] !== undefined) {
      process.env[legacyName] = process.env[currentName];
    }
  }
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error('Invalid environment variables:', result.error.format());
    process.exit(1);
  }
  return result.data;
}
