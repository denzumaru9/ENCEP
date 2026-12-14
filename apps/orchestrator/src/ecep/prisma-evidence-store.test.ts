import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { EvidenceRegistry, type EvidenceRecord } from './evidence-registry.js';
import { PrismaEvidenceStore } from './prisma-evidence-store.js';

interface FakeDatabase {
  evidenceRows: Array<Record<string, unknown>>;
  gateRows: Array<Record<string, unknown>>;
}

function createFakePrisma(database: FakeDatabase): PrismaClient {
  const client = {
    evidenceRecord: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (database.evidenceRows.some((row) => row.id === data.id)) {
          throw new Error('Unique constraint failed on EvidenceRecord.id');
        }
        const row = { ...data };
        database.evidenceRows.push(row);
        return row;
      },
      findMany: async ({ where, orderBy }: {
        where?: Record<string, unknown>;
        orderBy?: Array<Record<string, 'asc' | 'desc'>> | Record<string, 'asc' | 'desc'>;
      } = {}) => {
        let rows = [...database.evidenceRows];
        if (where) rows = rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value));
        if (Array.isArray(orderBy)) {
          rows.sort((a, b) => {
            for (const order of orderBy) {
              const [key, direction] = Object.entries(order)[0] ?? [];
              if (!key) continue;
              const left = a[key] instanceof Date ? (a[key] as Date).getTime() : String(a[key]);
              const right = b[key] instanceof Date ? (b[key] as Date).getTime() : String(b[key]);
              if (left < right) return direction === 'asc' ? -1 : 1;
              if (left > right) return direction === 'asc' ? 1 : -1;
            }
            return 0;
          });
        }
        return rows;
      },
    },
    qualityGateResult: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 'gate-' + (database.gateRows.length + 1), ...data };
        database.gateRows.push(row);
        return row;
      },
      findMany: async ({ where, orderBy }: {
        where?: Record<string, unknown>;
        orderBy?: Record<string, 'asc' | 'desc'>;
      } = {}) => {
        let rows = database.gateRows.filter((row) =>
          !where || Object.entries(where).every(([key, value]) => row[key] === value));
        if (orderBy?.evaluatedAt) {
          rows = [...rows].sort((a, b) => {
            const left = (a.evaluatedAt as Date).getTime();
            const right = (b.evaluatedAt as Date).getTime();
            return orderBy.evaluatedAt === 'desc' ? right - left : left - right;
          });
        }
        return rows;
      },
    },
  };
  return client as unknown as PrismaClient;
}

const commitSha = 'c'.repeat(40);
const record: EvidenceRecord = {
  id: 'persistent-test',
  kind: 'test',
  outcome: 'passed',
  commitSha,
  source: 'vitest',
  observedAt: '2026-12-14T11:00:00.000Z',
  summary: 'Persistent evidence adapter test',
};

describe('PrismaEvidenceStore', () => {
  it('retains evidence and gate results when a new store instance is created', async () => {
    const database: FakeDatabase = { evidenceRows: [], gateRows: [] };
    const firstProcessStore = new PrismaEvidenceStore(createFakePrisma(database));
    await firstProcessStore.append(record);

    const restartedProcessStore = new PrismaEvidenceStore(createFakePrisma(database));
    expect(await restartedProcessStore.list()).toEqual([record]);

    const registry = new EvidenceRegistry(restartedProcessStore);
    const result = await registry.evaluate(
      { id: 'persistent-gate', name: 'Persistent gate', requiredKinds: ['test'] },
      commitSha,
      '2026-12-14T12:00:00.000Z',
    );
    expect(result.status).toBe('passed');

    const afterRestart = new EvidenceRegistry(new PrismaEvidenceStore(createFakePrisma(database)));
    expect(await afterRestart.listGateResults('persistent-gate', commitSha)).toEqual([result]);
  });

  it('delegates duplicate evidence protection to the database unique key', async () => {
    const database: FakeDatabase = { evidenceRows: [], gateRows: [] };
    const store = new PrismaEvidenceStore(createFakePrisma(database));
    await store.append(record);
    await expect(store.append(record)).rejects.toThrow(/Unique constraint/);
  });
});
