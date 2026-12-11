import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveWorkspaceCwd, waitForProviderSessionInitialization } from './runtime-policy.js';

describe('provider workspace policy', () => {
  let root: string | undefined;

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  it('allows the workspace root and an existing child directory', () => {
    root = mkdtempSync(path.join(tmpdir(), 'aicomp-workspace-'));
    mkdirSync(path.join(root, 'project'));
    expect(resolveWorkspaceCwd(root)).toBe(root);
    expect(resolveWorkspaceCwd(root, path.join(root, 'project'))).toBe(path.join(root, 'project'));
  });

  it('rejects a directory outside the workspace', () => {
    root = mkdtempSync(path.join(tmpdir(), 'aicomp-workspace-'));
    const outside = mkdtempSync(path.join(tmpdir(), 'aicomp-outside-'));
    try {
      expect(() => resolveWorkspaceCwd(root!, outside)).toThrow('inside the configured workspace');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('rejects a symlink that escapes the workspace', () => {
    root = mkdtempSync(path.join(tmpdir(), 'aicomp-workspace-'));
    const outside = mkdtempSync(path.join(tmpdir(), 'aicomp-outside-'));
    try {
      symlinkSync(outside, path.join(root, 'escape'), 'dir');
      expect(() => resolveWorkspaceCwd(root!, path.join(root!, 'escape'))).toThrow('inside the configured workspace');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('provider process startup', () => {
  it('resolves when a session ID becomes available', async () => {
    const proc = new EventEmitter() as unknown as ChildProcess;
    let sessionId = '';
    const startup = waitForProviderSessionInitialization(proc, () => sessionId, 500);
    sessionId = 'session-ready';
    await expect(startup).resolves.toBeUndefined();
    expect(proc.listenerCount('error')).toBe(0);
    expect(proc.listenerCount('close')).toBe(0);
  });

  it('rejects when the process exits before session initialization', async () => {
    const proc = new EventEmitter() as unknown as ChildProcess;
    const startup = waitForProviderSessionInitialization(proc, () => '', 500);
    proc.emit('close', 1, null);
    await expect(startup).rejects.toThrow('exited before session initialization');
  });

  it('rejects immediately on a process startup error', async () => {
    const proc = new EventEmitter() as unknown as ChildProcess;
    const startup = waitForProviderSessionInitialization(proc, () => '', 500);
    proc.emit('error', new Error('spawn ENOENT'));
    await expect(startup).rejects.toThrow('spawn ENOENT');
  });

  it('times out if the provider never announces a session', async () => {
    const proc = new EventEmitter() as unknown as ChildProcess;
    await expect(waitForProviderSessionInitialization(proc, () => '', 20))
      .rejects.toThrow('did not initialize a session');
  });
});
