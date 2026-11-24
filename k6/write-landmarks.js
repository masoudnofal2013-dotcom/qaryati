// Write-oriented scenario: create a landmark, then update it.
// Run: k6 run --summary-export=k6/results/write-before.json k6/write-landmarks.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, LANDMARK_TYPES, VILLAGE_IDS, jsonHeaders, pick } from './lib/config.js';

export const options = {
  scenarios: {
    writers: {
      executor: 'constant-arrival-rate', // fixed request rate → before/after runs are comparable
      rate: 20,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 20,
      maxVUs: 50,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:landmark_create}': ['p(95)<800'],
    'http_req_duration{name:landmark_update}': ['p(95)<800'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'max'],
};

export function setup() {
  // TODO(auth): log in here and return { token }
  return { token: __ENV.TOKEN };
}

export default function ({ token }) {
  const params = jsonHeaders(token);

  const created = http.post(
    `${BASE_URL}/villages/${pick(VILLAGE_IDS)}/landmarks`,
    JSON.stringify({
      name: `k6 landmark ${__VU}-${__ITER}`,
      type: pick(LANDMARK_TYPES),
      latitude: 31.5 + Math.random(),
      longitude: 35 + Math.random() * 0.5,
    }),
    { ...params, tags: { name: 'landmark_create' } },
  );
  check(created, { 'create 201': (r) => r.status === 201 });

  const id = created.status === 201 ? created.json('id') : null;
  if (id) {
    const updated = http.patch(
      `${BASE_URL}/landmarks/${id}`,
      JSON.stringify({ description: `updated by k6 at ${Date.now()}` }),
      { ...params, tags: { name: 'landmark_update' } },
    );
    check(updated, { 'update 200': (r) => r.status === 200 });
  }

  sleep(0.2);
}
