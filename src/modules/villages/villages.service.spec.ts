import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PUBLIC_NEARBY_WHERE,
  PUBLIC_OPTIONAL_SOURCE_WHERE,
  PUBLIC_VILLAGE_WHERE,
} from '../../common/public-content-filters';
import { AuditAction, Prisma, VerificationStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { GeocodingService } from '../geography/geocoding/geocoding.service';
import { ExternalServiceError } from '../geography/geocoding/geocoding.types';
import { UpdateVillageDto } from './dto/update-village.dto';
import { VillagesService } from './villages.service';

const GOV_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_GOV_ID = '22222222-2222-4222-8222-222222222222';
const AUTH_ID = '33333333-3333-4333-8333-333333333333';
const VILLAGE_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '55555555-5555-4555-8555-555555555555';
const NAME_ID = '66666666-6666-4666-8666-666666666666';
const UPDATED_AT = new Date('2026-11-26T10:00:00.000Z');

const villageFields = {
  id: VILLAGE_ID,
  nameAr: 'بيتين',
  nameEn: 'Beitin',
  nameOrigin: null,
  governorateId: GOV_ID,
  localAuthorityId: null,
  latitude: null,
  longitude: null,
  elevationMeters: null,
  areaKm2: null,
  locationDescription: null,
  historicalOverview: null,
  historySourceId: null,
  status: VerificationStatus.PENDING,
  createdAt: UPDATED_AT,
  updatedAt: UPDATED_AT,
};

describe('VillagesService', () => {
  let service: VillagesService;

  const prisma = {
    village: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    villageName: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    governorate: { findUnique: jest.fn() },
    localAuthority: { findUnique: jest.fn() },
    source: { findUnique: jest.fn() },
    auditLog: { create: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };
  const geocoding = { geocode: jest.fn() };

  const baseQuery = { page: 1, limit: 20, sortBy: 'nameAr' as const, order: 'asc' as const };

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((arg: unknown) =>
      Array.isArray(arg) ? Promise.all(arg) : (arg as (tx: typeof prisma) => unknown)(prisma),
    );
    prisma.governorate.findUnique.mockResolvedValue({ id: GOV_ID });

    const moduleRef = await Test.createTestingModule({
      providers: [
        VillagesService,
        { provide: PrismaService, useValue: prisma },
        { provide: GeocodingService, useValue: geocoding },
      ],
    }).compile();
    service = moduleRef.get(VillagesService);
  });

  describe('findAll', () => {
    it('uses the ORM when there is no search text', async () => {
      prisma.village.findMany.mockResolvedValue([]);
      prisma.village.count.mockResolvedValue(0);

      await service.findAll(baseQuery);

      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.village.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });

    it('uses raw SQL for search and keeps the SQL order', async () => {
      prisma.$queryRaw.mockResolvedValue([
        { id: 'b', total: 2 },
        { id: 'a', total: 2 },
      ]);
      prisma.village.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

      const result = await service.findAll({ ...baseQuery, search: 'بيتين' });

      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(result.data.map((v) => v.id)).toEqual(['b', 'a']);
      expect(result.meta.total).toBe(2);
    });
  });

  describe('create', () => {
    const dto = { nameAr: 'بيتين', governorateId: GOV_ID };

    it('creates the village and writes an audit entry', async () => {
      prisma.village.create.mockResolvedValue({ id: VILLAGE_ID });
      await service.create(dto, USER_ID);
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.CREATE, entityType: 'Village' }),
      });
    });

    it('rejects a local authority from another governorate', async () => {
      prisma.localAuthority.findUnique.mockResolvedValue({ governorateId: OTHER_GOV_ID });
      await expect(
        service.create({ ...dto, localAuthorityId: AUTH_ID }, USER_ID),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('rejects latitude without longitude', async () => {
      await expect(service.create({ ...dto, latitude: 31.9 }, USER_ID)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects an unknown governorate', async () => {
      prisma.governorate.findUnique.mockResolvedValue(null);
      await expect(service.create(dto, USER_ID)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    it('returns 409 when the village still has related records', async () => {
      prisma.village.findUnique.mockResolvedValue(villageFields);
      prisma.village.delete.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('FK', { code: 'P2003', clientVersion: 'test' }),
      );
      await expect(service.remove(VILLAGE_ID, USER_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.village.delete).toHaveBeenCalledWith({
        where: { id: VILLAGE_ID, updatedAt: UPDATED_AT },
      });
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });
  });

  describe('geocode', () => {
    const village = {
      ...villageFields,
      governorate: { nameAr: 'رام الله والبيرة', nameEn: 'Ramallah and al-Bireh' },
    };

    it('stores the coordinates returned by the provider', async () => {
      prisma.village.findUnique.mockResolvedValue(village);
      geocoding.geocode.mockResolvedValue({
        latitude: 31.92,
        longitude: 35.24,
        displayName: 'Beitin',
        provider: 'nominatim',
      });
      prisma.village.update.mockImplementation(async ({ data }) => ({ ...village, ...data }));

      const result = await service.geocode(VILLAGE_ID, false, USER_ID);

      expect(geocoding.geocode).toHaveBeenCalledWith('Beitin, Ramallah and al-Bireh');
      expect(result.village.latitude).toBe(31.92);
      expect(prisma.village.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: VILLAGE_ID, updatedAt: UPDATED_AT },
          data: {
            latitude: 31.92,
            longitude: 35.24,
            status: VerificationStatus.PENDING,
            updatedAt: expect.any(Date),
          },
        }),
      );
      expect(result.village.updatedAt.getTime()).toBeGreaterThan(UPDATED_AT.getTime());
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: AuditAction.UPDATE,
          before: expect.objectContaining({ nameAr: village.nameAr, latitude: null }),
          after: expect.objectContaining({
            nameAr: village.nameAr,
            latitude: 31.92,
            longitude: 35.24,
            geocodedFrom: 'Beitin',
          }),
        }),
      });
    });

    it('falls back to the village name alone when "name, governorate" is not found', async () => {
      prisma.village.findUnique.mockResolvedValue(village);
      geocoding.geocode
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ latitude: 32.27, longitude: 35.19, displayName: 'x', provider: 'nominatim' });
      prisma.village.update.mockImplementation(async ({ data }) => ({ ...village, ...data }));

      await service.geocode(VILLAGE_ID, false, USER_ID);

      expect(geocoding.geocode).toHaveBeenNthCalledWith(1, 'Beitin, Ramallah and al-Bireh');
      expect(geocoding.geocode).toHaveBeenNthCalledWith(2, 'Beitin');
    });

    it('rejects a geocoding write when the village has changed', async () => {
      prisma.village.findUnique.mockResolvedValue(village);
      geocoding.geocode.mockResolvedValue({
        latitude: 31.92, longitude: 35.24, displayName: 'Beitin', provider: 'nominatim',
      });
      prisma.village.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Stale village', {
          code: 'P2025', clientVersion: 'test',
        }),
      );
      await expect(service.geocode(VILLAGE_ID, false, USER_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('returns 404 after trying every query form', async () => {
      prisma.village.findUnique.mockResolvedValue(village);
      geocoding.geocode.mockResolvedValue(null);
      await expect(service.geocode(VILLAGE_ID, false, USER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(geocoding.geocode).toHaveBeenCalledTimes(3);
    });

    it('returns 503 when the external provider is down', async () => {
      prisma.village.findUnique.mockResolvedValue(village);
      geocoding.geocode.mockRejectedValue(new ExternalServiceError('down'));
      await expect(service.geocode(VILLAGE_ID, false, USER_ID)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(prisma.village.update).not.toHaveBeenCalled();
    });

    it('does not overwrite existing coordinates unless asked', async () => {
      prisma.village.findUnique.mockResolvedValue({ ...village, latitude: 1, longitude: 1 });
      await expect(service.geocode(VILLAGE_ID, false, USER_ID)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(geocoding.geocode).not.toHaveBeenCalled();
    });
  });

  describe('addName', () => {
    it('rejects a duplicate name of the same type', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.villageName.findFirst.mockResolvedValue({ id: 'existing' });
      await expect(
        service.addName(VILLAGE_ID, { name: 'Bethaven', type: 'HISTORICAL' }, USER_ID),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('editing sends verified content back to review', () => {
    const verified = {
      ...villageFields,
      status: VerificationStatus.VERIFIED,
    };

    it('update sets the village back to PENDING and audits the change', async () => {
      prisma.village.findUnique.mockResolvedValue(verified);
      prisma.village.update.mockImplementation(async ({ data }) => ({ ...verified, ...data }));

      await service.update(VILLAGE_ID, { nameEn: 'Baytin' }, USER_ID);

      expect(prisma.village.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: VILLAGE_ID, updatedAt: UPDATED_AT },
          data: { nameEn: 'Baytin', status: VerificationStatus.PENDING, updatedAt: expect.any(Date) },
        }),
      );
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: AuditAction.UPDATE,
          before: expect.objectContaining({ status: 'VERIFIED' }),
          after: expect.objectContaining({ status: 'PENDING' }),
        }),
      });
    });

    it('rejects a stale update without writing an audit entry', async () => {
      prisma.village.findUnique.mockResolvedValue(verified);
      prisma.village.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Stale village', {
          code: 'P2025', clientVersion: 'test',
        }),
      );
      await expect(service.update(VILLAGE_ID, { nameEn: 'Baytin' }, USER_ID))
        .rejects.toBeInstanceOf(ConflictException);
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('a client cannot keep the village verified by sending status in the body', async () => {
      prisma.village.findUnique.mockResolvedValue(verified);
      prisma.village.update.mockImplementation(async ({ data }) => ({ ...verified, ...data }));

      await service.update(
        VILLAGE_ID,
        { nameEn: 'Baytin', status: 'VERIFIED' } as unknown as UpdateVillageDto,
        USER_ID,
      );

      expect(prisma.village.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: VerificationStatus.PENDING }),
        }),
      );
    });

    it('geocoding a verified village also sets it back to PENDING', async () => {
      prisma.village.findUnique.mockResolvedValue({
        ...verified,
        governorate: { nameAr: 'نابلس', nameEn: 'Nablus' },
      });
      geocoding.geocode.mockResolvedValue({
        latitude: 32.2758,
        longitude: 35.1952,
        displayName: 'Sebastia',
        provider: 'nominatim',
      });
      prisma.village.update.mockImplementation(async ({ data }) => ({ ...verified, ...data }));

      await service.geocode(VILLAGE_ID, false, USER_ID);

      expect(prisma.village.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: VILLAGE_ID, updatedAt: UPDATED_AT },
          data: {
            latitude: 32.2758,
            longitude: 35.1952,
            status: VerificationStatus.PENDING,
            updatedAt: expect.any(Date),
          },
        }),
      );
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          before: expect.objectContaining({ status: 'VERIFIED' }),
          after: expect.objectContaining({ status: 'PENDING', geocodedFrom: 'Sebastia' }),
        }),
      });
    });
  });

  describe('review', () => {
    beforeEach(() => {
      prisma.auditLog.findFirst.mockResolvedValue(null);
    });

    it('verifies a pending village inside a transaction and audits it', async () => {
      prisma.village.findUnique.mockResolvedValue(villageFields);
      prisma.village.updateMany.mockResolvedValue({ count: 1 });
      prisma.village.findUniqueOrThrow.mockImplementation(async () => ({
        ...villageFields,
        ...prisma.village.updateMany.mock.calls[0][0].data,
      }));

      const result = await service.review(VILLAGE_ID, VerificationStatus.VERIFIED, USER_ID, {});

      expect(result.status).toBe('VERIFIED');
      expect(prisma.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      expect(prisma.village.updateMany).toHaveBeenCalledWith({
        where: {
          id: VILLAGE_ID,
          updatedAt: UPDATED_AT,
          AND: [{ status: VerificationStatus.PENDING }],
        },
        data: { status: VerificationStatus.VERIFIED, updatedAt: expect.any(Date) },
      });
      expect(result.updatedAt.getTime()).toBeGreaterThan(UPDATED_AT.getTime());
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.VERIFY, entityType: 'Village' }),
      });
    });

    it('returns 404 for an unknown village', async () => {
      prisma.village.findUnique.mockResolvedValue(null);
      await expect(
        service.review(VILLAGE_ID, VerificationStatus.REJECTED, USER_ID, { note: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('a name can only be reviewed through its own village', async () => {
      prisma.villageName.findFirst.mockResolvedValue(null);

      await expect(
        service.reviewName(VILLAGE_ID, NAME_ID, VerificationStatus.VERIFIED, USER_ID, {}),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.villageName.findFirst).toHaveBeenCalledWith({
        where: { id: NAME_ID, villageId: VILLAGE_ID },
      });
      expect(prisma.villageName.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a pending name with the reason in the audit log', async () => {
      prisma.villageName.findFirst.mockResolvedValue({ id: NAME_ID, status: 'PENDING' });
      prisma.villageName.updateMany.mockResolvedValue({ count: 1 });
      prisma.villageName.findUniqueOrThrow.mockResolvedValue({ id: NAME_ID, status: 'REJECTED' });

      await service.reviewName(VILLAGE_ID, NAME_ID, VerificationStatus.REJECTED, USER_ID, {
        note: 'no source for this name',
      });

      expect(prisma.villageName.updateMany).toHaveBeenCalledWith({
        where: { id: NAME_ID, villageId: VILLAGE_ID, status: VerificationStatus.PENDING },
        data: { status: VerificationStatus.REJECTED },
      });
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: AuditAction.REJECT,
          entityType: 'VillageName',
          entityId: NAME_ID,
          after: expect.objectContaining({ reviewNote: 'no source for this name' }),
        }),
      });
    });
  });

  describe('visitors only see verified content', () => {
    /** Rebuilds the SQL that was sent through $queryRaw`...` so the test can read it. */
    function lastRawSql() {
      const [strings, ...values] = prisma.$queryRaw.mock.calls.at(-1) as [
        TemplateStringsArray,
        ...unknown[],
      ];
      return Prisma.sql(strings, ...values);
    }

    it('raw SQL search only matches verified alternative names with a verified (or no) source', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.findAll({ ...baseQuery, search: 'Bethaven' }, true);

      const query = lastRawSql();
      expect(query.sql).toContain(`n."status" = 'VERIFIED'`);
      expect(query.sql).toContain(`n."sourceId" IS NULL`);
      expect(query.sql).toContain(`ns."status" = 'VERIFIED'`);
      // The village itself must be verified, with a verified history source if it has one.
      expect(query.sql).toContain(`v."status" = ?::"VerificationStatus"`);
      expect(query.sql).toContain(`hs."status" = 'VERIFIED'`);
      expect(query.values).toContain('VERIFIED');
      // The term is sent as a parameter; the % wildcards are added in SQL after normalization.
      expect(query.values).toContain('Bethaven');
    });

    it('Arabic-aware search: 3+ letters use qaryati_normalize on every name source (indexed path)', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.findAll({ ...baseQuery, search: 'بيت إجزا' }, true);

      const query = lastRawSql();
      expect(query.sql).toContain('qaryati_normalize(?)');
      expect(query.sql).toContain('qaryati_normalize(v."nameAr") LIKE term.pattern');
      expect(query.sql).toContain('qaryati_normalize(v."nameEn") LIKE term.pattern');
      expect(query.sql).toContain('qaryati_normalize(n."name") LIKE term.pattern');
      expect(query.sql).toContain('UNION');
    });

    it('1-2 letter terms keep the plain ILIKE query (a trigram index cannot help them)', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.findAll({ ...baseQuery, search: 'بي' }, true);

      const query = lastRawSql();
      expect(query.sql).not.toContain('qaryati_normalize(v."nameAr")');
      expect(query.sql).toContain('v."nameAr" ILIKE term.raw_pattern');
      // Public filters still apply on the short-term path.
      expect(query.sql).toContain(`n."status" = 'VERIFIED'`);
    });

    it('escapes % and _ so they are matched literally', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.findAll({ ...baseQuery, search: '100%_x' }, true);

      expect(lastRawSql().values).toContain('100\\%\\_x');
    });

    it('a visitor asking for status=PENDING still gets VERIFIED villages only', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.findAll({ ...baseQuery, search: 'بيتين', status: 'PENDING' }, true);

      const query = lastRawSql();
      expect(query.values).toContain('VERIFIED');
      expect(query.values).not.toContain('PENDING');
    });

    it('the villages loaded after the raw search are filtered again with the public rule', async () => {
      prisma.$queryRaw.mockResolvedValue([{ id: VILLAGE_ID, total: 1 }]);
      prisma.village.findMany.mockResolvedValue([]);

      const result = await service.findAll({ ...baseQuery, search: 'بيتين' }, true);

      expect(prisma.village.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: [VILLAGE_ID] }, ...PUBLIC_VILLAGE_WHERE },
        }),
      );
      expect(result.data).toEqual([]);
    });

    it('editors search every name, including pending ones', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.findAll({ ...baseQuery, search: 'Bethaven' }, false);

      const query = lastRawSql();
      expect(query.sql).not.toContain(`n."status" = 'VERIFIED'`);
      expect(query.sql).not.toContain(`hs."status"`);
    });

    it('the list without search applies the public village filter', async () => {
      prisma.village.findMany.mockResolvedValue([]);
      prisma.village.count.mockResolvedValue(0);

      await service.findAll({ ...baseQuery, status: 'PENDING' }, true);

      const { where } = prisma.village.findMany.mock.calls[0][0];
      expect(where).toMatchObject(PUBLIC_VILLAGE_WHERE);
      expect(prisma.village.count).toHaveBeenCalledWith({ where });
    });

    it('village details for a visitor hide unverified names and nearby places', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });

      await service.findOne(VILLAGE_ID, true);

      const args = prisma.village.findUnique.mock.calls[0][0];
      expect(args.where).toEqual({ id: VILLAGE_ID, ...PUBLIC_VILLAGE_WHERE });
      expect(args.include.names.where).toEqual(PUBLIC_OPTIONAL_SOURCE_WHERE);
      expect(args.include.nearbyPlaces.where).toEqual(PUBLIC_NEARBY_WHERE);
    });

    it('listing names of a non-public village returns 404 to a visitor', async () => {
      prisma.village.findUnique.mockResolvedValue(null);

      await expect(service.listNames(VILLAGE_ID, true)).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.village.findUnique).toHaveBeenCalledWith({
        where: { id: VILLAGE_ID, ...PUBLIC_VILLAGE_WHERE },
      });
      expect(prisma.villageName.findMany).not.toHaveBeenCalled();
    });

    it('a visitor only gets the verified names of a public village', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.villageName.findMany.mockResolvedValue([]);

      await service.listNames(VILLAGE_ID, true);

      expect(prisma.villageName.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            villageId: VILLAGE_ID,
            ...PUBLIC_OPTIONAL_SOURCE_WHERE,
          }),
        }),
      );
    });
  });
});
