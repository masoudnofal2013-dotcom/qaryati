import { MIN_TRIGRAM_SEARCH_LENGTH, searchableLength } from './villages.service';

describe('searchableLength (decides between the trigram-indexed and the plain ILIKE search)', () => {
  it.each([
    ['بيت', 3],
    ['بيتِ', 3], // kasra is a diacritic, not a letter
    ['فلـــسطين', 6], // tatweel does not count
    ['  بي ', 2],
    ['ab1', 3],
    ['___', 0], // punctuation only
    ['%%%', 0],
  ])('"%s" -> %i', (term, expected) => {
    expect(searchableLength(term)).toBe(expected);
  });

  it('uses 3 as the minimum, the size of one trigram', () => {
    expect(MIN_TRIGRAM_SEARCH_LENGTH).toBe(3);
  });
});
