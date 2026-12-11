import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';

/**
 * Resolve a provider working directory and reject paths outside the configured
 * workspace, including symlink escapes. Both paths must already exist.
 */
export function resolveWorkspaceCwd(workspaceRoot: string, requestedCwd?: string): string {
  const root = realpathSync(path.resolve(workspaceRoot));
  const target = realpathSync(path.resolve(requestedCwd ?? root));
  const relative = path.relative(root, target);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Provider working directory must remain inside the configured workspace');
  }
  return target;
}

export const MAX_PROVIDER_OUTPUT_LINE_BYTES = 1024 * 1024;

/** Wait for the provider's session-init event and fail immediately on process exit. */
export function waitForProviderSessionInitialization(
  proc: ChildProcess,
  getSessionId: () => string,
  timeoutMs = 10_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let check: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`Provider did not initialize a session within ${timeoutMs}ms`));
    }, timeoutMs);
    const cleanup = () => {
      if (check) clearInterval(check);
      clearTimeout(timeout);
      proc.off('error', onError);
      proc.off('close', onClose);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = (code: number | null, signal: NodeJS.Signals | null) => {
      if (!getSessionId()) {
        cleanup();
        reject(new Error(`Provider exited before session initialization (code=${code ?? 'null'}, signal=${signal ?? 'none'})`));
      }
    };

    proc.once('error', onError);
    proc.once('close', onClose);
    check = setInterval(() => {
      if (getSessionId()) {
        cleanup();
        resolve();
      }
    }, 50);
  });
}
