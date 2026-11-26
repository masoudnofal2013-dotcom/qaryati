import { AuditAction, Prisma } from '../../generated/prisma/client';

// TODO: switch to the shared AuditService once it supports running inside a transaction.
export function writeAudit(
  tx: Prisma.TransactionClient,
  entry: {
    actorId: string;
    action: AuditAction;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
  },
) {
  return tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: entry.before ? toJson(entry.before) : undefined,
      after: entry.after ? toJson(entry.after) : undefined,
    },
  });
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
