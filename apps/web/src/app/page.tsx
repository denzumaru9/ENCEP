'use client';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CommandCenter } from '@/components/layout/command-center';
import { CreatorIntelligencePanel } from '@/components/creator-intelligence-panel';
import { BackgroundTaskPanel } from '@/components/background-task-panel';
import { API_URL, fetchCreatorAccount, getAccessToken, refreshCreatorSession, setAccessToken } from '@/lib/auth-client';

type AccountState = {
  creator: { id: string; email: string; displayName: string };
  permissions: string[];
  emergencyStopped: boolean;
  emergencyStopReason: string | null;
  mfaEnabled: boolean;
};

export default function HomePage() {
  const [account, setAccount] = useState<AccountState | null>(null);
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const [displayName, setDisplayName] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resumePassword, setResumePassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [securityOpen, setSecurityOpen] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [securitySessions, setSecuritySessions] = useState<Array<{ id: string; createdAt: string; lastUsedAt: string; expiresAt: string; current: boolean }>>([]);
  const [securityError, setSecurityError] = useState('');
  const [mfaChallengeToken, setMfaChallengeToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [mfaSetupPassword, setMfaSetupPassword] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaSetupCode, setMfaSetupCode] = useState('');
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[]>([]);
  const [mfaDisablePassword, setMfaDisablePassword] = useState('');
  const [mfaDisableCode, setMfaDisableCode] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');

  const loadAccount = async () => setAccount(await fetchCreatorAccount());

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/auth/registration-status`, { cache: 'no-store' }).then((response) => response.json()).then((result) => { if (active) setRegistrationOpen(Boolean(result.registrationOpen)); }).catch(() => undefined);
    refreshCreatorSession().then(async () => {
      const state = await fetchCreatorAccount();
      if (active) setAccount(state);
    }).catch(() => {
      setAccessToken(null);
      if (active) setAccount(null);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!account) return;
    const timer = window.setInterval(async () => {
      try { await refreshCreatorSession(); }
      catch { setAccessToken(null); setAccount(null); }
    }, 8 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [account?.creator.id]);

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/${mode === 'register' ? 'register' : 'login'}`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ...(mode === 'register' ? { displayName, bootstrapToken } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Authentication failed');
      if (result.mfaRequired) { setMfaChallengeToken(result.challengeToken); setPassword(''); return; }
      setAccessToken(result.accessToken);
      if (Array.isArray(result.recoveryCodes)) setRecoveryCodes(result.recoveryCodes);
      if (mode === 'register') { setRegistrationOpen(false); setBootstrapToken(''); }
      await loadAccount();
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally { setSubmitting(false); }
  };


  const submitMfa = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/mfa/verify`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken: mfaChallengeToken, code: mfaCode }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'MFA verification failed');
      setAccessToken(result.accessToken);
      setMfaChallengeToken('');
      setMfaCode('');
      await loadAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed');
    } finally { setSubmitting(false); }
  };

  const submitRecovery = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/recover`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, recoveryCode, newPassword: password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Account recovery failed');
      setMode('login');
      setPassword('');
      setRecoveryCode('');
      setNotice('Password berhasil diperbarui. Silakan masuk dengan password baru.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account recovery failed');
    } finally { setSubmitting(false); }
  };

  const regenerateRecoveryCodes = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(`${API_URL}/security/recovery-codes/regenerate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: recoveryPassword }),
    });
    const result = await response.json();
    if (!response.ok) { setSecurityError(result.error ?? 'Unable to regenerate recovery codes'); return; }
    setRecoveryCodes(result.recoveryCodes ?? []);
    setRecoveryPassword('');
    setSecurityError('');
  };

  const startMfaSetup = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(`${API_URL}/security/mfa/setup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: mfaSetupPassword }),
    });
    const result = await response.json();
    if (!response.ok) { setSecurityError(result.error ?? 'Unable to start MFA setup'); return; }
    setMfaSecret(result.secret);
    setMfaSetupPassword('');
    setSecurityError('');
  };

  const enableMfa = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(`${API_URL}/security/mfa/enable`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: mfaSetupCode }),
    });
    const result = await response.json();
    if (!response.ok) { setSecurityError(result.error ?? 'Unable to enable MFA'); return; }
    setMfaBackupCodes(result.recoveryCodes ?? []);
    setMfaSecret('');
    setMfaSetupCode('');
    setAccount(result.account);
  };

  const disableMfa = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(`${API_URL}/security/mfa/disable`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: mfaDisablePassword, code: mfaDisableCode }),
    });
    const result = await response.json();
    if (!response.ok) { setSecurityError(result.error ?? 'Unable to disable MFA'); return; }
    setMfaDisablePassword('');
    setMfaDisableCode('');
    setAccount(result);
    setMfaBackupCodes([]);
  };

  const loadSecurity = async () => {
    const response = await fetch(`${API_URL}/security/sessions`, {
      headers: { Authorization: `Bearer ${getAccessToken()}` },
      cache: 'no-store',
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Unable to load security sessions');
    setSecuritySessions(result.sessions ?? []);
  };

  const changePermission = async (resource: string, action: string, granted: boolean) => {
    const response = await fetch(`${API_URL}/security/permissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource, action, granted }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Unable to update permission');
    setAccount(result);
  };

  const revokeSession = async (sessionId: string) => {
    const response = await fetch(`${API_URL}/security/sessions/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Unable to revoke session');
    await loadSecurity();
  };

  const toggleSecurityPanel = () => {
    const next = !securityOpen;
    setSecurityOpen(next);
    setSecurityError('');
    if (next) void loadSecurity().catch((err) => setSecurityError(err instanceof Error ? err.message : 'Unable to load security settings'));
  };

  const logout = async () => {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST', credentials: 'include',
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
    } finally { setAccessToken(null); setAccount(null); }
  };

  const emergencyStop = async () => {
    const response = await fetch(`${API_URL}/security/emergency-stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Creator activated Emergency Stop' }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Emergency Stop failed');
    await loadAccount();
  };

  const resume = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(`${API_URL}/security/resume`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: resumePassword }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? 'Unable to resume'); return; }
    setResumePassword('');
    await loadAccount();
  };

  if (loading) return <main className="min-h-screen grid place-items-center bg-aicomp-bg text-aicomp-text">Memulihkan sesi kreator…</main>;

  if (!account && mfaChallengeToken) return <main className="min-h-screen grid place-items-center bg-aicomp-bg px-4 text-aicomp-text">
    <form onSubmit={submitMfa} className="w-full max-w-md space-y-4 rounded-2xl border border-white/10 bg-white/5 p-6">
      <h1 className="text-2xl font-bold">Verifikasi dua langkah</h1>
      <p className="text-sm text-white/60">Masukkan kode dari aplikasi authenticator atau kode cadangan.</p>
      <input required value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} autoComplete="one-time-code" placeholder="Kode verifikasi" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button disabled={submitting} className="w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950">Verifikasi</button>
    </form>
  </main>;

  if (!account && mode === 'recover') return <main className="min-h-screen grid place-items-center bg-aicomp-bg px-4 text-aicomp-text">
    <form onSubmit={submitRecovery} className="w-full max-w-md space-y-4 rounded-2xl border border-white/10 bg-white/5 p-6">
      <h1 className="text-2xl font-bold">Pulihkan akun kreator</h1>
      <p className="text-sm text-white/60">Gunakan salah satu recovery code yang disimpan saat pendaftaran.</p>
      <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email akun" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
      <input required value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value)} placeholder="Recovery code" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
      <input required type="password" minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password baru (min. 12 karakter)" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button disabled={submitting} className="w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950">Pulihkan akun</button>
      <button type="button" onClick={() => { setMode('login'); setError(''); }} className="w-full text-sm text-cyan-300">Kembali ke login</button>
    </form>
  </main>;
  if (!account) return (
    <main className="min-h-screen grid place-items-center bg-aicomp-bg px-4 py-10 text-aicomp-text">
      <form onSubmit={submitAuth} className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-white/5 p-6 shadow-2xl">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-400">AIComp · Creator Security</p>
          <h1 className="mt-2 text-3xl font-bold">{mode === 'register' ? 'Buat akun kreator' : 'Masuk ke AIComp'}</h1>
          <p className="mt-2 text-sm text-white/60">Akun kreator adalah identitas dan pusat kendali pribadi JARVIS.</p>
        </div>
        {mode === 'register' && <label className="block space-y-2 text-sm">Token bootstrap kreator
          <input required type="password" autoComplete="off" value={bootstrapToken} onChange={(e) => setBootstrapToken(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
          <span className="text-xs text-white/50">Token rahasia yang disiapkan administrator di konfigurasi server.</span>
        </label>}
        {mode === 'register' && <label className="block space-y-2 text-sm">Nama kreator
          <input required minLength={2} maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
        </label>}
        <label className="block space-y-2 text-sm">Email
          <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
        </label>
        <label className="block space-y-2 text-sm">Password
          <input required type="password" minLength={12} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
          {mode === 'register' && <span className="text-xs text-white/50">Minimal 12 karakter.</span>}
        </label>
        {notice && <p className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}
        {error && <p role="alert" className="rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        <button disabled={submitting} className="w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">
          {submitting ? 'Memproses…' : mode === 'register' ? 'Buat akun kreator' : 'Masuk'}
        </button>
        {mode === 'register' ? <button type="button" onClick={() => { setMode('login'); setError(''); setNotice(''); }} className="w-full text-sm text-cyan-300">Sudah punya akun? Masuk</button> : registrationOpen ? <button type="button" onClick={() => { setMode('register'); setError(''); setNotice(''); }} className="w-full text-sm text-cyan-300">Buat akun kreator pertama</button> : <p className="text-center text-xs text-white/40">Pendaftaran akun baru ditutup. Hubungi administrator untuk akses tambahan.</p>}
        {mode === 'login' && <button type="button" onClick={() => { setMode('recover'); setError(''); }} className="w-full text-xs text-white/50">Lupa password? Gunakan recovery code</button>}
      </form>
    </main>
  );

  return <div className="min-h-screen bg-aicomp-bg text-aicomp-text">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
      <div><p className="text-xs uppercase tracking-widest text-cyan-400">Creator Account</p>
        <p className="font-semibold">{account.creator.displayName}</p>
        <p className="text-xs text-white/50">{account.creator.email}</p></div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void emergencyStop().catch((err) => setError(err instanceof Error ? err.message : 'Emergency Stop failed'))} className="rounded-lg border border-red-400/50 px-3 py-2 text-sm font-semibold text-red-300">Emergency Stop</button>
        <button onClick={toggleSecurityPanel} className="rounded-lg border border-white/15 px-3 py-2 text-sm">Keamanan akun</button>
        <button onClick={() => void logout()} className="rounded-lg border border-white/15 px-3 py-2 text-sm">Keluar</button>
      </div>
    </header>
    {securityOpen && <section className="border-b border-white/10 bg-white/[0.03] px-4 py-5">
      <div className="mx-auto max-w-5xl space-y-5">
        <div>
          <h2 className="text-lg font-bold">Kontrol keamanan kreator</h2>
          <p className="text-sm text-white/60">Izin yang dicabut akan langsung memblokir tindakan terkait.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {[
            { resource: 'assistant', action: 'chat', label: 'Mengirim perintah ke JARVIS' },
            { resource: 'session', action: 'create', label: 'Membuat sesi baru' },
            { resource: 'session', action: 'read', label: 'Melihat daftar dan riwayat sesi' },
            { resource: 'session', action: 'write', label: 'Melanjutkan percakapan' },
            { resource: 'session', action: 'stop', label: 'Menghentikan sesi' },
          ].map((permission) => {
            const key = `${permission.resource}:${permission.action}`;
            return <label key={key} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 p-3 text-sm">
              <span>{permission.label}</span>
              <input type="checkbox" checked={account.permissions.includes(key)}
                onChange={(event) => void changePermission(permission.resource, permission.action, event.target.checked)
                  .catch((err) => setSecurityError(err instanceof Error ? err.message : 'Permission update failed'))} />
            </label>;
          })}
        </div>
        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="font-semibold">Autentikasi dua langkah (MFA)</h3>
          {account.mfaEnabled ? <form onSubmit={(event) => void disableMfa(event)} className="space-y-2">
            <p className="text-xs text-emerald-300">MFA aktif untuk akun ini.</p>
            <input required type="password" value={mfaDisablePassword} onChange={(e) => setMfaDisablePassword(e.target.value)} placeholder="Password akun" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2" />
            <input required value={mfaDisableCode} onChange={(e) => setMfaDisableCode(e.target.value)} placeholder="Kode authenticator" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2" />
            <button className="rounded-md border border-red-400/40 px-3 py-2 text-sm text-red-300">Nonaktifkan MFA</button>
          </form> : mfaSecret ? <form onSubmit={(event) => void enableMfa(event)} className="space-y-2">
            <p className="text-xs text-white/60">Tambahkan secret ini ke aplikasi authenticator, lalu masukkan kode enam digit.</p>
            <code className="block break-all rounded bg-black/30 p-3 text-sm">{mfaSecret}</code>
            <input required value={mfaSetupCode} onChange={(e) => setMfaSetupCode(e.target.value)} placeholder="Kode enam digit" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2" />
            <button className="rounded-md bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950">Aktifkan MFA</button>
          </form> : <form onSubmit={(event) => void startMfaSetup(event)} className="space-y-2">
            <p className="text-xs text-white/60">Lindungi login dengan aplikasi authenticator yang mendukung TOTP.</p>
            <input required type="password" value={mfaSetupPassword} onChange={(e) => setMfaSetupPassword(e.target.value)} placeholder="Konfirmasi password" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2" />
            <button className="rounded-md border border-cyan-400/40 px-3 py-2 text-sm text-cyan-300">Siapkan MFA</button>
          </form>}
          {mfaBackupCodes.length > 0 && <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3">
            <p className="text-sm font-semibold text-amber-200">Simpan backup codes ini sekarang. Kode hanya ditampilkan sekali.</p>
            <div className="grid grid-cols-2 gap-2">{mfaBackupCodes.map((code) => <code key={code} className="text-xs">{code}</code>)}</div>
            <button onClick={() => setMfaBackupCodes([])} className="text-xs text-cyan-300">Saya sudah menyimpannya</button>
          </div>}
        </div>
        <form onSubmit={(event) => void regenerateRecoveryCodes(event)} className="space-y-2 rounded-xl border border-white/10 p-4">
          <h3 className="font-semibold">Recovery codes akun</h3>
          <p className="text-xs text-white/60">Buat ulang kode pemulihan. Kode lama yang belum dipakai akan dibatalkan.</p>
          <input required type="password" value={recoveryPassword} onChange={(e) => setRecoveryPassword(e.target.value)} placeholder="Konfirmasi password" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2" />
          <button className="rounded-md border border-cyan-400/40 px-3 py-2 text-sm text-cyan-300">Buat recovery codes baru</button>
        </form>
        <div className="space-y-2">
          <h3 className="font-semibold">Sesi login aktif</h3>
          {securitySessions.length === 0 ? <p className="text-sm text-white/50">Tidak ada sesi aktif yang ditemukan.</p> : securitySessions.map((session) =>
            <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 p-3 text-sm">
              <div><p className="font-medium">{session.current ? 'Perangkat ini' : 'Sesi perangkat lain'}</p>
                <p className="text-xs text-white/50">Aktif terakhir: {new Date(session.lastUsedAt).toLocaleString()}</p></div>
              <button disabled={session.current} onClick={() => void revokeSession(session.id).catch((err) => setSecurityError(err instanceof Error ? err.message : 'Session revoke failed'))}
                className="rounded-md border border-red-400/40 px-3 py-2 text-red-300 disabled:opacity-40">Cabut sesi</button>
            </div>
          )}
        </div>
        {securityError && <p role="alert" className="text-sm text-red-300">{securityError}</p>}
      </div>
    </section>}
    {recoveryCodes.length > 0 && <section className="border-b border-amber-400/30 bg-amber-400/5 p-4">
      <div className="mx-auto max-w-5xl space-y-2">
        <p className="font-semibold text-amber-200">Recovery codes akun — simpan sekarang</p>
        <p className="text-xs text-white/60">Setiap kode hanya dapat dipakai sekali untuk memulihkan password. Kode tidak akan ditampilkan lagi.</p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">{recoveryCodes.map((code) => <code key={code} className="rounded bg-black/30 p-2 text-center text-sm">{code}</code>)}</div>
        <button onClick={() => setRecoveryCodes([])} className="text-xs text-cyan-300">Saya sudah menyimpannya</button>
      </div>
    </section>}
    {account.emergencyStopped ? <main className="mx-auto max-w-xl space-y-4 px-4 py-16">
      <h1 className="text-2xl font-bold text-red-300">JARVIS dihentikan sementara</h1>
      <p className="text-white/70">Sesi aktif milik akun ini dihentikan. Masukkan password untuk mengaktifkannya kembali.</p>
      <form onSubmit={(event) => void resume(event)} className="space-y-3">
        <input type="password" required value={resumePassword} onChange={(e) => setResumePassword(e.target.value)} placeholder="Password akun kreator" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
        <button className="rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950">Aktifkan kembali JARVIS</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </main> : <><CommandCenter /><BackgroundTaskPanel permissions={account.permissions} /></>}
  </div>;
}
