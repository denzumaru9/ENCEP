import { describe, expect, it } from 'vitest';
import { MockAdapter } from './mock-adapter.js';

describe('MockAdapter', () => {
  it('creates a local session, emits events, and accepts follow-up messages', async () => {
    const adapter = new MockAdapter();
    const events: string[] = [];
    const handle = await adapter.createSession('cea', 'Buat rencana aplikasi', async (event) => {
      events.push(event.stream);
    });

    expect(handle.sessionId.startsWith('mock-')).toBe(true);
    await handle.send('Lakukan pengujian otomatis', 'automation-qa-tester');
    expect(events).toContain('collaboration');
    expect(events).toContain('assistant');
    expect((await adapter.listSessions()).some((session) => session.sessionId === handle.sessionId)).toBe(true);

    await handle.close();
    expect(await adapter.listSessions()).toHaveLength(0);
  });

  it('serializes concurrent sends so event streams do not interleave', async () => {
    const adapter = new MockAdapter();
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve; });
    const observedRunIds: string[] = [];

    const handle = await adapter.createSession('cea', '', async (event) => {
      observedRunIds.push(event.runId);
      if (observedRunIds.length === 1) {
        markFirstStarted();
        await firstGate;
      }
    });

    const firstSend = handle.send('Permintaan pertama');
    await firstStarted;
    const secondSend = handle.send('Permintaan kedua');

    expect(observedRunIds).toHaveLength(1);
    releaseFirst();
    await Promise.all([firstSend, secondSend]);

    const runOrder = [...new Set(observedRunIds)];
    expect(runOrder).toHaveLength(2);
    const firstRunLastIndex = observedRunIds.lastIndexOf(runOrder[0]);
    const secondRunFirstIndex = observedRunIds.indexOf(runOrder[1]);
    expect(firstRunLastIndex).toBeLessThan(secondRunFirstIndex);

    await handle.close();
  });

  it('recovers the send queue after an event callback rejects', async () => {
    const adapter = new MockAdapter();
    let shouldReject = true;
    const successfulEvents: string[] = [];
    const handle = await adapter.createSession('cea', '', async (event) => {
      if (shouldReject) {
        shouldReject = false;
        throw new Error('callback unavailable');
      }
      successfulEvents.push(event.stream);
    });

    await expect(handle.send('Permintaan gagal')).rejects.toThrow('callback unavailable');
    await expect(handle.send('Permintaan berikutnya')).resolves.toBeUndefined();

    expect(successfulEvents).toContain('assistant');
    expect((await adapter.listSessions()).some((session) => session.sessionId === handle.sessionId)).toBe(true);
    await handle.close();
  });

  it('rejects queued sends after close while allowing the active simulation to finish', async () => {
    const adapter = new MockAdapter();
    let releaseActive!: () => void;
    let markActiveStarted!: () => void;
    const activeGate = new Promise<void>((resolve) => { releaseActive = resolve; });
    const activeStarted = new Promise<void>((resolve) => { markActiveStarted = resolve; });
    const observedRunIds: string[] = [];

    const handle = await adapter.createSession('cea', '', async (event) => {
      observedRunIds.push(event.runId);
      if (observedRunIds.length === 1) {
        markActiveStarted();
        await activeGate;
      }
    });

    const activeSend = handle.send('Permintaan aktif');
    await activeStarted;
    const queuedSend = handle.send('Permintaan yang masih antre');
    const laterQueuedSend = handle.send('Permintaan antre berikutnya');

    await handle.close();
    releaseActive();

    await expect(activeSend).resolves.toBeUndefined();
    await expect(queuedSend).rejects.toThrow('Mock session is closed');
    await expect(laterQueuedSend).rejects.toThrow('Mock session is closed');
    expect(new Set(observedRunIds).size).toBe(1);
    expect(await adapter.listSessions()).toHaveLength(0);
  });

});
