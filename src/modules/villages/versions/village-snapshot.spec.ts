import { compareVillageSnapshots, readVillageSnapshot } from './village-snapshot';

const id = '7faec710-786d-41d9-81c1-92a69bba5e25';
const row = {
  id, status: 'VERIFIED', nameAr: 'سبسطية', nameEn: 'Sebastia', nameOrigin: null,
  governorateId: '31fb0591-71a0-4491-a63e-9d499419b433', localAuthorityId: null,
  latitude: 32.27, longitude: 35.19, elevationMeters: null, areaKm2: null,
  locationDescription: null, historicalOverview: null, historySourceId: null,
};

describe('Village snapshots', () => {
  it('keeps editable fields and removes system metadata', () => {
    const snapshot = readVillageSnapshot({ ...row, reviewNote: 'test', createdAt: 'old' }, id);
    expect(snapshot).not.toBeNull();
    expect(snapshot).toHaveProperty('nameAr', 'سبسطية');
    expect(snapshot).not.toHaveProperty('id');
    expect(snapshot).not.toHaveProperty('status');
    expect(snapshot).not.toHaveProperty('reviewNote');
  });

  it('rejects incomplete geocoding audit entries', () => {
    expect(readVillageSnapshot({ latitude: 32, longitude: 35, status: 'PENDING' }, id)).toBeNull();
  });

  it('distinguishes missing fields from null values', () => {
    const { nameOrigin: _missing, ...incomplete } = row;
    expect(readVillageSnapshot(incomplete, id)).toBeNull();
    expect(readVillageSnapshot(row, id)?.nameOrigin).toBeNull();
  });

  it('rejects a snapshot from another village', () => {
    expect(readVillageSnapshot(row, '31fb0591-71a0-4491-a63e-9d499419b433')).toBeNull();
  });

  it('rejects invalid coordinates and missing coordinate pairs', () => {
    expect(readVillageSnapshot({ ...row, latitude: 91 }, id)).toBeNull();
    expect(readVillageSnapshot({ ...row, latitude: null }, id)).toBeNull();
  });

  it('compares only editable fields', () => {
    const before = readVillageSnapshot(row, id)!;
    const after = readVillageSnapshot({ ...row, nameEn: null, status: 'PENDING' }, id)!;
    expect(compareVillageSnapshots(before, after)).toEqual([
      { field: 'nameEn', before: 'Sebastia', after: null },
    ]);
  });
});
