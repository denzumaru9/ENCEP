'use client';

import { useEffect, useState } from 'react';
import { useSocket } from '@/hooks/use-socket';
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
        <div className="absolute inset-0 z-30 bg-black/60" onClick={() => setNavigationOpen(false)}>
          <nav
            aria-label="Navigasi percakapan"
            className="h-full w-[min(20rem,85vw)] border-r border-encep-border bg-encep-bg pt-16 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="px-4 pb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-encep-muted">Riwayat percakapan</div>
            <SessionSwitcher
              onSwitch={(id) => { switchSession(id); setNavigationOpen(false); }}
              onCreate={(name) => { createSession(name); setNavigationOpen(false); }}
            />
            <button type="button" onClick={() => setNavigationOpen(false)} className="m-4 text-xs text-encep-muted hover:text-encep-green">Tutup</button>
          </nav>
        </div>
      )}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ChatBar
          onSend={sendMessage}
          onSummarize={summarize}
          onSwitchSession={switchSession}
          onCreateSession={createSession}
        />
      </section>
    </main>
  );
}
