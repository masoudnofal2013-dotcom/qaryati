import { Injectable } from '@nestjs/common';

import { AuditAction, Prisma } from '../../generated/prisma/client';

import { getRequestId } from '../../common/context/request-context';

export interface AuditEntry {
  actorId: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  requestId?: string;
}

const SENSITIVE_FIELDS = new Set([
  'password',
  'passwordhash',
  'accesstoken',
  'refreshtoken',
  'token',
  'authorization',
  'cookie',
  'secret',
  'jwtsecret',
]);

function toAuditJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  const json = JSON.stringify(value, (key, item) => {
    if (SENSITIVE_FIELDS.has(key.toLowerCase())) {
      return '[REDACTED]';
    }

    if (typeof item === 'bigint') {
      return item.toString();
    }

    return item;
  });

  return json === undefined ? undefined : JSON.parse(json);
}

function toAuditRow(entry: AuditEntry) {
  return {
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    before: toAuditJson(entry.before),
    after: toAuditJson(entry.after),
    requestId: entry.requestId ?? getRequestId(),
  };
}

export function writeAudit(tx: Prisma.TransactionClient, entry: AuditEntry) {
  return tx.auditLog.create({ data: toAuditRow(entry) });
}

/** One INSERT for many entries, for operations that change many records at once. */
export function writeAuditMany(tx: Prisma.TransactionClient, entries: AuditEntry[]) {
  return tx.auditLog.createMany({ data: entries.map(toAuditRow) });
}

@Injectable()
export class AuditService {
  log(tx: Prisma.TransactionClient, entry: AuditEntry) {
    return writeAudit(tx, entry);
  }
}
