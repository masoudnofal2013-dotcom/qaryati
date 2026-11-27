-- Fills the LOCAL dev database with many landmarks so load tests show the real query cost.
-- Never run against a shared or production database.
-- Run (cmd): docker compose exec -T postgres psql -U qaryati -d qaryati < k6\perf-seed.sql
--
-- Targets the first VERIFIED villages (up to 5) by "nameAr" — the same ones k6 reads through the
-- public API (GET /villages?limit=5&sortBy=nameAr), so IDs are never hard-coded.
-- Safe to re-run: earlier generated rows are removed first.

DELETE FROM "Landmark" WHERE name LIKE 'Perf landmark %' OR name LIKE 'k6 landmark %';

WITH targets AS (
  SELECT id FROM "Village" WHERE status = 'VERIFIED' ORDER BY "nameAr" ASC LIMIT 5
)
INSERT INTO "Landmark" (id, "villageId", name, type, description, status, "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  t.id,
  'Perf landmark ' || g,
  (ARRAY['ARCHAEOLOGICAL','TRADITIONAL_BUILDING','SPRING','RELIGIOUS','VIEWPOINT','OTHER'])[1 + g % 6]::"LandmarkType",
  'Generated for load testing',
  (ARRAY['VERIFIED','PENDING'])[1 + g % 2]::"VerificationStatus",
  now() - (g || ' minutes')::interval,
  now()
FROM targets t
CROSS JOIN generate_series(1, 40000) AS g;

ANALYZE "Landmark";
SELECT count(*) AS total_landmarks FROM "Landmark";
