/**
 * Memory and time to first byte of the village map: streaming against loading everything.
 *
 *   npm run build
 *   node --require ./test/load-test-env.cjs test/performance/village-map-memory.cjs [villages]
 *
 * Seeds the test database, runs each variant in its own process (so the peak memory of one
 * cannot hide in the other), prints the results and removes the seeded rows.
 *
 * Peak memory depends on how eagerly V8 collects garbage, so each variant is also run with a
 * small heap limit: that shows whether it needs memory in proportion to the number of villages.
 */
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const dist = path.join(__dirname, '..', '..', 'dist');
const { PrismaService } = require(path.join(dist, 'database/prisma.service.js'));
const { VillageMapService, toFeature } = require(path.join(dist, 'modules/villages/village-map.service.js'));

const url = process.env.DATABASE_URL ?? '';
if (new URL(url).pathname !== '/qaryati_test') throw new Error('Use the qaryati_test database');

const connect = () => new PrismaService({ getOrThrow: () => url });
const mb = (kilobytes) => Number((kilobytes / 1024).toFixed(1));
const SMALL_HEAP_MB = 64;

/** The straightforward version: read every row, build one object, serialize it at once. */
async function buffered(prisma, governorateId) {
  const villages = await prisma.village.findMany({
    where: { governorateId, status: 'VERIFIED', latitude: { not: null }, longitude: { not: null } },
    select: {
      id: true, nameAr: true, nameEn: true, latitude: true, longitude: true, elevationMeters: true,
      status: true, governorate: { select: { id: true, nameAr: true, nameEn: true } },
    },
    orderBy: { id: 'asc' },
  });
  return [JSON.stringify({ type: 'FeatureCollection', features: villages.map(toFeature) })];
}

async function streamed(prisma, governorateId) {
  return new VillageMapService(prisma).openFeatureCollection({ governorateId }, true);
}

async function measure(variant, governorateId) {
  const prisma = connect();
  await prisma.village.findFirst({ where: { governorateId } }); // connection and client warm-up
  const baseline = process.resourceUsage().maxRSS;
  const started = performance.now();
  let firstByteMs;
  let bytes = 0;
  for await (const chunk of await (variant === 'streamed' ? streamed : buffered)(prisma, governorateId)) {
    firstByteMs ??= performance.now() - started;
    bytes += Buffer.byteLength(chunk);
  }
  const result = {
    firstByteMs: Math.round(firstByteMs),
    totalMs: Math.round(performance.now() - started),
    megabytes: mb(bytes / 1024),
    extraPeakMemoryMB: mb(process.resourceUsage().maxRSS - baseline),
  };
  await prisma.$disconnect();
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
}

async function main() {
  const total = Number(process.argv[2] ?? 50000);
  const prisma = connect();
  const governorateId = randomUUID();
  await prisma.governorate.create({ data: { id: governorateId, nameAr: `قياس ${governorateId}` } });
  try {
    for (let done = 0; done < total; done += 5000) {
      await prisma.village.createMany({
        data: Array.from({ length: Math.min(5000, total - done) }, (_, i) => ({
          nameAr: `قرية ${done + i}`, nameEn: `Village ${done + i}`, governorateId,
          latitude: 32, longitude: 35, elevationMeters: 400, status: 'VERIFIED',
        })),
      });
    }
    // Autovacuum does this in a running system; without it the planner works with stale
    // statistics right after a bulk load and sorts the remaining rows for every batch.
    await prisma.$executeRawUnsafe('ANALYZE "Village"');
    process.stdout.write(`\n### GET /villages/geojson with ${total} villages (3 runs each)\n`);
    for (const variant of ['buffered', 'streamed']) {
      for (let run = 1; run <= 3; run++) {
        const child = spawnSync(process.execPath, [__filename, '--variant', variant, governorateId], { encoding: 'utf8' });
        const line = child.stdout.split('\n').find((l) => l.startsWith('RESULT '));
        if (!line) throw new Error(child.stderr || child.stdout);
        process.stdout.write(`${variant}: ${line.slice(7)}\n`);
      }
    }
    for (const variant of ['buffered', 'streamed']) {
      const child = spawnSync(
        process.execPath,
        [`--max-old-space-size=${SMALL_HEAP_MB}`, __filename, '--variant', variant, governorateId],
        { encoding: 'utf8' },
      );
      const finished = child.stdout.includes('RESULT ');
      const reason = /heap out of memory/i.test(child.stderr) ? 'out of memory' : `exit ${child.status}`;
      process.stdout.write(`${variant} with a ${SMALL_HEAP_MB} MB heap limit: ${finished ? 'completed' : reason}\n`);
    }
  } finally {
    await prisma.village.deleteMany({ where: { governorateId } });
    await prisma.governorate.delete({ where: { id: governorateId } });
    await prisma.$disconnect();
  }
}

const run = process.argv[2] === '--variant' ? measure(process.argv[3], process.argv[4]) : main();
run.catch((error) => {
  console.error(error);
  process.exit(1);
});
