import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { VerificationStatus, type Village } from '../../../generated/prisma/client';
import { CreateVillageDto } from '../dto/create-village.dto';

// Only village fields that can be edited through the API may be restored.
export const VILLAGE_SNAPSHOT_FIELDS = [
  'nameAr', 'nameEn', 'nameOrigin', 'governorateId', 'localAuthorityId',
  'latitude', 'longitude', 'elevationMeters', 'areaKm2',
  'locationDescription', 'historicalOverview', 'historySourceId',
] as const satisfies readonly (keyof Village)[];

export type VillageSnapshot = Pick<Village, (typeof VILLAGE_SNAPSHOT_FIELDS)[number]>;

export function readVillageSnapshot(value: unknown, villageId: string): VillageSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.id !== villageId) return null;
  if (!Object.values(VerificationStatus).some((status) => status === row.status)) return null;
  // A missing key is not the same as an explicitly null field.
  if (VILLAGE_SNAPSHOT_FIELDS.some((key) =>
    !Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined)) return null;

  const fields = Object.fromEntries(VILLAGE_SNAPSHOT_FIELDS.map((key) => [key, row[key]]));
  const dto = plainToInstance(CreateVillageDto, fields);
  if (validateSync(dto).length > 0) return null;
  if ((fields.latitude === null) !== (fields.longitude === null)) return null;
  return fields as VillageSnapshot;
}

export function compareVillageSnapshots(from: VillageSnapshot, to: VillageSnapshot) {
  return VILLAGE_SNAPSHOT_FIELDS.filter((key) => from[key] !== to[key]).map((field) => ({
    field, before: from[field], after: to[field],
  }));
}
