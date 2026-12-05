-- Performance dataset for village search and public caching (Member 3).
-- Generates 20,000 villages, 40,000 alternative names and ~21,000 population records, with realistic Arabic spelling
-- variants (hamza forms, ta marbuta / ha, alef maqsura / ya, diacritics).
-- Re-runnable: it first deletes rows it created earlier (nameEn LIKE 'Perf %').
-- Requires the demo seed (governorates) to exist.

BEGIN;

DELETE FROM "PopulationRecord" WHERE "villageId" IN (SELECT "id" FROM "Village" WHERE "nameEn" LIKE 'Perf %');
DELETE FROM "VillageName" WHERE "villageId" IN (SELECT "id" FROM "Village" WHERE "nameEn" LIKE 'Perf %');
DELETE FROM "Village" WHERE "nameEn" LIKE 'Perf %';

-- Name parts. Some words are deliberately written with hamza / ta marbuta / alef maqsura,
-- so the same name can appear in several spellings across villages and alternative names.
CREATE TEMP TABLE perf_prefix(p text, pe text) ON COMMIT DROP;
INSERT INTO perf_prefix VALUES
 ('بيت','Beit'),('دير','Deir'),('كفر','Kafr'),('عين','Ein'),('خربة','Khirbet'),
 ('تل','Tell'),('برقة','Burqa'),('عرابة','Arraba'),('سيلة','Silat'),('قراوة','Qarawat'),
 ('أم','Umm'),('عزبة','Izbat'),('جورة','Jorat'),('وادي','Wadi'),('رأس','Ras');

CREATE TEMP TABLE perf_root(r text, re text) ON COMMIT DROP;
INSERT INTO perf_root VALUES
 ('إجزا','Ijza'),('لحم','Lahm'),('دبوان','Dibwan'),('عنان','Anan'),('السّاحور','Sahour'),
 ('الطّيبة','Tayba'),('المزرعة','Mazraa'),('الشّرقية','Sharqiya'),('الغربية','Gharbiya'),('إمّرين','Immarin'),
 ('أبو فلاح','Abu Falah'),('الرّام','Ram'),('ياسوف','Yasuf'),('سبسطية','Sebastia'),('عقربا','Aqraba'),
 ('بورين','Burin'),('عصيرة','Asira'),('جيوس','Jayyus'),('حجّة','Hajja'),('دورا','Dura'),
 ('يطّا','Yatta'),('السّموع','Samu'),('ترقوميا','Tarqumiya'),('إذنا','Idhna'),('نحالين','Nahalin'),
 ('حوسان','Husan'),('بتّير','Battir'),('الولجة','Walaja'),('عرطاس','Artas'),('مرّاح رباح','Marah Rabah'),
 ('سنجل','Sinjil'),('ترمسعيّا','Turmus Ayya'),('المغيّر','Mughayyir'),('دوما','Duma'),('قصرة','Qusra'),
 ('عورتا','Awarta'),('روجيب','Rujeib'),('عراق بورين','Iraq Burin'),('تلّ الصّافي','Tell Safi'),('مادما','Madama'),
 ('الجانية','Janiya'),('رمّون','Rammun'),('الطّيرة','Tira'),('كوبر','Kobar'),('النّبي صالح','Nabi Salih'),
 ('عين يبرود','Ein Yabrud'),('سلواد','Silwad'),('المزرعة القبلية','Mazraa Qibliya'),('عابود','Abud'),('دير نظام','Deir Nidham');

