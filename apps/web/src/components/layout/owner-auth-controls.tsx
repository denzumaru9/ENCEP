'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';

type SessionStatus = {
  authenticated: boolean;
  ownerLogin?: string;
  stepUpAt?: string | null;
};

function readCsrfCookie(): string | null {
  for (const part of document.cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== 'encep_owner_csrf') continue;
    try { return decodeURIComponent(rest.join('=')); }
    catch { return null; }
  }
  return null;
}

async function postAuth<T>(path: string, payload?: unknown): Promise<T> {
  const csrf = readCsrfCookie();
  if (!csrf) throw new Error('CSRF cookie is missing. Sign in again.');
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrf,
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json() as { error?: string } & T;
  if (!response.ok) throw new Error(data.error ?? 'Authentication request failed');
  return data;
}

export function OwnerAuthControls() {
  const [sameOrigin, setSameOrigin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<SessionStatus>({ authenticated: false });
  const [message, setMessage] = useState('');

  const refreshSession = useCallback(async () => {
    const response = await fetch('/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('Unable to check owner session');
    const data = await response.json() as SessionStatus;
    setSession(data);
  }, []);

  useEffect(() => {
    const orchestrator = process.env.NEXT_PUBLIC_ORCHESTRATOR_URL ?? 'http://localhost:4000';
    let matches = false;
    try { matches = new URL(orchestrator, window.location.origin).origin === window.location.origin; }
    catch { matches = false; }
    setSameOrigin(matches);
    if (!matches) {
      setLoading(false);
      return;
    }
    void refreshSession()
      .catch(() => setMessage('Owner authentication endpoint is unavailable.'))
      .finally(() => setLoading(false));
  }, [refreshSession]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Authentication action failed');
    } finally {
      setBusy(false);
    }
  };

  const signIn = () => window.location.assign('/auth/github/start');

  const registerPasskey = () => run(async () => {
    const options = await postAuth<Record<string, unknown>>('/auth/passkeys/register/options');
    const response = await startRegistration({
      optionsJSON: options as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'],
    });
    await postAuth('/auth/passkeys/register/verify', { response });
    setMessage('Passkey registered successfully.');
    await refreshSession();
  });

  const stepUp = () => run(async () => {
    const options = await postAuth<Record<string, unknown>>('/auth/passkeys/step-up/options');
    const response = await startAuthentication({
      optionsJSON: options as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'],
    });
    await postAuth('/auth/passkeys/step-up/verify', { response });
    setMessage('Owner session step-up verified.');
    await refreshSession();
  });

  const signOut = () => run(async () => {
    await postAuth('/auth/logout');
    setSession({ authenticated: false });
    setMessage('Signed out.');
  });

  if (!sameOrigin) {
    return (
      <span className="text-[11px] text-encep-muted" title="Configure the orchestrator behind a same-origin HTTPS proxy">
        Owner auth unavailable
      </span>
    );
  }

  if (loading) {
    return <span className="text-[11px] text-encep-muted">Checking owner…</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {session.authenticated ? (
        <>
          <span className="hidden lg:inline text-[11px] text-encep-muted">
            Owner: {session.ownerLogin ?? 'verified'}
          </span>
          <button
            type="button"
            onClick={registerPasskey}
            disabled={busy}
            className="rounded border border-encep-border px-2 py-1 text-[11px] text-encep-text hover:bg-encep-surface disabled:opacity-50"
          >
            Register passkey
          </button>
          <button
            type="button"
            onClick={stepUp}
            disabled={busy}
            className="rounded border border-encep-border px-2 py-1 text-[11px] text-encep-text hover:bg-encep-surface disabled:opacity-50"
          >
            Verify owner
          </button>
          <button
            type="button"
            onClick={signOut}
            disabled={busy}
            className="rounded border border-encep-border px-2 py-1 text-[11px] text-encep-muted hover:bg-encep-surface disabled:opacity-50"
          >
            Sign out
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={signIn}
          disabled={busy}
          className="rounded bg-encep-blue px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          Sign in with GitHub
        </button>
      )}
      {busy && <span className="text-[11px] text-encep-muted">Working…</span>}
      {message && <span role="status" className="max-w-48 text-[11px] text-encep-muted">{message}</span>}
    </div>
  );
}
