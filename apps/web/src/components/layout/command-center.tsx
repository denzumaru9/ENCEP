'use client';

import { useSocket } from '@/hooks/use-socket';
import { OwnerAuthGate } from '../auth/owner-auth-gate';
import { ChatBar } from '../chat/chat-bar';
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

  return (
    <main className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-encep-bg">
      <TopBar onCreateConversation={() => createSession('Percakapan baru')} />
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
