
import { ALL_CACHE_TAGS, CacheTag } from './content-events';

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

export function readTagFor(path: string): CacheTag | null {
  const clean = normalizePath(path);

  // Do not cache streaming responses.
  if (clean === '/villages/geojson') {
    return null;
  }

  return READ_ROUTES.find(([pattern]) =>
    pattern.test(clean)
  )?.[1] ?? null;
}

export function writeTagsFor(
  method: string,
  path: string,
): readonly CacheTag[] {
  const verb = method.toUpperCase();
  const clean = normalizePath(path);

  if (verb === 'POST') {
    const geocode = new RegExp(
      `^/villages/${ID}/geocode$`,
    );

    const restore = new RegExp(
      `^/villages/${ID}/versions/${ID}/restore$`,
    );

    return geocode.test(clean) || restore.test(clean)
      ? ALL_CACHE_TAGS
      : [];
  }

  if (!['PATCH', 'PUT', 'DELETE'].includes(verb)) {
    return [];
  }

  if (/^\/sources(\/|$)/.test(clean)) {
    return ALL_CACHE_TAGS;
  }

  if (new RegExp(
    `^/villages/${ID}(/(verify|reject))?$`,
  ).test(clean)) {
    return ALL_CACHE_TAGS;
  }

  if (new RegExp(
    `^/villages/${ID}/(names|nearby)(/|$)`,
  ).test(clean)) {
    return ['villages'];
  }

  if (/^\/population\//.test(clean)) {
    return ['population', 'villages'];
  }

  if (/^\/events\//.test(clean)) {
    return ['history', 'villages'];
  }

  if (new RegExp(`^/${CONTENT}/`).test(clean)) {
    return ['content', 'villages'];
  }

  return [];
}

export function normalizePath(path: string): string {
  return (
    path
      .split('?')[0]
      .toLowerCase()
      .replace(/^\/api\/v1(?=\/|$)/, '')
      .replace(/\/+$/, '') || '/'
  );
}
