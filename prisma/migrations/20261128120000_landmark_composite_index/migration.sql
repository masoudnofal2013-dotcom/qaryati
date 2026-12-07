-- Landmark list: WHERE "villageId" = ? AND status = ? ORDER BY name LIMIT n
-- The composite index serves it in index order (no filter step, no sort step).
-- Its leading column is "villageId", so it also covers every query that the old
-- single-column index served; keeping both would only add write cost.
-- Evidence and before/after numbers: docs/performance-report.md

-- DropIndex
DROP INDEX "Landmark_villageId_idx";

-- CreateIndex
CREATE INDEX "Landmark_villageId_status_name_idx" ON "Landmark"("villageId", "status", "name");
