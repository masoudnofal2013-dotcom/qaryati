import { UnprocessableEntityException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { AuditAction } from '../../generated/prisma/client';
import { VillageBulkService } from './village-bulk.service';

const GOV = '11111111-1111-4111-8111-111111111111';
const OTHER_GOV = '22222222-2222-4222-8222-222222222222';
const AUTHORITY = '33333333-3333-4333-8333-333333333333';
const SOURCE = '44444444-4444-4444-8444-444444444444';
const MISSING = '99999999-9999-4999-8999-999999999999';
const ACTOR = '55555555-5555-4555-8555-555555555555';

describe('VillageBulkService', () => {
  const tx = {
    village: { createManyAndReturn: jest.fn() },
    auditLog: { createMany: jest.fn() },
  };
  const prisma = {
    governorate: { findMany: jest.fn() },
    localAuthority: { findMany: jest.fn() },
    source: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new VillageBulkService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.governorate.findMany.mockResolvedValue([{ id: GOV }, { id: OTHER_GOV }]);
    prisma.localAuthority.findMany.mockResolvedValue([{ id: AUTHORITY, governorateId: GOV }]);
    prisma.source.findMany.mockResolvedValue([{ id: SOURCE }]);
    prisma.$transaction.mockImplementation((run: (client: typeof tx) => unknown) => run(tx));
    // The database may return the inserted rows in any order.
    tx.village.createManyAndReturn.mockImplementation(async ({ data }: { data: object[] }) => [...data].reverse());
    tx.auditLog.createMany.mockResolvedValue({ count: 0 });
  });

  const villages = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ nameAr: `قرية ${i}`, governorateId: GOV, historySourceId: SOURCE }));

  it('inserts the villages and their audit entries with one query each, in one transaction', async () => {
    const result = await service.createMany(villages(50), ACTOR);

    expect(result.count).toBe(50);
    expect(prisma.governorate.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.governorate.findMany).toHaveBeenCalledWith({ where: { id: { in: [GOV] } }, select: { id: true } });
    expect(prisma.source.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.village.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.createMany).toHaveBeenCalledTimes(1);
  });

  it('returns the villages in the order of the request and audits each as created by the actor', async () => {
    const result = await service.createMany(villages(3), ACTOR);

    expect(result.data.map((v) => v.nameAr)).toEqual(['قرية 0', 'قرية 1', 'قرية 2']);
    const { data } = tx.auditLog.createMany.mock.calls[0][0];
    expect(data).toHaveLength(3);
    expect(data.map((row: { entityId: string }) => row.entityId)).toEqual(result.data.map((v) => v.id));
    for (const row of data) {
      expect(row).toMatchObject({ actorId: ACTOR, action: AuditAction.CREATE, entityType: 'Village' });
    }
  });

  it('reports every bad row at once and writes nothing', async () => {
    const rows = [
      { nameAr: 'سليمة', governorateId: GOV, localAuthorityId: AUTHORITY },
      { nameAr: 'محافظة مفقودة', governorateId: MISSING },
      { nameAr: 'هيئة من محافظة ثانية', governorateId: OTHER_GOV, localAuthorityId: AUTHORITY },
      { nameAr: 'مصدر مفقود', governorateId: GOV, historySourceId: MISSING, latitude: 32 },
      { nameAr: 'هيئة مفقودة', governorateId: GOV, localAuthorityId: MISSING },
    ];

    const error = await service.createMany(rows, ACTOR).catch((e) => e);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    const body = error.getResponse();
    expect(body.message).toBe('Nothing was created: 4 of 5 villages are invalid');
    expect(body.details.map((d: { index: number; field: string }) => `${d.index}:${d.field}`)).toEqual([
      '1:governorateId', '2:localAuthorityId', '3:historySourceId', '3:latitude', '4:localAuthorityId',
    ]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
