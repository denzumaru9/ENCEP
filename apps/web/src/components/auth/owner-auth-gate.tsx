'use client';

import { useCallback, useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

type OwnerStatus = {
  authenticated: boolean;
  owner?: { providerLogin: string; providerUserId: string };
  csrfToken?: string;
};

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return response.json() as Promise<Record<string, unknown>>;
}

export function OwnerAuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<OwnerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const response = await fetch('/auth/me', { credentials: 'include', cache: 'no-store' });
    if (response.status === 401) {
      setStatus({ authenticated: false });
      return;
    }
    if (!response.ok) throw new Error('Status autentikasi tidak dapat diperiksa.');
    setStatus(await response.json() as OwnerStatus);
  }, []);

  useEffect(() => {
    void refresh().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : 'Koneksi autentikasi gagal.');
      setStatus({ authenticated: false });
    });
  }, [refresh]);

  const authenticateWithPasskey = async () => {
    setBusy(true);
    setError('');
    try {
      const optionsResponse = await fetch('/auth/passkey/auth/options', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!optionsResponse.ok) {
        const payload = await readJson(optionsResponse);
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Passkey tidak tersedia.');
      }
      const optionsJSON = await optionsResponse.json();
      const credential = await startAuthentication({ optionsJSON });
      const verifyResponse = await fetch('/auth/passkey/auth/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credential),
      });
      if (!verifyResponse.ok) {
        const payload = await readJson(verifyResponse);
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Verifikasi passkey gagal.');
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Autentikasi passkey gagal.');
    } finally {
      setBusy(false);
    }
  };

  const registerPasskey = async () => {
    setBusy(true);
    setError('');
    try {
      const optionsResponse = await fetch('/auth/passkey/register/options', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!optionsResponse.ok) throw new Error('Tidak dapat memulai pendaftaran passkey.');
      const optionsJSON = await optionsResponse.json();
      const credential = await startRegistration({ optionsJSON });
      const verifyResponse = await fetch('/auth/passkey/register/verify', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-ENCEP-CSRF': status?.csrfToken ?? '',
        },
        body: JSON.stringify(credential),
      });
      if (!verifyResponse.ok) {
        const payload = await readJson(verifyResponse);
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Pendaftaran passkey gagal.');
      }
      setError('Passkey berhasil didaftarkan pada perangkat ini.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Pendaftaran passkey gagal.');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-ENCEP-CSRF': status?.csrfToken ?? '' },
      });
      if (!response.ok) throw new Error('Logout gagal. Muat ulang lalu coba lagi.');
      setStatus({ authenticated: false });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Logout gagal.');
    } finally {
      setBusy(false);
    }
  };

  if (status?.authenticated) {
    return (
      <>
        <div className="fixed right-3 top-16 z-50 flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center justify-end gap-x-3 gap-y-1 border border-encep-border bg-encep-bg/95 px-3 py-2 font-mono text-[10px] backdrop-blur">
          <span className="text-encep-muted">Owner: {status.owner?.providerLogin ?? 'Creator'}</span>
          <button type="button" onClick={() => void registerPasskey()} disabled={busy}
            className="text-encep-green hover:underline disabled:opacity-50">
            Daftarkan passkey
          </button>
          <button type="button" onClick={() => void logout()} disabled={busy}
            className="text-encep-muted hover:text-encep-text disabled:opacity-50">
            Keluar
          </button>
        </div>
        {error && <div role="status" className="fixed bottom-3 right-3 z-50 max-w-[calc(100vw-1.5rem)] border border-encep-border bg-encep-bg px-3 py-2 text-xs text-encep-muted">{error}</div>}
        {children}
      </>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-encep-bg px-6 font-mono text-encep-text">
      <section className="w-full max-w-md border border-encep-border bg-encep-surface p-6 sm:p-8">
        <p className="mb-2 font-mono text-xs tracking-[0.3em] text-encep-green">ENCEP / CREATOR ACCESS</p>
        <h1 className="mb-3 text-2xl font-semibold">Autentikasi Creator</h1>
        <p className="mb-6 text-sm text-encep-muted">
          Masuk menggunakan akun GitHub pemilik yang telah dikonfigurasi, atau gunakan passkey yang sudah terdaftar.
        </p>
        <a href="/auth/github/start"
          className="mb-3 flex w-full items-center justify-center border border-encep-green bg-encep-green/10 px-4 py-3 text-sm font-medium text-encep-green transition-colors hover:bg-encep-green/15">
          Lanjutkan dengan GitHub
        </a>
        <button type="button" onClick={() => void authenticateWithPasskey()} disabled={busy}
          className="w-full border border-encep-border px-4 py-3 text-sm text-encep-text transition-colors hover:border-encep-green disabled:opacity-50">
          {busy ? 'Memproses…' : 'Masuk dengan passkey'}
        </button>
        {error && <p role="alert" className="mt-4 text-sm text-rose-400">{error}</p>}
        {!status && !error && <p className="mt-4 text-xs text-encep-muted">Memeriksa sesi…</p>}
      </section>
    </main>
  );
}
