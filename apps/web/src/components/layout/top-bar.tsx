'use client';

import { useAgentStore } from '@/store/agent-store';

interface TopBarProps {
  onCreateConversation: () => void;
  onToggleNavigation: () => void;
}

export function TopBar({ onCreateConversation, onToggleNavigation }: TopBarProps) {
  const connected = useAgentStore((s) => s.connected);

  return (
    <header className="relative z-20 flex min-h-14 flex-shrink-0 items-center justify-between border-b border-encep-border bg-encep-bg px-4 py-2 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          aria-label="Buka navigasi"
          title="Navigasi"
          className="rounded-full p-2 text-encep-muted transition-colors hover:text-encep-green focus-visible:outline focus-visible:outline-1 focus-visible:outline-encep-green"
          onClick={onToggleNavigation}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        <img src="https://raw.githubusercontent.com/denzumaru9/encep/main/apps/android/app/src/main/assets/encep_logo.webp" alt="ENCEP" width="30" height="30" className="h-[30px] w-[30px] object-contain" />
      </div>

      <div className="flex flex-shrink-0 items-center gap-3">
        <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-encep-muted" aria-live="polite">
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-encep-green' : 'bg-encep-muted'}`} />
          {connected ? 'Connected' : 'Offline'}
        </div>
        <button
          type="button"
          onClick={onCreateConversation}
          aria-label="Percakapan baru"
          title="Percakapan baru"
          className="rounded-full border border-encep-border p-2 text-encep-green transition-colors hover:border-encep-green focus-visible:outline focus-visible:outline-1 focus-visible:outline-encep-green"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M9.8 2.4a2 2 0 0 1 2.8 2.8l-6.9 6.9-3 .8.8-3 6.3-7.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M8.8 3.4 11.6 6.2" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
      </div>
    </header>
  );
}
