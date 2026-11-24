import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

// Development-only fixtures. Village names and population figures are fictional.
const fixtureId = (n: number) =>
  `e70f30d1-59a0-4e32-8f21-${n.toString(16).padStart(12, '0')}`;

async function main() {
  const connectionString = process.env['DATABASE_URL'];
  const password = process.env['SEED_PASSWORD'];
  if (process.env['NODE_ENV'] !== 'development' || !connectionString) {
    throw new Error('Seed requires NODE_ENV=development and DATABASE_URL.');
  }
  const host = new URL(connectionString).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new Error('Development seed is restricted to local PostgreSQL.');
  }
  if (!password || password.length < 12 || Buffer.byteLength(password) > 72) {
    throw new Error('Set SEED_PASSWORD (minimum 12 characters, maximum 72 bytes).');
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction(async (tx) => {
      const admin = await tx.user.upsert({
        where: { email: 'admin@qaryati.example' },
        update: {},
        create: { name: 'Demo Admin', email: 'admin@qaryati.example', passwordHash, role: 'ADMIN' },
      });
      const editor = await tx.user.upsert({
        where: { email: 'editor@qaryati.example' },
        update: {},
        create: { name: 'Demo Editor', email: 'editor@qaryati.example', passwordHash, role: 'EDITOR' },
      });
      const contributor = await tx.user.upsert({
        where: { email: 'contributor@qaryati.example' },
        update: {},
        create: { name: 'Demo Contributor', email: 'contributor@qaryati.example', passwordHash, role: 'CONTRIBUTOR' },
      });

      const governors = [
        { nameAr: 'نابلس', nameEn: 'Nablus' },
        { nameAr: 'قلقيلية', nameEn: 'Qalqilya' },
        { nameAr: 'طولكرم', nameEn: 'Tulkarm' },
        { nameAr: 'جنين', nameEn: 'Jenin' },
      ];
      const villages: string[] = [];
      for (const [i, names] of governors.entries()) {
        const governorate = await tx.governorate.upsert({
          where: { nameAr: names.nameAr }, update: {}, create: names,
        });
        const authorityName = `هيئة تجريبية ${i + 1}`;
        const authority = await tx.localAuthority.upsert({
          where: { governorateId_nameAr: { governorateId: governorate.id, nameAr: authorityName } },
          update: {},
          create: { nameAr: authorityName, nameEn: `Demo Authority ${i + 1}`, type: 'DEMO', governorateId: governorate.id },
        });
        for (let j = 0; j < 2; j++) {
          const n = i * 2 + j + 1;
          const village = await tx.village.upsert({
            where: { id: fixtureId(100 + n) }, update: {},
            create: {
              id: fixtureId(100 + n), nameAr: `قرية تجريبية ${n}`, nameEn: `Demo Village ${n}`,
              governorateId: governorate.id, localAuthorityId: authority.id,
              locationDescription: 'بيانات اختبار اصطناعية، ليست قرية حقيقية',
              status: j === 0 ? 'VERIFIED' : 'PENDING',
            },
          });
          villages.push(village.id);
        }
      }
      const villageId = villages[0]!;
      const sourceA = await tx.source.upsert({
        where: { id: fixtureId(200) }, update: {},
        create: { id: fixtureId(200), title: 'Demo Source A (fictional)', type: 'OTHER', year: 2020, status: 'VERIFIED' },
      });
      const sourceB = await tx.source.upsert({
        where: { id: fixtureId(201) }, update: {},
        create: { id: fixtureId(201), title: 'Demo Source B (fictional)', type: 'OTHER', year: 2020, status: 'PENDING' },
      });
      const population = [
        { sourceId: sourceA.id, population: 1000, year: 2010 },
        { sourceId: sourceA.id, population: 1250, year: 2020 },
        { sourceId: sourceB.id, population: 1300, year: 2020 },
      ];
      for (const [i, record] of population.entries()) {
        await tx.populationRecord.upsert({
          where: { villageId_year_sourceId_population: { villageId, ...record } },
          update: {},
          create: {
            villageId, ...record, submittedById: contributor.id,
            status: i === 2 ? 'PENDING' : 'VERIFIED',
            ...(i === 2 ? {} : { reviewedById: editor.id, reviewedAt: new Date() }),
          },
        });
      }
      await tx.villageName.upsert({
        where: { id: fixtureId(300) }, update: {},
        create: { id: fixtureId(300), villageId, name: 'Demo alternate name', type: 'ALTERNATIVE', sourceId: sourceA.id },
      });
      await tx.nearbyPlace.upsert({
        where: { id: fixtureId(301) }, update: {},
        create: { id: fixtureId(301), villageId, relatedVillageId: villages[1]!, nameAr: 'قرية تجريبية 2', nameEn: 'Demo Village 2', type: 'VILLAGE', distanceKm: 2 },
      });
      await tx.historicalEvent.upsert({
        where: { id: fixtureId(302) }, update: {},
        create: { id: fixtureId(302), villageId, sourceId: sourceA.id, title: 'Demo historical event', description: 'Fictional fixture for testing only', year: 1990 },
      });
      await tx.landmark.upsert({
        where: { id: fixtureId(303) }, update: {},
        create: { id: fixtureId(303), villageId, name: 'Demo spring', type: 'SPRING' },
      });
      await tx.heritageItem.upsert({
        where: { id: fixtureId(304) }, update: {},
        create: { id: fixtureId(304), villageId, name: 'Demo traditional craft', type: 'CRAFT' },
      });
      await tx.economicActivity.upsert({
        where: { id: fixtureId(305) }, update: {},
        create: { id: fixtureId(305), villageId, name: 'Demo crop', type: 'CROP' },
      });
      await tx.publicFacility.upsert({
        where: { id: fixtureId(306) }, update: {},
        create: { id: fixtureId(306), villageId, name: 'Demo school', type: 'SCHOOL' },
      });
      // Audit entries will be generated by the real audit service, not invented here.
      console.log(`Prepared demo users: ${admin.email}, ${editor.email}, ${contributor.email}`);
    }, { timeout: 30000 });
    console.log('Seed completed. Existing records were not overwritten.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
