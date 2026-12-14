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
  ENCEP_WEBAUTHN_RP_ID: z.string().min(1).optional(),
  ENCEP_WEBAUTHN_RP_NAME: z.string().min(1).max(64).optional(),
  ENCEP_WEBAUTHN_ORIGIN: z.string().min(1).optional(),
  ENCEP_GITHUB_CLIENT_ID: z.string().min(1).optional(),
  ENCEP_GITHUB_CLIENT_SECRET: z.string().min(16).optional(),
  ENCEP_OWNER_GITHUB_ID: z.string().regex(/^\\d+$/).optional(),
  ENCEP_GITHUB_CALLBACK_URL: z.string().url().optional(),
  ENCEP_WEB_ORIGIN: z.string().url().optional(),
  ENCEP_OAUTH_PKCE_SECRET: z.string().min(32).optional(),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error('Invalid environment variables:', result.error.format());
    process.exit(1);
  }
  const webAuthnConfigCount = [
    result.data.ENCEP_WEBAUTHN_RP_ID,
    result.data.ENCEP_WEBAUTHN_RP_NAME,
    result.data.ENCEP_WEBAUTHN_ORIGIN,
  ].filter(Boolean).length;
  if (webAuthnConfigCount !== 0 && webAuthnConfigCount !== 3) {
    console.error('ENCEP_WEBAUTHN_RP_ID, ENCEP_WEBAUTHN_RP_NAME, and ENCEP_WEBAUTHN_ORIGIN must be configured together');
    process.exit(1);
  }
  const oauthConfigCount = [
    result.data.ENCEP_GITHUB_CLIENT_ID,
    result.data.ENCEP_GITHUB_CLIENT_SECRET,
    result.data.ENCEP_OWNER_GITHUB_ID,
    result.data.ENCEP_GITHUB_CALLBACK_URL,
    result.data.ENCEP_WEB_ORIGIN,
    result.data.ENCEP_OAUTH_PKCE_SECRET,
  ].filter(Boolean).length;
  if (oauthConfigCount !== 0 && oauthConfigCount !== 6) {
    console.error('GitHub OAuth client ID/secret, owner ID, callback URL, web origin, and PKCE secret must be configured together');
    process.exit(1);
  }
  if (result.data.ENCEP_WEB_ORIGIN && result.data.ENCEP_WEBAUTHN_ORIGIN &&
      result.data.ENCEP_WEB_ORIGIN !== result.data.ENCEP_WEBAUTHN_ORIGIN) {
    console.error('ENCEP_WEB_ORIGIN and ENCEP_WEBAUTHN_ORIGIN must match for same-origin passkey requests');
    process.exit(1);
  }
  return result.data;
}
