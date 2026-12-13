import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { installStartupSignalLatch } from './startup-signal-latch.js';

function signalEmitter() {
  return new EventEmitter() as unknown as Pick<NodeJS.Process, 'on' | 'off'> & EventEmitter;
}

describe('startup signal latch', () => {
  it('remembers the first termination signal received during startup', () => {
    const emitter = signalEmitter();
    const latch = installStartupSignalLatch(emitter);

    emitter.emit('SIGTERM');
    emitter.emit('SIGINT');

    const shutdown = vi.fn();
    expect(latch.activate(shutdown)).toBe('SIGTERM');
    expect(shutdown).not.toHaveBeenCalled();

    emitter.emit('SIGINT');
    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(shutdown).toHaveBeenCalledWith('SIGINT');
  });

  it('routes signals received after activation to the shutdown handler', () => {
    const emitter = signalEmitter();
    const latch = installStartupSignalLatch(emitter);
    const shutdown = vi.fn();

    expect(latch.activate(shutdown)).toBeUndefined();
    emitter.emit('SIGTERM');

    expect(shutdown).toHaveBeenCalledOnce();
    expect(shutdown).toHaveBeenCalledWith('SIGTERM');
  });

  it('rejects accidental double activation', () => {
    const latch = installStartupSignalLatch(signalEmitter());
    latch.activate(vi.fn());

    expect(() => latch.activate(vi.fn())).toThrow('already been activated');
  });
});
