import type { AgentEvent } from '@encep/shared';
import type { AgentEventCallback } from '../adapters/adapter.js';
import { AGENT_CONFIGS, AGENT_ROLE_MAP, generateEventId, generateRunId } from '@encep/shared';

export interface MockExecutionSummary {
  runId: string;
  selectedAgents: string[];
  simulatedSteps: number;
  disclaimer: string;
}

const STOP_WORDS = new Set([
  'yang', 'dan', 'atau', 'untuk', 'dengan', 'dari', 'pada', 'dalam', 'buat',
  'tolong', 'saya', 'kami', 'kita', 'the', 'and', 'for', 'with', 'from',
  'this', 'that', 'your', 'you', 'please', 'complete', 'lengkap', 'build',
]);

function words(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9+#.-]{2,}/g)?.filter((word) => !STOP_WORDS.has(word)) ?? [];
}

/**
 * Deterministic, local-only workflow simulator. It does not call an AI service,
 * execute tools, edit files, or claim that simulated work is a real deliverable.
 */
export class SmartMockEngine {
  selectSpecialists(prompt: string, targetAgent?: string, limit = 4): string[] {
    // Keep the public limit predictable for zero, negative, fractional, or
    // non-finite inputs before using it in routing and Array.slice().
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 4;
    const available = AGENT_CONFIGS.filter((agent) => agent.id !== 'cea');
    if (targetAgent && targetAgent !== 'cea') {
      const selected = available.find((agent) => agent.id === targetAgent);
      if (selected) return [selected.id, ...(selected.id === 'qa-tester' ? [] : ['qa-tester'])].slice(0, safeLimit);
    }

    const promptWords = new Set(words(prompt));
    const specialistHints: Array<{ pattern: RegExp; ids: string[] }> = [
      { pattern: /keamanan|security|vulnerability|kerentanan|penetration|owasp/i, ids: ['security-engineer', 'code-review-engineer'] },
      { pattern: /beban|load test|stress test|performa|performance|throughput/i, ids: ['load-tester', 'sre-engineer'] },
      { pattern: /database|basis data|postgres|sql|prisma|query/i, ids: ['dba-engineer', 'backend-engineer'] },
      { pattern: /frontend|antarmuka|tampilan|\bui\b|\bux\b|desain|design/i, ids: ['frontend-engineer', 'ux-designer'] },
      { pattern: /backend|\bapi\b|server|endpoint/i, ids: ['backend-engineer', 'infra-engineer'] },
      { pattern: /android|mobile|ios|aplikasi mobile/i, ids: ['app-developer', 'ux-designer'] },
      { pattern: /otomatis|automation|e2e|end.to.end|pengujian|testing|test/i, ids: ['automation-qa-tester', 'qa-tester'] },
      { pattern: /website|web app|toko online|e.commerce|aplikasi|platform/i, ids: ['technical-architect', 'frontend-engineer', 'backend-engineer'] },
      { pattern: /cloud|infrastruktur|infrastructure|deploy|deployment|ci.cd/i, ids: ['infra-engineer', 'devops-engineer', 'sre-engineer'] },
    ];
    const hintedIds = new Set(specialistHints.filter((hint) => hint.pattern.test(prompt)).flatMap((hint) => hint.ids));
    const scored = available.map((agent) => {
      const searchable = [
        agent.name,
        agent.role,
        ...agent.capabilities.domains,
        ...(agent.capabilities.languages ?? []),
        ...(agent.capabilities.frameworks ?? []),
        ...agent.core_responsibilities,
      ].join(' ');
      const score = words(searchable).reduce((total, word) => total + (promptWords.has(word) ? 1 : 0), 0);
      return { id: agent.id, score: score + (hintedIds.has(agent.id) ? 10 : 0) };
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

    const broadTask = /website|web app|aplikasi|application|platform|sistem|system|project|proyek|build|buat|develop|kembangkan|audit|test|pengujian|server|database|\\bapi\\b|code|kode/i.test(prompt);
    const chosen = [...hintedIds].slice(0, Math.max(1, safeLimit - 1));
    for (const item of scored) {
      if (chosen.length >= Math.max(1, safeLimit - 1)) break;
      if (item.score > 0 && !chosen.includes(item.id)) chosen.push(item.id);
    }
    if (broadTask && chosen.length < 2) chosen.push('technical-architect', 'backend-engineer');
    if (!chosen.includes('qa-tester')) chosen.push('qa-tester');
    return [...new Set(chosen)].slice(0, safeLimit);
  }

  async execute(
    prompt: string,
    sessionId: string,
    onEvent: AgentEventCallback,
    targetAgent?: string,
  ): Promise<MockExecutionSummary> {
    const runId = generateRunId();
    const selectedAgents = this.selectSpecialists(prompt, targetAgent);
    let seq = 0;

    const emit = async (agentId: string, stream: AgentEvent['stream'], data: AgentEvent['data']) => {
      const event: AgentEvent = {
        id: generateEventId(),
        agentId,
        runId,
        seq: ++seq,
        stream,
        timestamp: Date.now(),
        data,
        sessionKey: sessionId,
      };
      await onEvent(event);
    };

    await emit('cea', 'lifecycle', { phase: 'thinking' });
    await emit('cea', 'assistant', {
      text: `**[SIMULASI MOCK] Analisis instruksi**\n\nPermintaan: ${prompt}\n\nSaya akan mengoordinasikan ${selectedAgents.length} spesialis: ${selectedAgents.join(', ')}. Semua aktivitas berikut adalah simulasi lokal; tidak ada AI eksternal yang dipanggil dan tidak ada file yang dibuat atau diubah.`,
    });

    for (const agentId of selectedAgents) {
      const meta = AGENT_ROLE_MAP.get(agentId);
      const label = meta?.name ?? agentId;
      const collaborationId = `mock-${runId}-${agentId}`;

      await emit(agentId, 'lifecycle', { phase: 'start' });
      await emit('cea', 'collaboration', {
        phase: 'start',
        collaborationId,
        type: 'parallel',
        topic: `Simulasi tugas: ${label}`,
        participants: ['cea', agentId],
      });
      await emit(agentId, 'assistant', {
        text: `**${label} — simulasi analisis**\n\nSaya menerima instruksi dan meninjau aspek pekerjaan sesuai spesialisasi ${meta?.role ?? 'spesialis'}.`,
      });
      await emit(agentId, 'tool', { tool: 'mock.analysis', phase: 'start' });
      await emit(agentId, 'tool', { tool: 'mock.analysis', phase: 'end' });
      await emit(agentId, 'assistant', {
        text: `Hasil simulasi ${label}: ruang lingkup telah ditinjau, dependensi utama telah diidentifikasi, dan rekomendasi awal disiapkan untuk CEA. Ini bukan hasil implementasi atau pengujian nyata.`,
      });
      await emit(agentId, 'lifecycle', { phase: 'end' });
      await emit('cea', 'collaboration', { phase: 'end', collaborationId, participants: ['cea', agentId] });
    }

    await emit('cea', 'assistant', {
      text: `## Laporan CEA — Simulasi selesai\n\n- **Status:** Simulasi selesai\n- **Spesialis yang dilibatkan:** ${selectedAgents.join(', ')}\n- **Langkah simulasi:** ${selectedAgents.length}\n- **Hasil:** Alur analisis dan koordinasi berhasil disimulasikan.\n- **Batasan:** Mock belum menjalankan kode, mengakses internet, membuat/mengubah file, atau memverifikasi aplikasi.\n\nUntuk menghasilkan deliverable nyata, sistem memerlukan execution tools yang terisolasi dan pemeriksaan QA nyata.`,
    });
    await emit('cea', 'lifecycle', { phase: 'end' });

    return {
      runId,
      selectedAgents,
      simulatedSteps: selectedAgents.length,
      disclaimer: 'Simulasi lokal saja; tidak ada panggilan AI atau eksekusi tools.',
    };
  }
}
