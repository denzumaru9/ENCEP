import { randomUUID } from 'node:crypto';
import { createConnection, createServer } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';
import { BackgroundTaskService } from './background-task-service.js';

// CI supplies a migrated PostgreSQL service. Local runs without DATABASE_URL skip
// these tests rather than silently substituting mocks.
const databaseUrl = process.env.DATABASE_URL;


describe.skipIf(!databaseUrl || process.env.AICOMP_TEST_DB_ROLE_BOUNDARY !== 'true')(
  'BackgroundTaskWorker least-privilege PostgreSQL role',
  () => {
    const db = new PrismaClient();
    const creatorIds: string[] = [];

    afterEach(async () => {
      for (const creatorId of creatorIds.splice(0)) {
        await db.securityAuditLog.deleteMany({ where: { creatorId } });
        await db.creator.delete({ where: { id: creatorId } });
      }
    });

    afterAll(async () => {
      await db.$disconnect();
    });

    it('executes an allowlisted task with only the documented worker table grants', async () => {
      const creator = await db.creator.create({
        data: {
          email: `phase11-role-${randomUUID()}@integration.invalid`,
          displayName: 'Phase 11 least-privilege integration',
          passwordHash: 'integration-only-not-a-real-password',
          permissions: {
            create: [
              { resource: 'background_task', action: 'manage', granted: true },
              { resource: 'creator_context', action: 'manage', granted: true },
            ],
          },
        },
      });
      creatorIds.push(creator.id);
      const task = await db.backgroundTask.create({
        data: {
          creatorId: creator.id,
          type: 'SYSTEM_HEALTH_CHECK',
          title: 'Least-privilege worker integration',
          payload: {},
          idempotencyKey: randomUUID(),
        },
      });

      const roleName = `aicomp_worker_${randomUUID().replaceAll('-', '')}`;
      const password = randomUUID().replaceAll('-', '');
      let roleCreated = false;
      let workerDb: PrismaClient | undefined;
      try {
        // Identifiers and password contain only generated alphanumeric characters.
        await db.$executeRawUnsafe(`CREATE ROLE "${roleName}" LOGIN PASSWORD '${password}'`);
        roleCreated = true;
        const databaseName = decodeURIComponent(new URL(databaseUrl!).pathname.slice(1));
        if (!/^[a-zA-Z0-9_]+$/.test(databaseName)) {
          throw new Error('Integration database name contains unsupported characters');
        }
        await db.$executeRawUnsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO "${roleName}"`);
        await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO "${roleName}"`);
        await db.$executeRawUnsafe(`GRANT SELECT ON TABLE "BackgroundTask", "Creator", "CreatorPermission", "CreatorSafetyState", "SecurityAuditLog" TO "${roleName}"`);
        await db.$executeRawUnsafe(`GRANT UPDATE (
          "status", "attempts", "leaseVersion", "leaseOwner", "leaseExpiresAt",
          "heartbeatAt", "startedAt", "nextRunAt", "completedAt", "errorCode",
          "result", "updatedAt"
        ) ON TABLE "BackgroundTask" TO "${roleName}"`);
        await db.$executeRawUnsafe(`GRANT INSERT ON TABLE "SecurityAuditLog" TO "${roleName}"`);

        const workerUrl = new URL(databaseUrl!);
        workerUrl.username = roleName;
        workerUrl.password = password;
        workerDb = new PrismaClient({ datasourceUrl: workerUrl.toString() });
        await workerDb.$connect();

        const worker = new BackgroundTaskWorker(workerDb, 'least-privilege-worker');
        await expect(worker.runOnce()).resolves.toBe(true);

        const persisted = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
        expect(persisted.status).toBe('SUCCEEDED');
        expect(persisted.attempts).toBe(1);
        expect(persisted.leaseOwner).toBeNull();

        const audit = await db.securityAuditLog.findMany({
          where: { creatorId: creator.id, action: { in: ['background_task.claimed', 'background_task.succeeded'] } },
        });
        expect(audit).toHaveLength(2);

        const privileges = await db.$queryRaw<Array<{
          canUpdateCreator: boolean;
          canUpdateTaskOwner: boolean;
          canUpdateTaskStatus: boolean;
          canUpdateTaskPayload: boolean;
          canInsertTask: boolean;
          canDeleteTask: boolean;
          canUpdateAudit: boolean;
          canInsertAudit: boolean;
          canCreateSchema: boolean;
        }>>`
          SELECT
            has_table_privilege(${roleName}, '"Creator"', 'UPDATE') AS "canUpdateCreator",
            has_column_privilege(${roleName}, '"BackgroundTask"', 'creatorId', 'UPDATE') AS "canUpdateTaskOwner",
            has_column_privilege(${roleName}, '"BackgroundTask"', 'status', 'UPDATE') AS "canUpdateTaskStatus",
            has_column_privilege(${roleName}, '"BackgroundTask"', 'payload', 'UPDATE') AS "canUpdateTaskPayload",
            has_table_privilege(${roleName}, '"BackgroundTask"', 'INSERT') AS "canInsertTask",
            has_table_privilege(${roleName}, '"BackgroundTask"', 'DELETE') AS "canDeleteTask",
            has_table_privilege(${roleName}, '"SecurityAuditLog"', 'UPDATE') AS "canUpdateAudit",
            has_table_privilege(${roleName}, '"SecurityAuditLog"', 'INSERT') AS "canInsertAudit",
            has_schema_privilege(${roleName}, 'public', 'CREATE') AS "canCreateSchema"
        `;
        expect(privileges[0]).toEqual({
          canUpdateCreator: false,
          canUpdateTaskOwner: false,
          canUpdateTaskStatus: true,
          canUpdateTaskPayload: false,
          canInsertTask: false,
          canDeleteTask: false,
          canUpdateAudit: false,
          canInsertAudit: true,
          canCreateSchema: false,
        });
      } finally {
        await workerDb?.$disconnect();
        if (roleCreated) {
          await db.$executeRawUnsafe(`DROP OWNED BY "${roleName}"`);
          await db.$executeRawUnsafe(`DROP ROLE "${roleName}"`);
        }
      }
    });
  },
);

