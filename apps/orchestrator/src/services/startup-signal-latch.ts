type ManagedSignal = Extract<NodeJS.Signals, 'SIGINT' | 'SIGTERM'>;
type SignalProcess = Pick<NodeJS.Process, 'on' | 'off'>;

/**
 * Captures termination signals during asynchronous startup, then atomically
 * replaces the temporary listeners with the normal shutdown callback.
 */
export function installStartupSignalLatch(source: SignalProcess = process) {
  let requestedSignal: ManagedSignal | undefined;
  let activated = false;
  const signals: ManagedSignal[] = ['SIGTERM', 'SIGINT'];
  const startupHandlers = new Map<ManagedSignal, () => void>();

  for (const signal of signals) {
    const listener = () => { requestedSignal ??= signal; };
    startupHandlers.set(signal, listener);
    source.on(signal, listener);
  }

  return {
    activate(handler: (signal: ManagedSignal) => void): ManagedSignal | undefined {
      if (activated) throw new Error('Startup signal latch has already been activated');
      activated = true;

      for (const signal of signals) {
        const listener = startupHandlers.get(signal);
        if (listener) source.off(signal, listener);
      }
      for (const signal of signals) {
        source.on(signal, () => handler(signal));
      }

      return requestedSignal;
    },
  };
}
