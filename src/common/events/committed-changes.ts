import { AsyncLocalStorage } from 'node:async_hooks';

import type { AuditAction } from '../../generated/prisma/client';

/** Emitted once per transaction, only after it has committed. */
export const CHANGES_COMMITTED = 'changes.committed';

/** One audited change to a record. */
export interface Change {
  /** Id of the audit entry written with the change. */
  auditId: string;
  actorId: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

export interface ChangesCommittedEvent {
  changes: Change[];
}

const collector = new AsyncLocalStorage<Change[]>();

/** Runs a transaction callback and collects the changes recorded inside it into `changes`. */
export function collectChanges<T>(changes: Change[], run: () => T): T {
  return collector.run(changes, run);
}

/** Called by the audit writer. Does nothing outside a collecting transaction. */
export function recordChange(change: Change): void {
  collector.getStore()?.push(change);
}
