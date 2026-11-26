-- Fills the LOCAL dev database with many landmarks so load tests show real query cost.
-- Never run against a shared or production database.
-- Run: docker compose exec -T postgres psql -U qaryati -d qaryati < k6\perf-seed.sql
INSERT INTO "Landmark" (id, "villageId", name, type, description, status, "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  v.id,
  'Perf landmark ' || g,
  (ARRAY['ARCHAEOLOGICAL','TRADITIONAL_BUILDING','SPRING','RELIGIOUS','VIEWPOINT','OTHER'])[1 + g % 6]::"LandmarkType",
  'Generated for load testing',
  (ARRAY['VERIFIED','PENDING'])[1 + g % 2]::"VerificationStatus",
  now() - (g || ' minutes')::interval,
  now()
FROM "Village" v
CROSS JOIN generate_series(1, 40000) AS g
-- only the 5 villages that the k6 scripts use → 200,000 rows
WHERE v.id IN (
  'e70f30d1-59a0-4e32-8f21-000000000065',
  'e70f30d1-59a0-4e32-8f21-000000000066',
  'e70f30d1-59a0-4e32-8f21-000000000067',
  'e70f30d1-59a0-4e32-8f21-000000000068',
  'e70f30d1-59a0-4e32-8f21-000000000069'
);

ANALYZE "Landmark";
SELECT count(*) AS total_landmarks FROM "Landmark";
