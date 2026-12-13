'use client';

import { useAgentStore } from '@/store/agent-store';

export function TopBar() {
  const agents = useAgentStore((s) => s.agents);
  const connected = useAgentStore((s) => s.connected);

  const activeCount = [...agents.values()].filter((a) => a.status !== 'OFFLINE').length;
  const totalCount = agents.size;
  const thinkingCount = [...agents.values()].filter((a) => a.status === 'THINKING').length;
  const errorCount = [...agents.values()].filter((a) => a.status === 'ERROR').length;

  return (
    <header className="flex items-center justify-between px-5 py-2.5 bg-aicomp-surface border-b border-aicomp-border">
      {/* Logo */}
      <div className="flex items-center gap-2.5">
        <span className="text-xl">⬡</span>
        <span className="text-base font-bold text-aicomp-blue tracking-tight">ENCEP</span>
        <span className="hidden sm:inline text-xs text-aicomp-muted ml-1">Offline-first AI Assistant</span>
      </div>

      {/* Status indicators */}
      <div className="flex items-center gap-5 text-xs">
        {/* Connection status */}
        <div className="flex items-center gap-1.5">
          <div className={`w-2 h-2 rounded-full ${connected ? 'bg-aicomp-green animate-pulse' : 'bg-aicomp-red'}`} />
          <span className="text-aicomp-muted">{connected ? 'Connected' : 'Disconnected'}</span>
        </div>

        {/* Agent stats */}
        <div className="flex items-center gap-3 text-aicomp-muted">
          <span>
            <span className="text-aicomp-green font-medium">{activeCount}</span>/{totalCount} active
          </span>
          {thinkingCount > 0 && (
            <span>
              <span className="text-aicomp-blue font-medium">{thinkingCount}</span> thinking
            </span>
          )}
          {errorCount > 0 && (
            <span>
              <span className="text-aicomp-red font-medium">{errorCount}</span> errors
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
