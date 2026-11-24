-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'EDITOR', 'CONTRIBUTOR');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "VillageNameType" AS ENUM ('HISTORICAL', 'FORMER', 'ALTERNATIVE', 'TRANSLITERATION');

-- CreateEnum
CREATE TYPE "PlaceType" AS ENUM ('VILLAGE', 'CITY', 'TOWN', 'OTHER');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('BOOK', 'WEBSITE', 'OFFICIAL_STATISTICS', 'JOURNAL', 'ARCHIVE', 'ORAL_HISTORY', 'OTHER');

-- CreateEnum
CREATE TYPE "LandmarkType" AS ENUM ('ARCHAEOLOGICAL', 'TRADITIONAL_BUILDING', 'SPRING', 'RELIGIOUS', 'VIEWPOINT', 'OTHER');

-- CreateEnum
CREATE TYPE "HeritageType" AS ENUM ('CRAFT', 'FOOD', 'AGRICULTURAL_PRACTICE', 'TRADITION', 'OTHER');

-- CreateEnum
CREATE TYPE "EconomicType" AS ENUM ('CROP', 'CRAFT', 'INDUSTRY', 'LIVESTOCK', 'OTHER');

-- CreateEnum
CREATE TYPE "FacilityType" AS ENUM ('SCHOOL', 'CLINIC', 'LIBRARY', 'COMMUNITY_CENTER', 'PARK', 'SPORTS_FACILITY', 'OTHER');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'VERIFY', 'REJECT');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'CONTRIBUTOR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Governorate" (
    "id" UUID NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Governorate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocalAuthority" (
    "id" UUID NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT,
    "type" TEXT NOT NULL,
    "governorateId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocalAuthority_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Village" (
    "id" UUID NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT,
    "nameOrigin" TEXT,
    "governorateId" UUID NOT NULL,
    "localAuthorityId" UUID,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "elevationMeters" DOUBLE PRECISION,
    "areaKm2" DOUBLE PRECISION,
    "locationDescription" TEXT,
    "historicalOverview" TEXT,
    "historySourceId" UUID,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Village_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VillageName" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "VillageNameType" NOT NULL,
    "period" TEXT,
    "sourceId" UUID,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VillageName_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NearbyPlace" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "relatedVillageId" UUID,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT,
    "type" "PlaceType" NOT NULL,
    "distanceKm" DOUBLE PRECISION,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NearbyPlace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Source" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "type" "SourceType" NOT NULL,
    "url" TEXT,
    "year" INTEGER,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PopulationRecord" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "population" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "submittedById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PopulationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricalEvent" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "year" INTEGER,
    "date" DATE,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoricalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Landmark" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LandmarkType" NOT NULL,
    "description" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "sourceId" UUID,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Landmark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HeritageItem" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "HeritageType" NOT NULL,
    "description" TEXT,
    "sourceId" UUID,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HeritageItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EconomicActivity" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "EconomicType" NOT NULL,
    "description" TEXT,
    "sourceId" UUID,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EconomicActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicFacility" (
    "id" UUID NOT NULL,
    "villageId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FacilityType" NOT NULL,
    "description" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "sourceId" UUID,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicFacility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" "AuditAction" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Governorate_nameAr_key" ON "Governorate"("nameAr");

-- CreateIndex
CREATE UNIQUE INDEX "Governorate_nameEn_key" ON "Governorate"("nameEn");

-- CreateIndex
CREATE UNIQUE INDEX "LocalAuthority_governorateId_nameAr_key" ON "LocalAuthority"("governorateId", "nameAr");

-- CreateIndex
CREATE INDEX "Village_governorateId_idx" ON "Village"("governorateId");

-- CreateIndex
CREATE INDEX "Village_localAuthorityId_idx" ON "Village"("localAuthorityId");

-- CreateIndex
CREATE INDEX "Village_nameAr_idx" ON "Village"("nameAr");

-- CreateIndex
CREATE INDEX "Village_nameEn_idx" ON "Village"("nameEn");

-- CreateIndex
CREATE INDEX "VillageName_villageId_idx" ON "VillageName"("villageId");

-- CreateIndex
CREATE INDEX "VillageName_name_idx" ON "VillageName"("name");

-- CreateIndex
CREATE INDEX "NearbyPlace_villageId_idx" ON "NearbyPlace"("villageId");

-- CreateIndex
CREATE INDEX "NearbyPlace_relatedVillageId_idx" ON "NearbyPlace"("relatedVillageId");

-- CreateIndex
CREATE INDEX "PopulationRecord_villageId_year_idx" ON "PopulationRecord"("villageId", "year");

-- CreateIndex
CREATE INDEX "PopulationRecord_sourceId_idx" ON "PopulationRecord"("sourceId");

-- CreateIndex
CREATE INDEX "PopulationRecord_status_idx" ON "PopulationRecord"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PopulationRecord_villageId_year_sourceId_population_key" ON "PopulationRecord"("villageId", "year", "sourceId", "population");

-- CreateIndex
CREATE INDEX "HistoricalEvent_villageId_year_idx" ON "HistoricalEvent"("villageId", "year");

-- CreateIndex
CREATE INDEX "HistoricalEvent_sourceId_idx" ON "HistoricalEvent"("sourceId");

-- CreateIndex
CREATE INDEX "Landmark_villageId_idx" ON "Landmark"("villageId");

-- CreateIndex
CREATE INDEX "HeritageItem_villageId_idx" ON "HeritageItem"("villageId");

-- CreateIndex
CREATE INDEX "EconomicActivity_villageId_idx" ON "EconomicActivity"("villageId");

-- CreateIndex
CREATE INDEX "PublicFacility_villageId_idx" ON "PublicFacility"("villageId");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "LocalAuthority" ADD CONSTRAINT "LocalAuthority_governorateId_fkey" FOREIGN KEY ("governorateId") REFERENCES "Governorate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Village" ADD CONSTRAINT "Village_governorateId_fkey" FOREIGN KEY ("governorateId") REFERENCES "Governorate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Village" ADD CONSTRAINT "Village_localAuthorityId_fkey" FOREIGN KEY ("localAuthorityId") REFERENCES "LocalAuthority"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Village" ADD CONSTRAINT "Village_historySourceId_fkey" FOREIGN KEY ("historySourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VillageName" ADD CONSTRAINT "VillageName_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VillageName" ADD CONSTRAINT "VillageName_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NearbyPlace" ADD CONSTRAINT "NearbyPlace_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NearbyPlace" ADD CONSTRAINT "NearbyPlace_relatedVillageId_fkey" FOREIGN KEY ("relatedVillageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PopulationRecord" ADD CONSTRAINT "PopulationRecord_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PopulationRecord" ADD CONSTRAINT "PopulationRecord_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PopulationRecord" ADD CONSTRAINT "PopulationRecord_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PopulationRecord" ADD CONSTRAINT "PopulationRecord_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistoricalEvent" ADD CONSTRAINT "HistoricalEvent_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistoricalEvent" ADD CONSTRAINT "HistoricalEvent_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Landmark" ADD CONSTRAINT "Landmark_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Landmark" ADD CONSTRAINT "Landmark_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HeritageItem" ADD CONSTRAINT "HeritageItem_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HeritageItem" ADD CONSTRAINT "HeritageItem_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EconomicActivity" ADD CONSTRAINT "EconomicActivity_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EconomicActivity" ADD CONSTRAINT "EconomicActivity_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicFacility" ADD CONSTRAINT "PublicFacility_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicFacility" ADD CONSTRAINT "PublicFacility_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
