import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/config/setup-app';
import { PrismaService } from '../src/database/prisma.service';
import { VerificationStatus, VillageNameType } from '../src/generated/prisma/client';

/**
 * Arabic-aware village search on a real PostgreSQL (qaryati_test).
 * Checks the qaryati_normalize() function and the raw SQL search end to end:
 * different spellings of the same name must return the same villages.
 */
describe('Arabic village search (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const base = '/api/v1';
  const tag = randomUUID().slice(0, 8); // keeps the test data unique per run
  const governorateId = randomUUID();
  const ids = {
    hamza: randomUUID(), // stored WITH hamza and ta marbuta
    plain: randomUUID(), // stored WITHOUT hamza, with ha
    diacritics: randomUUID(), // stored with shadda and kasra
    pending: randomUUID(), // not public
    altName: randomUUID(), // matches only through a verified alternative name
  };

  const search = async (term: string) => {
    const res = await request(app.getHttpServer())
      .get(`${base}/villages`)
      .query({ search: term, governorateId, limit: 100 })
      .expect(200);
    return (res.body.data as Array<{ id: string }>).map((v) => v.id).sort();
  };

  beforeAll(async () => {
    if (
      process.env.NODE_ENV !== 'test' ||
      new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test'
    ) {
      throw new Error('Arabic search tests require qaryati_test');
    }
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    await prisma.governorate.create({ data: { id: governorateId, nameAr: `محافظة ${tag}` } });
    const village = (id: string, nameAr: string, status: VerificationStatus = VerificationStatus.VERIFIED) => ({
      id,
      nameAr,
      nameEn: `Search ${tag}`,
      governorateId,
      status,
    });
    await prisma.village.createMany({
      data: [
        village(ids.hamza, `بيت إجزا ${tag} الشرقية`),
        village(ids.plain, `بيت اجزا ${tag} الغربيه`),
        village(ids.diacritics, `بيتِ إجزّا ${tag} الوسطى`),
        village(ids.pending, `بيت إجزا ${tag} المعلقة`, VerificationStatus.PENDING),
        village(ids.altName, `قرية أخرى ${tag}`),
      ],
    });
    await prisma.villageName.create({
      data: {
        villageId: ids.altName,
        name: `خربة إجزا ${tag} القديمة`,
        type: VillageNameType.HISTORICAL,
        status: VerificationStatus.VERIFIED,
      },
    });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.$transaction(async (tx) => {
          await tx.villageName.deleteMany({ where: { villageId: { in: Object.values(ids) } } });
          await tx.village.deleteMany({ where: { id: { in: Object.values(ids) } } });
          await tx.governorate.deleteMany({ where: { id: governorateId } });
        });
      }
    } finally {
      if (app) await app.close();
    }
  }, 30000);

  it('hamza / no hamza: "إجزا" and "اجزا" return the same public villages', async () => {
    const withHamza = await search(`إجزا ${tag}`);
    const withoutHamza = await search(`اجزا ${tag}`);

    expect(withHamza).toEqual(withoutHamza);
    expect(withHamza).toEqual(
      [ids.hamza, ids.plain, ids.diacritics, ids.altName].sort(),
    );
  });

  it('ignores diacritics in the search text and in stored names', async () => {
    expect(await search(`إجزّا ${tag}`)).toEqual(await search(`اجزا ${tag}`));
  });

  it('ta marbuta and ha match each other', async () => {
    expect(await search(`${tag} الغربية`)).toEqual([ids.plain]);
    expect(await search(`${tag} الشرقيه`)).toEqual([ids.hamza]);
  });

  it('alef maqsura and ya match each other', async () => {
    expect(await search(`${tag} الوسطي`)).toEqual([ids.diacritics]);
  });

  it('never returns pending villages to visitors', async () => {
    expect(await search(`إجزا ${tag}`)).not.toContain(ids.pending);
  });

  it('treats % and _ literally', async () => {
    expect(await search(`${tag}%`)).toEqual([]);
    expect(await search(`${tag}_`)).toEqual([]);
  });
});
