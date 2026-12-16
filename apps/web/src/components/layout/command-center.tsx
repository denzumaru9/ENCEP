'use client';

import { useEffect, useState } from 'react';
import { useSocket } from '@/hooks/use-socket';
import { useAgentStore } from '@/store/agent-store';
import { OwnerAuthGate } from '../auth/owner-auth-gate';
import { ChatBar } from '../chat/chat-bar';
import { SessionSwitcher } from '../chat/session-switcher';
import { TopBar } from './top-bar';

export function CommandCenter() {
  return (
    <OwnerAuthGate>
      <AuthenticatedCommandCenter />
    </OwnerAuthGate>
  );
}

function AuthenticatedCommandCenter() {
  const { sendMessage, summarize, switchSession, createSession } = useSocket();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const connected = useAgentStore((s) => s.connected);

  useEffect(() => {
    if (!navigationOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavigationOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [navigationOpen]);

  return (
    <main className="relative flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-encep-bg">
      <TopBar
        onCreateConversation={() => createSession('Percakapan baru')}
        onToggleNavigation={() => setNavigationOpen((open) => !open)}
      />
      {navigationOpen && (
        <div className="absolute inset-x-0 top-14 bottom-0 z-30 bg-black/60" onClick={() => setNavigationOpen(false)}>
          <nav
            aria-label="Navigasi percakapan"
            className="flex h-full w-[min(20rem,85vw)] flex-col overflow-y-auto border-r border-encep-border bg-encep-bg pt-5 pb-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-4 mb-4 flex items-center justify-between border-b border-encep-border pb-3 font-mono text-[10px] uppercase tracking-wider" aria-live="polite">
              <span className="text-encep-muted">Koneksi Orchestrator</span>
              <span className="flex items-center gap-2 text-encep-text">
                <span className={`h-2 w-2 rounded-full ${connected ? 'bg-encep-green' : 'bg-rose-500'}`} />
                {connected ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="px-4 pb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-encep-muted">Riwayat percakapan</div>
            <SessionSwitcher
              onSwitch={(id) => { switchSession(id); setNavigationOpen(false); }}
              onCreate={(name) => { createSession(name); setNavigationOpen(false); }}
            />
            <button type="button" onClick={() => setNavigationOpen(false)} className="m-4 mt-auto text-xs text-encep-muted hover:text-encep-green">Tutup</button>
          </nav>
        </div>
      )}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ChatBar
          onSend={sendMessage}
          onSummarize={summarize}
        />
      </section>
    </main>
  );
}
