'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { API_URL, getAccessToken } from '@/lib/auth-client';

type BackgroundTask = {
  id: string;
  title: string;
  type: string;
  status: string;
  runAt: string;
  nextRunAt: string;
  createdAt: string;
  attempts: number;
  maxAttempts: number;
  errorCode: string | null;
};

type Summary = {
  total: number;
  active: number;
  terminal: number;
  byStatus: Record<string, number>;
};

const statusLabels: Record<string, string> = {
  QUEUED: 'Menunggu',
  RUNNING: 'Berjalan',
  RETRY_WAIT: 'Menunggu percobaan ulang',
  PAUSED: 'Dijeda',
  SUCCEEDED: 'Selesai',
  FAILED: 'Gagal',
  CANCELLED: 'Dibatalkan',
  WAITING_FOR_APPROVAL: 'Menunggu persetujuan',
};

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : '—';
}

export function BackgroundTaskPanel({ permissions }: { permissions: string[] }) {
  const canRead = permissions.includes('background_task:read') && permissions.includes('creator_context:read');
  const canManage = permissions.includes('background_task:manage') && permissions.includes('creator_context:manage');
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [title, setTitle] = useState('Pemeriksaan kesehatan sistem');
  const [runAt, setRunAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const api = useCallback(async (path: string, method = 'GET', body?: unknown, extraHeaders: Record<string, string> = {}) => {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${getAccessToken()}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...extraHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? 'Permintaan background task gagal');
    return result;
  }, []);

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError('');
    try {
      const [list, totals] = await Promise.all([
        api('/creator/background-tasks?limit=20'),
        api('/creator/background-tasks/summary'),
      ]);
      setTasks(list.tasks ?? []);
      setSummary(totals.summary ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat background tasks');
    } finally {
      setLoading(false);
    }
  }, [api, canRead]);

  useEffect(() => { void load(); }, [load]);

  const createTask = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage || !title.trim()) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const scheduledAt = runAt ? new Date(runAt).toISOString() : undefined;
      await api('/creator/background-tasks', 'POST', {
        type: 'SYSTEM_HEALTH_CHECK',
        title: title.trim(),
        ...(scheduledAt ? { runAt: scheduledAt } : {}),
      }, { 'Idempotency-Key': crypto.randomUUID() });
      setNotice('Tugas pemeriksaan dibuat. Worker akan menjalankannya saat waktunya tiba.');
      setRunAt('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat background task');
    } finally {
      setLoading(false);
    }
  };

  const controlTask = async (task: BackgroundTask, action: 'pause' | 'resume' | 'cancel') => {
    if (!canManage) return;
    if (action === 'cancel' && !window.confirm('Batalkan tugas ini?')) return;
    setBusyTask(task.id);
    setError('');
    setNotice('');
    try {
      await api(`/creator/background-tasks/${encodeURIComponent(task.id)}/${action}`, 'POST', {});
      setNotice(action === 'cancel' ? 'Tugas dibatalkan.' : action === 'pause' ? 'Tugas dijeda.' : 'Tugas dilanjutkan.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kontrol tugas gagal');
    } finally {
      setBusyTask(null);
    }
  };

  if (!canRead) return null;

  return (
    <section className="mx-auto my-6 w-full max-w-7xl px-4">
      <details className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035]">
        <summary className="cursor-pointer list-none px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">Phase 11 · Business Automation</p>
              <h2 className="mt-1 text-lg font-semibold">Tugas latar belakang</h2>
              <p className="mt-1 text-sm text-white/50">Buat dan kendalikan tugas yang tetap tersimpan saat dashboard ditutup.</p>
            </div>
            <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/70">
              {summary ? `${summary.active} aktif · ${summary.total} total` : 'Lihat tugas'}
            </span>
          </div>
        </summary>
        <div className="space-y-5 border-t border-white/10 p-5">
          {summary && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ['Total', summary.total],
                ['Aktif', summary.active],
                ['Selesai', summary.byStatus.SUCCEEDED ?? 0],
                ['Gagal', summary.byStatus.FAILED ?? 0],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="text-xs text-white/50">{label}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
                </div>
              ))}
            </div>
          )}

          {canManage && (
            <form onSubmit={(event) => void createTask(event)} className="grid gap-3 rounded-xl border border-white/10 bg-black/20 p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <label className="space-y-1 text-sm">
                <span className="text-white/70">Nama tugas</span>
                <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required
                  className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5" />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-white/70">Jadwalkan (opsional)</span>
                <input type="datetime-local" value={runAt} onChange={(event) => setRunAt(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5" />
              </label>
              <button disabled={loading || !title.trim()} className="rounded-lg bg-cyan-500 px-4 py-2.5 font-semibold text-slate-950 disabled:opacity-50">
                Buat pemeriksaan
              </button>
              <p className="text-xs text-white/45 md:col-span-3">
                Versi ini hanya menjalankan pemeriksaan database read-only. Menekan tombol Buat merupakan persetujuan untuk menjalankan tugas tersebut; belum ada tindakan eksternal atau perubahan data bisnis.
              </p>
            </form>
          )}

          {error && <p role="alert" className="rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
          {notice && <p role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}

          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">Riwayat tugas</h3>
            <button onClick={() => void load()} disabled={loading} className="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-50">
              {loading ? 'Memuat…' : 'Muat ulang'}
            </button>
          </div>
          {tasks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/15 p-5 text-center text-sm text-white/50">Belum ada tugas latar belakang.</p>
          ) : (
            <div className="space-y-2">
              {tasks.map((task) => (
                <article key={task.id} className="flex flex-col gap-3 rounded-xl border border-white/10 bg-black/15 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-medium">{task.title}</h4>
                      <span className="rounded-full border border-white/15 px-2 py-0.5 text-xs text-white/70">{statusLabels[task.status] ?? task.status}</span>
                    </div>
                    <p className="mt-1 text-xs text-white/50">Jadwal: {dateLabel(task.runAt)} · Percobaan: {task.attempts}/{task.maxAttempts}</p>
                    {task.errorCode && <p className="mt-1 text-xs text-amber-300">Kode status: {task.errorCode}</p>}
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-2">
                      {['QUEUED', 'RETRY_WAIT', 'RUNNING'].includes(task.status) && (
                        <button disabled={busyTask === task.id} onClick={() => void controlTask(task, 'pause')}
                          className="rounded-lg border border-white/15 px-3 py-2 text-xs disabled:opacity-50">Jeda</button>
                      )}
                      {task.status === 'PAUSED' && (
                        <button disabled={busyTask === task.id} onClick={() => void controlTask(task, 'resume')}
                          className="rounded-lg border border-cyan-400/40 px-3 py-2 text-xs text-cyan-200 disabled:opacity-50">Lanjutkan</button>
                      )}
                      {!['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(task.status) && (
                        <button disabled={busyTask === task.id} onClick={() => void controlTask(task, 'cancel')}
                          className="rounded-lg border border-red-400/30 px-3 py-2 text-xs text-red-200 disabled:opacity-50">Batalkan</button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