-- 20,000 villages: every combination prefix x root x 27 numbered copies, spread over all governorates.
WITH g AS (
  SELECT "id", row_number() OVER (ORDER BY "id") - 1 AS gi, count(*) OVER () AS gc FROM "Governorate"
),
combos AS (
  SELECT p, pe, r, re, n,
         row_number() OVER (ORDER BY n, p, r) - 1 AS k
  FROM perf_prefix, perf_root, generate_series(1, 27) AS n
)
INSERT INTO "Village" ("id", "nameAr", "nameEn", "governorateId", "status", "createdAt", "updatedAt")
SELECT gen_random_uuid(),
       -- some copies drop the hamza / use ha instead of ta marbuta, like real data entry
       CASE WHEN n % 3 = 0 THEN translate(p || ' ' || r || ' ' || n, 'أإآة', 'اااه') ELSE p || ' ' || r || ' ' || n END,
       'Perf ' || pe || ' ' || re || ' ' || n,
       g."id",
       -- (k + n) alternates per copy, so every name has both VERIFIED and PENDING villages
       CASE WHEN (k + n) % 2 = 0 THEN 'VERIFIED' ELSE 'PENDING' END::"VerificationStatus",
       now() - (k || ' minutes')::interval,
       now()
FROM combos
JOIN g ON g.gi = combos.k % g.gc
WHERE k < 20000;

-- 2 alternative names per village: a historical name and an alternative spelling.
INSERT INTO "VillageName" ("id", "villageId", "name", "type", "status", "createdAt", "updatedAt")
SELECT gen_random_uuid(), v."id",
       CASE WHEN t = 1 THEN 'خربة ' || split_part(v."nameAr", ' ', 2) || ' القديمة'
            ELSE translate(v."nameAr", 'اهي', 'أةى') END,
       CASE WHEN t = 1 THEN 'HISTORICAL' ELSE 'ALTERNATIVE' END::"VillageNameType",
       CASE WHEN t = 1 OR v."status" = 'VERIFIED' THEN 'VERIFIED' ELSE 'PENDING' END::"VerificationStatus",
       now(), now()
FROM "Village" v, generate_series(1, 2) AS t
WHERE v."nameEn" LIKE 'Perf %';

-- Population: one verified source, census records for 2007 and 2017 for every verified village,
-- and a second, different 2017 value for 1 village in 10 (a source conflict).
INSERT INTO "Source" ("id", "title", "type", "status", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'Perf census', 'OFFICIAL_STATISTICS', 'VERIFIED', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "Source" WHERE "title" = 'Perf census');

INSERT INTO "PopulationRecord"
  ("id", "villageId", "sourceId", "population", "year", "status", "submittedById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), v."id", s."id",
       1000 + (abs(hashtext(v."id"::text)) % 9000) + (y - 2007) * 25,
       y, 'VERIFIED'::"VerificationStatus", u."id", now(), now()
FROM "Village" v
CROSS JOIN (SELECT "id" FROM "Source" WHERE "title" = 'Perf census' LIMIT 1) s
CROSS JOIN (SELECT "id" FROM "User" ORDER BY "createdAt" LIMIT 1) u
CROSS JOIN (VALUES (2007), (2017)) AS years(y)
WHERE v."nameEn" LIKE 'Perf %' AND v."status" = 'VERIFIED'
UNION ALL
SELECT gen_random_uuid(), v."id", s."id",
       1000 + (abs(hashtext(v."id"::text)) % 9000) + 300,
       2017, 'VERIFIED'::"VerificationStatus", u."id", now(), now()
FROM "Village" v
CROSS JOIN (SELECT "id" FROM "Source" WHERE "title" = 'Perf census' LIMIT 1) s
CROSS JOIN (SELECT "id" FROM "User" ORDER BY "createdAt" LIMIT 1) u
WHERE v."nameEn" LIKE 'Perf %' AND v."status" = 'VERIFIED' AND abs(hashtext(v."id"::text)) % 10 = 0;

COMMIT;

ANALYZE "PopulationRecord";
ANALYZE "Village";
ANALYZE "VillageName";

SELECT
  (SELECT count(*) FROM "Village" WHERE "nameEn" LIKE 'Perf %') AS perf_villages,
  (SELECT count(*) FROM "VillageName" n JOIN "Village" v ON v."id" = n."villageId" WHERE v."nameEn" LIKE 'Perf %') AS perf_names,
  (SELECT count(*) FROM "PopulationRecord" p JOIN "Village" v ON v."id" = p."villageId" WHERE v."nameEn" LIKE 'Perf %') AS perf_population_records;
