import type { PrismaClient } from '@prisma/client';
import type { ToolApproval, ToolApprovalVerifier } from './tool-registry.js';

/**
 * Atomically consumes a persisted approval. A successful verification is
 * single-use, bound to the authenticated owner and exact workspace/tool scope.
 */
export class PrismaToolApprovalVerifier implements ToolApprovalVerifier {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async verify(approval: ToolApproval, expectedScope: string, subjectId: string): Promise<boolean> {
    if (!approval.id.trim() || !expectedScope.trim() || !subjectId.trim()) return false;
    const now = this.clock();
    if (!Number.isFinite(approval.expiresAt.getTime()) || approval.expiresAt.getTime() <= now.getTime()) {
      return false;
    }
    const consumed = await this.prisma.toolExecutionApproval.updateMany({
      where: {
        id: approval.id,
        ownerIdentityId: subjectId,
        scope: expectedScope,
        expiresAt: { gt: now },
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
    return consumed.count === 1;
  }
}
