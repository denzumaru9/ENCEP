'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { API_URL, getAccessToken } from '@/lib/auth-client';

type Tab = 'profile' | 'goals' | 'constraints' | 'preferences' | 'memories' | 'context';
type Goal = { id: string; title: string; desiredOutcome: string | null; priority: string; status: string; targetDate: string | null };
type Profile = { vision: string | null; mission: string | null; preferredLanguage: string; timezone: string; costPosture: string; autonomyPreference: string };

const emptyProfile: Profile = {
  vision: '', mission: '', preferredLanguage: 'id', timezone: 'Asia/Jakarta',
  costPosture: 'FREE_FIRST', autonomyPreference: 'CREATOR_APPROVAL',
};

export function CreatorIntelligencePanel() {
  const [tab, setTab] = useState<Tab>('profile');
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [constraints, setConstraints] = useState<Array<{ id: string; category: string; value: unknown; provenance: string; active: boolean }>>([]);
  const [preferences, setPreferences] = useState<Array<{ id: string; key: string; value: unknown; provenance: string; pinned: boolean }>>([]);
  const [memories, setMemories] = useState<Array<{ id: string; category: string; content: string; provenance: string; pinned: boolean }>>([]);
  const [context, setContext] = useState<unknown>(null);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalOutcome, setGoalOutcome] = useState('');
  const [goalPriority, setGoalPriority] = useState('MEDIUM');
  const [constraintCategory, setConstraintCategory] = useState('BUDGET');
  const [constraintValue, setConstraintValue] = useState('');
  const [preferenceKey, setPreferenceKey] = useState('');
  const [preferenceValue, setPreferenceValue] = useState('');
  const [memoryCategory, setMemoryCategory] = useState('WORK_STYLE');
  const [memoryContent, setMemoryContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const api = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${getAccessToken()}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? 'Creator context request failed');
    return result;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, g, c, pref, mem] = await Promise.all([
        api('/creator/profile'), api('/creator/goals'), api('/creator/constraints'),
        api('/creator/preferences'), api('/creator/memories'),
      ]);
      setProfile({ ...emptyProfile, ...(p.profile ?? {}) });
      setGoals(g.goals ?? []);
      setConstraints(c.constraints ?? []);
      setPreferences(pref.preferences ?? []);
      setMemories(mem.memories ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat Creator Intelligence');
    } finally { setLoading(false); }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setLoading(true); setError(''); setNotice('');
    try { await action(); setNotice(success); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Permintaan gagal'); }
    finally { setLoading(false); }
  };

  const saveProfile = (event: FormEvent) => {
    event.preventDefault();
    void run(() => api('/creator/profile', 'PUT', profile), 'Profil kreator disimpan.');
  };
  const addGoal = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api('/creator/goals', 'POST', { title: goalTitle, desiredOutcome: goalOutcome, priority: goalPriority });
      setGoalTitle(''); setGoalOutcome('');
    }, 'Tujuan baru ditambahkan.');
  };
  const addConstraint = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api('/creator/constraints', 'POST', { category: constraintCategory, value: constraintValue, provenance: 'EXPLICIT' });
      setConstraintValue('');
    }, 'Batasan disimpan.');
  };
  const addPreference = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api('/creator/preferences', 'POST', { key: preferenceKey, value: preferenceValue, provenance: 'EXPLICIT', pinned: true });
      setPreferenceKey(''); setPreferenceValue('');
    }, 'Preferensi disimpan.');
  };
  const addMemory = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api('/creator/memories', 'POST', { category: memoryCategory, content: memoryContent, provenance: 'EXPLICIT', pinned: true });
      setMemoryContent('');
    }, 'Memori disimpan.');
  };

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'profile', label: 'Visi' }, { id: 'goals', label: 'Tujuan' },
    { id: 'constraints', label: 'Batasan' }, { id: 'preferences', label: 'Preferensi' },
    { id: 'memories', label: 'Memori' }, { id: 'context', label: 'Ringkasan AI' },
  ];
  const field = 'w-full rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-sm text-white placeholder:text-white/35';
  const button = 'rounded-lg bg-cyan-400 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50';

  return <section className="mx-auto my-6 max-w-6xl rounded-2xl border border-cyan-400/20 bg-slate-900/70 p-4 shadow-xl md:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">Phase 4</p><h2 className="mt-1 text-xl font-bold text-white">Creator Intelligence & Goal Engine</h2><p className="mt-1 text-sm text-white/55">Visi, tujuan, batasan, dan preferensi yang menjadi konteks kerja AIComp.</p></div>
      <button type="button" onClick={() => void load()} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80">Muat ulang</button>
    </div>
    <div className="mt-4 flex gap-2 overflow-x-auto border-b border-white/10 pb-2">
      {tabs.map((item) => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm ${tab === item.id ? 'bg-cyan-400/15 text-cyan-200' : 'text-white/55'}`}>{item.label}</button>)}
    </div>
    {error && <p role="alert" className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-3 text-sm text-emerald-200">{notice}</p>}
    {loading && <p className="mt-3 text-xs text-white/45">Memproses…</p>}

    {tab === 'profile' && <form onSubmit={saveProfile} className="mt-4 grid gap-3 md:grid-cols-2">
      <label className="space-y-1 text-sm text-white/70 md:col-span-2">Visi kreator<textarea className={field} rows={3} value={profile.vision ?? ''} onChange={(e) => setProfile({ ...profile, vision: e.target.value })} placeholder="Perusahaan seperti apa yang ingin dibangun?" /></label>
      <label className="space-y-1 text-sm text-white/70 md:col-span-2">Misi<textarea className={field} rows={2} value={profile.mission ?? ''} onChange={(e) => setProfile({ ...profile, mission: e.target.value })} placeholder="Apa dampak atau hasil utama yang ingin dicapai?" /></label>
      <label className="space-y-1 text-sm text-white/70">Bahasa<input className={field} value={profile.preferredLanguage} onChange={(e) => setProfile({ ...profile, preferredLanguage: e.target.value })} /></label>
      <label className="space-y-1 text-sm text-white/70">Zona waktu<input className={field} value={profile.timezone} onChange={(e) => setProfile({ ...profile, timezone: e.target.value })} /></label>
      <label className="space-y-1 text-sm text-white/70">Preferensi biaya<select className={field} value={profile.costPosture} onChange={(e) => setProfile({ ...profile, costPosture: e.target.value })}><option value="FREE_FIRST">Gratis terlebih dahulu</option><option value="LOW_COST">Biaya rendah</option><option value="FLEXIBLE">Fleksibel (tetap perlu persetujuan)</option></select></label>
      <label className="space-y-1 text-sm text-white/70">Tingkat otonomi<select className={field} value={profile.autonomyPreference} onChange={(e) => setProfile({ ...profile, autonomyPreference: e.target.value })}><option value="CREATOR_APPROVAL">Persetujuan kreator</option><option value="BOUNDED_AUTONOMY">Otonomi terbatas sesuai izin</option></select></label>
      <div className="md:col-span-2"><button className={button} disabled={loading}>Simpan visi dan profil</button></div>
    </form>}

    {tab === 'goals' && <div className="mt-4 space-y-4">
      <form onSubmit={addGoal} className="grid gap-2 rounded-xl border border-white/10 p-3 md:grid-cols-4">
        <input required className={field} value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} placeholder="Nama tujuan" />
        <input className={field} value={goalOutcome} onChange={(e) => setGoalOutcome(e.target.value)} placeholder="Hasil terukur yang diinginkan" />
        <select className={field} value={goalPriority} onChange={(e) => setGoalPriority(e.target.value)}><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option><option>LOW</option></select>
        <button className={button} disabled={loading}>Tambah tujuan</button>
      </form>
      <div className="space-y-2">{goals.length === 0 ? <p className="text-sm text-white/45">Belum ada tujuan tersimpan.</p> : goals.map((goal) => <article key={goal.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3">
        <div><p className="font-medium text-white">{goal.title}</p><p className="text-xs text-white/50">{goal.desiredOutcome || 'Belum ada hasil terukur'} · {goal.priority} · {goal.status}</p></div>
        <div className="flex gap-2"><button type="button" onClick={() => void run(() => api(`/creator/goals/${goal.id}`, 'PATCH', { status: goal.status === 'PAUSED' ? 'ACTIVE' : 'PAUSED' }), 'Status tujuan diperbarui.')} className="rounded-md border border-white/15 px-2 py-1 text-xs">{goal.status === 'PAUSED' ? 'Aktifkan' : 'Jeda'}</button><button type="button" onClick={() => void run(() => api(`/creator/goals/${goal.id}`, 'DELETE'), 'Tujuan dihapus.')} className="rounded-md border border-red-400/30 px-2 py-1 text-xs text-red-200">Hapus</button></div>
      </article>)}</div>
    </div>}

    {tab === 'constraints' && <div className="mt-4 space-y-3">
      <form onSubmit={addConstraint} className="grid gap-2 md:grid-cols-3"><select className={field} value={constraintCategory} onChange={(e) => setConstraintCategory(e.target.value)}><option>BUDGET</option><option>TIME</option><option>RESOURCE</option><option>PROHIBITED_ACTION</option><option>APPROVAL_REQUIRED</option><option>DOMAIN</option></select><input required className={field} value={constraintValue} onChange={(e) => setConstraintValue(e.target.value)} placeholder="Nilai atau keterangan batasan" /><button className={button} disabled={loading}>Simpan batasan</button></form>
      {constraints.map((item) => <div key={item.id} className="rounded-lg border border-white/10 p-3 text-sm"><b>{item.category}</b><p className="text-white/65">{String(item.value)}</p><p className="text-xs text-white/40">{item.provenance} · {item.active ? 'Aktif' : 'Nonaktif'}</p></div>)}
    </div>}

    {tab === 'preferences' && <div className="mt-4 space-y-3">
      <form onSubmit={addPreference} className="grid gap-2 md:grid-cols-3"><input required className={field} value={preferenceKey} onChange={(e) => setPreferenceKey(e.target.value)} placeholder="Kunci preferensi (contoh: response_style)" /><input required className={field} value={preferenceValue} onChange={(e) => setPreferenceValue(e.target.value)} placeholder="Nilai preferensi" /><button className={button} disabled={loading}>Simpan preferensi</button></form>
      {preferences.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 p-3 text-sm"><div><b>{item.key}</b><p className="text-white/60">{String(item.value)}</p></div><button type="button" onClick={() => void run(() => api(`/creator/preferences/${item.id}`, 'DELETE'), 'Preferensi dihapus.')} className="text-xs text-red-200">Hapus</button></div>)}
    </div>}

    {tab === 'memories' && <div className="mt-4 space-y-3">
      <form onSubmit={addMemory} className="space-y-2 rounded-xl border border-white/10 p-3"><select className={field} value={memoryCategory} onChange={(e) => setMemoryCategory(e.target.value)}><option>WORK_STYLE</option><option>BUSINESS_CONTEXT</option><option>LONG_TERM_GOAL</option><option>IMPORTANT_PREFERENCE</option><option>OTHER</option></select><textarea required className={field} rows={3} value={memoryContent} onChange={(e) => setMemoryContent(e.target.value)} placeholder="Catatan yang ingin AIComp ingat (jangan masukkan password, token, atau rahasia)." /><button className={button} disabled={loading}>Simpan memori</button></form>
      {memories.map((item) => <div key={item.id} className="flex items-start justify-between gap-3 rounded-lg border border-white/10 p-3 text-sm"><div><b>{item.category}</b><p className="text-white/65">{item.content}</p><p className="text-xs text-white/40">{item.provenance} · {item.pinned ? 'Disematkan' : 'Tidak disematkan'}</p></div><button type="button" onClick={() => void run(() => api(`/creator/memories/${item.id}`, 'DELETE'), 'Memori diarsipkan.')} className="text-xs text-red-200">Arsipkan</button></div>)}
    </div>}

    {tab === 'context' && <div className="mt-4 space-y-3">
      <button type="button" className={button} disabled={loading} onClick={() => void run(async () => setContext((await api('/creator/context')).context), 'Snapshot konteks diperbarui.')}>Bangun snapshot konteks</button>
      <p className="text-xs text-white/45">Snapshot hanya berisi konteks kreator yang terbatas dan tidak memberikan izin eksekusi.</p>
      {context !== null && <pre className="max-h-96 overflow-auto rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-cyan-100">{JSON.stringify(context, null, 2)}</pre>}
    </div>}
  </section>;
}