describe.skipIf(!databaseUrl)('BackgroundTaskWorker PostgreSQL integration', () => {
  const db = new PrismaClient();
  const creatorIds: string[] = [];

  async function createCreator() {
    const suffix = randomUUID();
    const creator = await db.creator.create({
      data: {
        email: `phase11-worker-${suffix}@integration.invalid`,
        displayName: 'Phase 11 PostgreSQL integration',
        passwordHash: 'integration-only-not-a-real-password',
        permissions: {
          create: [
            { resource: 'background_task', action: 'manage', granted: true },
            { resource: 'creator_context', action: 'manage', granted: true },
          ],
        },
      },
    });
    creatorIds.push(creator.id);
    return creator;
  }

  async function createTask(
    creatorId: string,
    overrides: Partial<{
      status: 'QUEUED' | 'RUNNING' | 'RETRY_WAIT';
      attempts: number;
      maxAttempts: number;
      leaseOwner: string | null;
      leaseExpiresAt: Date | null;
      leaseVersion: number;
      nextRunAt: Date;
    }> = {},
  ) {
    return db.backgroundTask.create({
      data: {
        creatorId,
        type: 'SYSTEM_HEALTH_CHECK',
        title: 'PostgreSQL worker integration',
        payload: {},
        idempotencyKey: randomUUID(),
        ...overrides,
      },
    });
  }

  beforeAll(async () => {
    await db.$connect();
  });

  afterEach(async () => {
    for (const creatorId of creatorIds.splice(0)) {
      await db.securityAuditLog.deleteMany({ where: { creatorId } });
      await db.creator.delete({ where: { id: creatorId } });
    }
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('recovers an expired lease in PostgreSQL and fences the stale owner', async () => {
    const creator = await createCreator();
    const now = new Date();
    const expiredAt = new Date(now.getTime() - 1_000);
    const task = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'worker-that-crashed',
      leaseExpiresAt: expiredAt,
      leaseVersion: 7,
    });

    const worker = new BackgroundTaskWorker(db, 'replacement-worker');
    await expect(worker.runOnce(now)).resolves.toBe(false);

    const recovered = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(recovered.status).toBe('RETRY_WAIT');
    expect(recovered.attempts).toBe(1);
    expect(recovered.leaseOwner).toBeNull();
    expect(recovered.leaseExpiresAt).toBeNull();
    expect(recovered.heartbeatAt).toBeNull();
    expect(recovered.leaseVersion).toBe(7);
    expect(recovered.errorCode).toBe('WORKER_LEASE_EXPIRED');
    expect(recovered.nextRunAt.getTime()).toBe(now.getTime() + 2_000);

    const staleCompletion = await db.backgroundTask.updateMany({
      where: {
        id: task.id,
        creatorId: creator.id,
        status: 'RUNNING',
        leaseOwner: 'worker-that-crashed',
        leaseVersion: 7,
        leaseExpiresAt: { gt: new Date() },
      },
      data: { status: 'SUCCEEDED' },
    });
    expect(staleCompletion.count).toBe(0);

    const audit = await db.securityAuditLog.findMany({
      where: { creatorId: creator.id, action: 'background_task.lease_expired' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.outcome).toBe('retry_scheduled');
    expect(audit[0]?.metadata).toMatchObject({
      taskId: task.id,
      leaseVersion: 7,
      attempt: 1,
      maxAttempts: 3,
    });
  });

  it('renews a live PostgreSQL lease and records its heartbeat atomically', async () => {
    const creator = await createCreator();
    const previousExpiry = new Date(Date.now() + 5_000);
    const task = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'heartbeat-worker',
      leaseExpiresAt: previousExpiry,
      leaseVersion: 3,
    });

    const worker = new BackgroundTaskWorker(db, 'heartbeat-worker');
    const renewLease = (worker as unknown as {
      renewLease: (lease: {
        id: string;
        creatorId: string;
        leaseOwner: string;
        leaseVersion: number;
        attempts: number;
        maxAttempts: number;
      }) => Promise<boolean>;
    }).renewLease;

    await expect(renewLease.call(worker, {
      id: task.id,
      creatorId: creator.id,
      leaseOwner: 'heartbeat-worker',
      leaseVersion: 3,
      attempts: 1,
      maxAttempts: 3,
    })).resolves.toBe(true);

    const renewed = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(renewed.heartbeatAt).toBeInstanceOf(Date);
    expect(renewed.leaseExpiresAt?.getTime()).toBeGreaterThan(previousExpiry.getTime());

    const audit = await db.securityAuditLog.findMany({
      where: { creatorId: creator.id, action: 'background_task.heartbeat' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.outcome).toBe('success');
    expect(audit[0]?.metadata).toMatchObject({ taskId: task.id, leaseVersion: 3 });
  });

  it('allows only one PostgreSQL worker to claim and complete a due task', async () => {
    const creator = await createCreator();
    const task = await createTask(creator.id);

    const first = new BackgroundTaskWorker(db, 'postgres-worker-a');
    const second = new BackgroundTaskWorker(db, 'postgres-worker-b');
    const outcomes = await Promise.allSettled([first.runOnce(), second.runOnce()]);

    // A serializable transaction may make the losing contender retry on its next
    // poll; regardless, the persisted state must show exactly one claim/attempt.
    const persisted = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(persisted.status).toBe('SUCCEEDED');
    expect(persisted.attempts).toBe(1);
    expect(persisted.leaseVersion).toBe(1);
    expect(persisted.leaseOwner).toBeNull();

    const claimed = await db.securityAuditLog.count({
      where: { creatorId: creator.id, action: 'background_task.claimed' },
    });
    const succeeded = await db.securityAuditLog.count({
      where: { creatorId: creator.id, action: 'background_task.succeeded' },
    });
    expect(claimed).toBe(1);
    expect(succeeded).toBe(1);
    expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);
    const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(rejected.every((outcome) => (outcome as PromiseRejectedResult).reason?.code === 'P2034')).toBe(true);
  });

  it('rejects stale fencing tokens and expired leases in PostgreSQL without heartbeat audit', async () => {
    const creator = await createCreator();
    const liveExpiry = new Date(Date.now() + 20_000);
    const staleTask = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'current-worker',
      leaseExpiresAt: liveExpiry,
      leaseVersion: 9,
    });
    const expiredAt = new Date(Date.now() - 1_000);
    const expiredTask = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'expired-worker',
      leaseExpiresAt: expiredAt,
      leaseVersion: 4,
    });

    const worker = new BackgroundTaskWorker(db, 'current-worker');
    const renewLease = (worker as unknown as {
      renewLease: (lease: {
        id: string;
        creatorId: string;
        leaseOwner: string;
        leaseVersion: number;
        attempts: number;
        maxAttempts: number;
      }) => Promise<boolean>;
    }).renewLease;

    await expect(renewLease.call(worker, {
      id: staleTask.id,
      creatorId: creator.id,
      leaseOwner: 'current-worker',
      leaseVersion: 8,
      attempts: 1,
      maxAttempts: 3,
    })).resolves.toBe(false);

    await expect(renewLease.call(worker, {
      id: expiredTask.id,
      creatorId: creator.id,
      leaseOwner: 'expired-worker',
      leaseVersion: 4,
      attempts: 1,
      maxAttempts: 3,
    })).resolves.toBe(false);

    const [stalePersisted, expiredPersisted] = await Promise.all([
      db.backgroundTask.findUniqueOrThrow({ where: { id: staleTask.id } }),
      db.backgroundTask.findUniqueOrThrow({ where: { id: expiredTask.id } }),
    ]);
    expect(stalePersisted.heartbeatAt).toBeNull();
    expect(stalePersisted.leaseExpiresAt?.getTime()).toBe(liveExpiry.getTime());
    expect(expiredPersisted.heartbeatAt).toBeNull();
    expect(expiredPersisted.leaseExpiresAt?.getTime()).toBe(expiredAt.getTime());

    const heartbeatAudits = await db.securityAuditLog.count({
      where: { creatorId: creator.id, action: 'background_task.heartbeat' },
    });
    expect(heartbeatAudits).toBe(0);
  });


  it.each(['pause', 'cancel'] as const)(
    'fences a stale worker after a running task is %s in PostgreSQL',
    async (action) => {
      const creator = await createCreator();
      const task = await createTask(creator.id, {
        status: 'RUNNING',
        attempts: 1,
        maxAttempts: 3,
        leaseOwner: 'worker-before-user-transition',
        leaseExpiresAt: new Date(Date.now() + 30_000),
        leaseVersion: 11,
      });
      const service = new BackgroundTaskService(db);

      const transitioned = action === 'pause'
        ? await service.pause(creator.id, task.id)
        : await service.cancel(creator.id, task.id);

      expect(transitioned.status).toBe(action === 'pause' ? 'PAUSED' : 'CANCELLED');
      expect(transitioned.leaseOwner).toBeNull();
      expect(transitioned.leaseExpiresAt).toBeNull();
      expect(transitioned.heartbeatAt).toBeNull();

      const staleCompletion = await db.backgroundTask.updateMany({
        where: {
          id: task.id,
          creatorId: creator.id,
          status: 'RUNNING',
          leaseOwner: 'worker-before-user-transition',
          leaseVersion: 11,
          leaseExpiresAt: { gt: new Date() },
        },
        data: { status: 'SUCCEEDED', completedAt: new Date() },
      });
      expect(staleCompletion.count).toBe(0);

      const persisted = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
      expect(persisted.status).toBe(action === 'pause' ? 'PAUSED' : 'CANCELLED');
      const audit = await db.securityAuditLog.findMany({
        where: { creatorId: creator.id, action: `background_task.${action}` },
      });
      expect(audit).toHaveLength(1);
    },
  );

  it('recovers the same Prisma worker client after a transient PostgreSQL network outage', async () => {
    const creator = await createCreator();
    const task = await createTask(creator.id);

    const upstreamUrl = new URL(databaseUrl!);
    const upstreamHost = upstreamUrl.hostname;
    const upstreamPort = Number(upstreamUrl.port || 5432);
    let databaseAvailable = false;
    const proxy = createServer((client) => {
      if (!databaseAvailable) {
        client.destroy();
        return;
      }
      const upstream = createConnection({ host: upstreamHost, port: upstreamPort });
      client.pipe(upstream);
      upstream.pipe(client);
      client.on('error', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
    });

    await new Promise<void>((resolve, reject) => {
      proxy.once('error', reject);
      proxy.listen(0, '127.0.0.1', () => resolve());
    });

    const address = proxy.address();
    if (!address || typeof address === 'string') {
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
      throw new Error('PostgreSQL outage proxy did not bind to a TCP port');
    }

    const workerUrl = new URL(databaseUrl!);
    workerUrl.hostname = '127.0.0.1';
    workerUrl.port = String(address.port);
    workerUrl.searchParams.set('connect_timeout', '2');
    const workerDb = new PrismaClient({ datasourceUrl: workerUrl.toString() });

    try {
      const worker = new BackgroundTaskWorker(workerDb, 'database-recovery-worker');
      await expect(worker.runOnce()).rejects.toMatchObject({
        name: 'PrismaClientInitializationError',
      });

      const afterOutage = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
      expect(afterOutage.status).toBe('QUEUED');
      expect(afterOutage.attempts).toBe(0);
      expect(afterOutage.leaseOwner).toBeNull();
      expect(afterOutage.leaseVersion).toBe(0);

      // Restore the network path and retry with the exact same PrismaClient instance.
      databaseAvailable = true;
      await expect(worker.runOnce()).resolves.toBe(true);

      const recoveredTask = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
      expect(recoveredTask.status).toBe('SUCCEEDED');
      expect(recoveredTask.attempts).toBe(1);
      expect(recoveredTask.leaseOwner).toBeNull();
      expect(recoveredTask.leaseVersion).toBe(1);
    } finally {
      databaseAvailable = false;
      await workerDb.$disconnect();
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });


});
