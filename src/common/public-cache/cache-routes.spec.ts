import { ALL_CACHE_TAGS } from './content-events';
import { normalizePath, readTagFor, writeTagsFor } from './cache-routes';

const ID = '11111111-1111-4111-8111-111111111111';

describe('cache routes', () => {
  it.each([
    ['/api/v1/villages', 'villages'],
    ['/api/v1/villages/', 'villages'],
    [`/api/v1/villages/${ID}`, 'villages'],
    [`/api/v1/villages/${ID}/names`, 'villages'],
    [`/api/v1/villages/${ID}/nearby`, 'villages'],
    [`/api/v1/villages/${ID}/population`, 'population'],
    ['/api/v1/population/stats/by-governorate', 'population'],
    [`/api/v1/population/${ID}`, 'population'],
    [`/api/v1/villages/${ID}/events`, 'history'],
    [`/api/v1/events/${ID}`, 'history'],
    ['/api/v1/sources', 'sources'],
    [`/api/v1/sources/${ID}`, 'sources'],
    [`/api/v1/villages/${ID}/landmarks`, 'content'],
    [`/api/v1/heritage-items/${ID}`, 'content'],
    [`/api/v1/villages/${ID}/economic-activities`, 'content'],
    [`/api/v1/facilities/${ID}`, 'content'],
  ])('GET %s is cached under "%s"', (path, tag) => {
    expect(readTagFor(path)).toBe(tag);
  });

  it.each(['/api/v1/auth/me', '/api/v1/users', '/api/v1', '/api/v1/docs'])(
    'GET %s is never cached',
    (path) => {
      expect(readTagFor(path)).toBeNull();
    },
  );

  it.each([
    ['PATCH', `/api/v1/sources/${ID}`],
    ['PATCH', `/api/v1/sources/${ID}/verify`],
    ['DELETE', `/api/v1/sources/${ID}`],
    ['PATCH', `/api/v1/villages/${ID}`],
    ['PATCH', `/api/v1/villages/${ID}/reject`],
    ['DELETE', `/api/v1/villages/${ID}`],
    ['POST', `/api/v1/villages/${ID}/geocode`],
  ])('%s %s invalidates everything (sources and villages decide what is public)', (method, path) => {
    expect(writeTagsFor(method, path)).toEqual(ALL_CACHE_TAGS);
  });


it.each([
  ['PATCH', `/api/v1/villages/${ID}/names/${ID}/verify`, ['villages']],
  ['DELETE', `/api/v1/villages/${ID}/nearby/${ID}`, ['villages']],
  ['PATCH', `/api/v1/population/${ID}/verify`, ['population', 'villages']],
  ['PATCH', `/api/v1/events/${ID}`, ['history', 'villages']],
  ['PATCH', `/api/v1/landmarks/${ID}/reject`, ['content', 'villages']],
  ['DELETE', `/api/v1/facilities/${ID}`, ['content', 'villages']],
])('%s %s invalidates %p', (method, path, tags) => {
  expect(writeTagsFor(method, path)).toEqual(tags);
});


  it.each([
    ['POST', '/api/v1/sources'],
    ['POST', `/api/v1/villages/${ID}/population`],
    ['POST', '/api/v1/auth/login'],
    ['PATCH', `/api/v1/users/${ID}/role`],
    ['GET', '/api/v1/villages'],
  ])('%s %s invalidates nothing (new content starts PENDING; users are not public data)', (method, path) => {
    expect(writeTagsFor(method, path)).toEqual([]);
  });

  it('normalizes the prefix, query string and trailing slash', () => {
    expect(normalizePath('/api/v1/villages/?search=x')).toBe('/villages');
    expect(normalizePath('/api/v1')).toBe('/');
  });

  it('invalidates all tags after restoring a village version', () => {
  expect(
    writeTagsFor(
      'POST',
      `/api/v1/villages/${ID}/versions/${ID}/restore`,
    ),
  ).toEqual(ALL_CACHE_TAGS);
});

it('never caches GeoJSON streaming responses', () => {
  expect(
    readTagFor('/api/v1/villages/geojson'),
  ).toBeNull();
});

it('handles case-insensitive routes', () => {
  expect(
    writeTagsFor('PATCH', `/API/V1/VILLAGES/${ID}`),
  ).toEqual(ALL_CACHE_TAGS);
});
});
