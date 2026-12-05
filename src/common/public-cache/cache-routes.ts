import { ALL_CACHE_TAGS, CacheTag } from './content-events';

/**
 * Which cached public data each route reads, and which data each write may change.
 * Paths are given without the /api/v1 prefix.
 */

const ID = '[^/]+';
const CONTENT = '(landmarks|heritage-items|economic-activities|facilities)';

const READ_ROUTES: Array<[RegExp, CacheTag]> = [
  [new RegExp(`^/villages/${ID}/population$`), 'population'],
  [new RegExp(`^/population(/.*)?$`), 'population'],
  [new RegExp(`^/villages/${ID}/events$`), 'history'],
  [new RegExp(`^/events/${ID}$`), 'history'],
  [new RegExp(`^/villages/${ID}/${CONTENT}$`), 'content'],
  [new RegExp(`^/${CONTENT}/${ID}$`), 'content'],
  [new RegExp(`^/sources(/${ID})?$`), 'sources'],
  [new RegExp(`^/villages(/${ID}(/(names|nearby))?)?$`), 'villages'],
];

/** Cache group of a public GET route, or null if the route is not cached. */
export function readTagFor(path: string): CacheTag | null {
  const clean = normalizePath(path);
  return READ_ROUTES.find(([pattern]) => pattern.test(clean))?.[1] ?? null;
}

/**
 * Cache groups that a write may make stale.
 *
 * Creating content does not change public data (new content always starts as PENDING), so only
 * updates, reviews, deletions and geocoding invalidate. Sources and villages decide whether
 * everything under them is public, so changing them invalidates every group.
 */
export function writeTagsFor(method: string, path: string): readonly CacheTag[] {
  const verb = method.toUpperCase();
  const clean = normalizePath(path);

  if (verb === 'POST') {
    return new RegExp(`^/villages/${ID}/geocode$`).test(clean) ? ALL_CACHE_TAGS : [];
  }
  if (!['PATCH', 'PUT', 'DELETE'].includes(verb)) {
    return [];
  }

  if (/^\/sources(\/|$)/.test(clean)) return ALL_CACHE_TAGS;
  if (new RegExp(`^/villages/${ID}(/(verify|reject))?$`).test(clean)) return ALL_CACHE_TAGS;
  if (new RegExp(`^/villages/${ID}/(names|nearby)(/|$)`).test(clean)) return ['villages'];
  if (/^\/population\//.test(clean)) return ['population'];
  if (/^\/events\//.test(clean)) return ['history'];
  if (new RegExp(`^/${CONTENT}/`).test(clean)) return ['content'];
  return [];
}

/** Removes the global /api/v1 prefix, the query string and a trailing slash. */
export function normalizePath(path: string): string {
  return (
    path
      .split('?')[0]
      .replace(/^\/api\/v1(?=\/|$)/, '')
      .replace(/\/+$/, '') || '/'
  );
}
