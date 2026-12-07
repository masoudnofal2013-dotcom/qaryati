// Read-heavy scenario (public, no login):
//   village search → village details → landmark list (filter/sort/paginate) → landmark details
//
// Load is a FIXED arrival rate kept under the API rate limit (1200 requests/min per IP):
//   3 iterations/s × 5 requests = 15 req/s = 900 req/min.
// So before/after runs send exactly the same traffic, and the comparison is on latency
// (avg, p95), dropped iterations and error rate. Wait 60 s between runs (rate-limit window).
//
// Run: k6 run --summary-export=k6/results/read-before.json k6/read-landmarks.js
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, LANDMARK_TYPES, SEARCH_TERMS, pick, publicVillageIds } from './lib/config.js';

export const options = {
  scenarios: {
    readers: {
      executor: 'constant-arrival-rate',
      rate: 3,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      maxVUs: 60,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    http_req_duration: ['p(95)<500'],
    'http_req_duration{name:landmarks_list}': ['p(95)<500'],
    'http_req_duration{name:villages_search}': ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'max'],
};

export function setup() {
  return { villageIds: publicVillageIds() };
}

export default function ({ villageIds }) {
  const villageId = pick(villageIds);

  const search = http.get(
    `${BASE_URL}/villages?search=${encodeURIComponent(pick(SEARCH_TERMS))}&limit=20`,
    { tags: { name: 'villages_search' } },
  );
  check(search, { 'search 200': (r) => r.status === 200, 'not rate limited': (r) => r.status !== 429 });

  const village = http.get(`${BASE_URL}/villages/${villageId}`, { tags: { name: 'village_details' } });
  check(village, { 'village 200': (r) => r.status === 200 });

  const list = http.get(`${BASE_URL}/villages/${villageId}/landmarks?sortBy=name&limit=20`, {
    tags: { name: 'landmarks_list' },
  });
  check(list, { 'list 200': (r) => r.status === 200 });

  const page = 1 + Math.floor(Math.random() * 5);
  const filtered = http.get(
    `${BASE_URL}/villages/${villageId}/landmarks?type=${pick(LANDMARK_TYPES)}&sortBy=createdAt&order=desc&page=${page}&limit=20`,
    { tags: { name: 'landmarks_filtered' } },
  );
  check(filtered, { 'filtered 200': (r) => r.status === 200 });

  const rows = list.status === 200 ? list.json('data') : [];
  if (rows && rows.length > 0) {
    const one = http.get(`${BASE_URL}/landmarks/${pick(rows).id}`, { tags: { name: 'landmark_details' } });
    check(one, { 'details 200': (r) => r.status === 200 });
  }

}
