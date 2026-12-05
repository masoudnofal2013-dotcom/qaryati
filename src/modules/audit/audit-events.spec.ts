import { collectChanges, Change } from '../../common/events/committed-changes';
import { AuditAction, Prisma } from '../../generated/prisma/client';
import { AuditEntry, writeAudit, writeAuditMany } from './audit.service';

const entry: AuditEntry = {
  actorId: 'actor', action: AuditAction.UPDATE, entityType: 'Village', entityId: 'village',
  before: { passwordHash: 'old-secret', nested: { Authorization: 'old-token' } },
  after: { nameEn: 'Village', nested: [{ JWTSecret: 'secret', token: 'token' }] },
};

function fixture() {
  const auditLog = {
    create: jest.fn(async (_args: unknown) => ({ id: 'audit-1' })),
    createMany: jest.fn(async (_args: unknown) => ({ count: 2 })),
  };
  return { auditLog, tx: { auditLog } as unknown as Prisma.TransactionClient };
}

describe('Audit event redaction', () => {
  it('sends only the redacted snapshots used for a single audit row', async () => {
    const { tx, auditLog } = fixture();
    const changes: Change[] = [];
    await collectChanges(changes, () => writeAudit(tx, entry));
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      auditId: 'audit-1',
      before: { passwordHash: '[REDACTED]', nested: { Authorization: '[REDACTED]' } },
      after: { nameEn: 'Village', nested: [{ JWTSecret: '[REDACTED]', token: '[REDACTED]' }] },
    });
    expect(auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      before: changes[0].before, after: changes[0].after,
    }) });
    expect(entry.before).toEqual({ passwordHash: 'old-secret', nested: { Authorization: 'old-token' } });
  });

  it('redacts every bulk audit event and keeps the correct audit IDs', async () => {
    const { tx, auditLog } = fixture();
    const changes: Change[] = [];
    await collectChanges(changes, () => writeAuditMany(tx, [entry, { ...entry, entityId: 'other' }]));
    expect(changes).toHaveLength(2);
    expect(changes.map(c => c.entityId)).toEqual(['village', 'other']);
    expect(changes[0].auditId).not.toBe(changes[1].auditId);
    for (const change of changes) {
      expect(change.before).toMatchObject({ passwordHash: '[REDACTED]' });
      expect(change.after).toMatchObject({ nested: [{ JWTSecret: '[REDACTED]', token: '[REDACTED]' }] });
    }
    expect(auditLog.createMany).toHaveBeenCalledWith({ data: changes.map(c => expect.objectContaining({
      id: c.auditId, before: c.before, after: c.after,
    })) });
  });

  it('does not record an event when inserting an audit row fails', async () => {
    const { tx, auditLog } = fixture();
    auditLog.create.mockRejectedValueOnce(new Error('insert failed'));
    const changes: Change[] = [];
    await expect(collectChanges(changes, () => writeAudit(tx, entry))).rejects.toThrow('insert failed');
    expect(changes).toEqual([]);
  });
});
