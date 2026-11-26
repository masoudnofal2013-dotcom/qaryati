import http from 'k6/http';
import { check, fail } from 'k6';

// Shared settings for all k6 scripts. Override with -e NAME=value on the command line.
export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000/api/v1';

export const LANDMARK_TYPES = ['ARCHAEOLOGICAL', 'TRADITIONAL_BUILDING', 'SPRING', 'RELIGIOUS', 'VIEWPOINT', 'OTHER'];

// Search terms that match the seed data. Override: -e SEARCH_TERMS=a,b,c
export const SEARCH_TERMS = (__ENV.SEARCH_TERMS || 'قرية,تجريبية,Demo,Village,1').split(',');

export const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * The public, VERIFIED villages — the same set perf-seed.sql fills (first 5 by nameAr).
 * Called once in setup(), so the IDs are never hard-coded.
 */
export function publicVillageIds(limit = 5) {
  const res = http.get(`${BASE_URL}/villages?limit=${limit}&sortBy=nameAr&order=asc`, { tags: { name: 'setup' } });
  const ids = res.status === 200 ? (res.json('data') || []).map((v) => v.id) : [];
  if (ids.length === 0) fail(`No public villages returned (${res.status}). Is the DB seeded?`);
  return ids;
}

/**
 * Logs in once and returns a JWT. Credentials come from the environment, never from the code:
 *   -e K6_EMAIL=editor@qaryati.example -e K6_PASSWORD=...
 * The token lives 15 minutes, longer than any scenario here.
 */
export function login() {
  const email = __ENV.K6_EMAIL;
  const password = __ENV.K6_PASSWORD;
  if (!email || !password) fail('Set K6_EMAIL and K6_PASSWORD (use the editor demo user).');

  const res = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password }), {
    headers: JSON_HEADERS,
    tags: { name: 'auth_login' },
  });
  check(res, { 'login 200': (r) => r.status === 200 });
  const token = res.status === 200 ? res.json('accessToken') : null;
  if (!token) fail(`Login failed: ${res.status} ${res.body}`);
  return token;
}

export function authParams(token, name) {
  return { headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, tags: { name } };
}
