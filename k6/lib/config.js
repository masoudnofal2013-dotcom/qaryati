// Shared settings for all k6 scripts. Override with -e NAME=value on the command line.
export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

// Village IDs from the seed data. Override: -e VILLAGE_IDS=id1,id2,...
export const VILLAGE_IDS = (
  __ENV.VILLAGE_IDS ||
  [
    'e70f30d1-59a0-4e32-8f21-000000000065',
    'e70f30d1-59a0-4e32-8f21-000000000066',
    'e70f30d1-59a0-4e32-8f21-000000000067',
    'e70f30d1-59a0-4e32-8f21-000000000068',
    'e70f30d1-59a0-4e32-8f21-000000000069',
  ].join(',')
).split(',');

export const LANDMARK_TYPES = ['ARCHAEOLOGICAL', 'TRADITIONAL_BUILDING', 'SPRING', 'RELIGIOUS', 'VIEWPOINT', 'OTHER'];

export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// TODO(auth): once login exists, get a JWT in setup() and send it here.
export function jsonHeaders(token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { headers };
}
