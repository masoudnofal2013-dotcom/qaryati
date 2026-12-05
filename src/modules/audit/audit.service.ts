import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { AuditAction, Prisma } from '../../generated/prisma/client';

import { getRequestId } from '../../common/context/request-context';
import { recordChange } from '../../common/events/committed-changes';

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

/** Tells whoever listens for committed changes; published only if the transaction commits. */
function announce(auditId: string, entry: AuditEntry) {
  const { actorId, action, entityType, entityId, before, after } = entry;
  recordChange({ auditId, actorId, action, entityType, entityId, before, after });
}

export async function writeAudit(tx: Prisma.TransactionClient, entry: AuditEntry) {
  const row = await tx.auditLog.create({ data: toAuditRow(entry) });
  announce(row?.id, entry);
  return row;
}

/** One INSERT for many entries, for operations that change many records at once. */
export async function writeAuditMany(tx: Prisma.TransactionClient, entries: AuditEntry[]) {
  const rows = entries.map((entry) => ({ id: randomUUID(), ...toAuditRow(entry) }));
  const result = await tx.auditLog.createMany({ data: rows });
  entries.forEach((entry, i) => announce(rows[i].id, entry));
  return result;
}

@Injectable()
export class AuditService {
  log(tx: Prisma.TransactionClient, entry: AuditEntry) {
    return writeAudit(tx, entry);
  }
}
