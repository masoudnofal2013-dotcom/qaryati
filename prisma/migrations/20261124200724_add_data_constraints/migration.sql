BEGIN;

-- Population validation
ALTER TABLE "PopulationRecord"
ADD CONSTRAINT "population_positive"
CHECK ("population" > 0);

ALTER TABLE "PopulationRecord"
ADD CONSTRAINT "population_year_valid"
CHECK ("year" > 0);

-- Village geography validation
ALTER TABLE "Village"
ADD CONSTRAINT "village_latitude_valid"
CHECK ("latitude" BETWEEN -90 AND 90);

ALTER TABLE "Village"
ADD CONSTRAINT "village_longitude_valid"
CHECK ("longitude" BETWEEN -180 AND 180);

ALTER TABLE "Village"
ADD CONSTRAINT "village_area_positive"
CHECK ("areaKm2" > 0);

-- Nearby places validation
ALTER TABLE "NearbyPlace"
ADD CONSTRAINT "nearby_distance_valid"
CHECK ("distanceKm" >= 0);

ALTER TABLE "NearbyPlace"
ADD CONSTRAINT "nearby_not_same_village"
CHECK ("villageId" <> "relatedVillageId");

-- Landmark coordinates
ALTER TABLE "Landmark"
ADD CONSTRAINT "landmark_latitude_valid"
CHECK ("latitude" BETWEEN -90 AND 90);

ALTER TABLE "Landmark"
ADD CONSTRAINT "landmark_longitude_valid"
CHECK ("longitude" BETWEEN -180 AND 180);

-- Public facility coordinates
ALTER TABLE "PublicFacility"
ADD CONSTRAINT "facility_latitude_valid"
CHECK ("latitude" BETWEEN -90 AND 90);

ALTER TABLE "PublicFacility"
ADD CONSTRAINT "facility_longitude_valid"
CHECK ("longitude" BETWEEN -180 AND 180);

COMMIT;