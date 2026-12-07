import { NotFoundException } from '@nestjs/common';

import { EconomyService } from '../economy/economy.service';
import { FacilitiesService } from '../facilities/facilities.service';
import { HeritageService } from '../heritage/heritage.service';
import { HistoryService } from '../history/history.service';
import { LandmarksService } from '../landmarks/landmarks.service';
import { PopulationService } from '../population/population.service';
import { VillagesService } from '../villages/villages.service';
import { PROFILE_SECTION_SIZE, VillageProfileService } from './village-profile.service';

const VILLAGE_ID = '44444444-4444-4444-8444-444444444444';

const page = (data: unknown[], total = data.length) => ({
  data,
  meta: { page: 1, limit: PROFILE_SECTION_SIZE, total, totalPages: 1 },
});

const record = (year: number) => ({
  id: `record-${year}`,
  year,
  population: year,
  submittedById: 'submitter',
  reviewedById: 'reviewer',
  reviewNote: 'checked',
});

describe('VillageProfileService', () => {
  const villages = { findOne: jest.fn() };
  const population = { getHistory: jest.fn() };
  const history = { getTimeline: jest.fn() };
  const landmarks = { listForVillage: jest.fn() };
  const heritage = { listForVillage: jest.fn() };
  const economy = { listForVillage: jest.fn() };
  const facilities = { listForVillage: jest.fn() };
  const lists = [history.getTimeline, landmarks.listForVillage, heritage.listForVillage,
    economy.listForVillage, facilities.listForVillage];

  const service = new VillageProfileService(
    villages as unknown as VillagesService,
    population as unknown as PopulationService,
    history as unknown as HistoryService,
    landmarks as unknown as LandmarksService,
    heritage as unknown as HeritageService,
    economy as unknown as EconomyService,
    facilities as unknown as FacilitiesService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    villages.findOne.mockResolvedValue({ id: VILLAGE_ID });
    population.getHistory.mockResolvedValue({ years: [] });
    for (const list of lists) list.mockResolvedValue(page([]));
  });

  it('returns the village and every section with its total', async () => {
    landmarks.listForVillage.mockResolvedValue(page([{ id: 'l1' }], 25));
    history.getTimeline.mockResolvedValue(page([{ id: 'e1' }], 3));

    const profile = await service.getProfile(VILLAGE_ID, true);

    expect(profile.village).toEqual({ id: VILLAGE_ID });
    expect(profile.landmarks).toEqual({ data: [{ id: 'l1' }], total: 25 });
    expect(profile.historicalEvents).toEqual({ data: [{ id: 'e1' }], total: 3 });
    expect(Object.keys(profile)).toEqual(['village', 'population', 'historicalEvents', 'landmarks',
      'heritageItems', 'economicActivities', 'publicFacilities']);
  });

  it('asks every module for the first 10 public items for a visitor', async () => {
    await service.getProfile(VILLAGE_ID, true);

    expect(villages.findOne).toHaveBeenCalledWith(VILLAGE_ID, true);
    expect(population.getHistory).toHaveBeenCalledWith(VILLAGE_ID, expect.anything(), true);
    for (const list of lists) {
      expect(list).toHaveBeenCalledWith(
        VILLAGE_ID,
        expect.objectContaining({ page: 1, limit: PROFILE_SECTION_SIZE, status: 'VERIFIED' }),
        true,
      );
    }
  });

  it('removes the status filter for editors (the query DTOs default to VERIFIED)', async () => {
    await service.getProfile(VILLAGE_ID, false);

    for (const list of lists) {
      expect(list.mock.calls[0][1].status).toBeUndefined();
      expect(list.mock.calls[0][2]).toBe(false);
    }
    expect(population.getHistory.mock.calls[0][1].status).toBeUndefined();
  });

  it('keeps the 10 most recent population years, newest first, and counts all of them', async () => {
    const years = Array.from({ length: 12 }, (_, i) => 2000 + i);
    population.getHistory.mockResolvedValue({
      years: years.map((year) => ({ year, hasConflict: false, records: [record(year)] })),
    });

    const { population: section } = await service.getProfile(VILLAGE_ID, true);

    expect(section.total).toBe(12);
    expect(section.data.map((y) => y.year)).toEqual([2011, 2010, 2009, 2008, 2007, 2006, 2005, 2004, 2003, 2002]);
  });

  it('never gives a visitor the review fields of population records', async () => {
    population.getHistory.mockResolvedValue({ years: [{ year: 2017, hasConflict: false, records: [record(2017)] }] });

    const visitor = await service.getProfile(VILLAGE_ID, true);
    expect(JSON.stringify(visitor.population)).not.toMatch(/submittedById|reviewedById|reviewNote/);

    const editor = await service.getProfile(VILLAGE_ID, false);
    expect(editor.population.data[0].records[0]).toHaveProperty('reviewNote', 'checked');
  });

  it('reads no content at all when the village is not visible', async () => {
    villages.findOne.mockRejectedValue(new NotFoundException());

    await expect(service.getProfile(VILLAGE_ID, true)).rejects.toBeInstanceOf(NotFoundException);

    for (const list of [...lists, population.getHistory]) expect(list).not.toHaveBeenCalled();
  });

  it('starts the sections in parallel, without waiting for each other', async () => {
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = (name: string, result: unknown) => async () => {
      started.push(name);
      await gate;
      return result;
    };
    population.getHistory.mockImplementation(slow('population', { years: [] }));
    for (const [i, list] of lists.entries()) list.mockImplementation(slow(`list${i}`, page([])));

    const pending = service.getProfile(VILLAGE_ID, true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toHaveLength(6);

    release();
    await pending;
  });
});
