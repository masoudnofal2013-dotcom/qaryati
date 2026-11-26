// Write-oriented scenario (authenticated with a real JWT): create a landmark, then update it.
// Run (cmd):
//   k6 run -e K6_EMAIL=editor@qaryati.example -e K6_PASSWORD=YOUR_SEED_PASSWORD ^
//          --summary-export=k6/results/write-before.json k6/write-landmarks.js
// Use only against the local dev database — this script creates rows (each one also writes an audit entry).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, LANDMARK_TYPES, authParams, login, pick, publicVillageIds } from './lib/config.js';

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
  return { token: login(), villageIds: publicVillageIds() };
}

export default function ({ token, villageIds }) {
  const created = http.post(
    `${BASE_URL}/villages/${pick(villageIds)}/landmarks`,
    JSON.stringify({
      name: `k6 landmark ${__VU}-${__ITER}`,
      type: pick(LANDMARK_TYPES),
      latitude: 31.5 + Math.random(),
      longitude: 35 + Math.random() * 0.5,
    }),
    authParams(token, 'landmark_create'),
  );
  check(created, {
    'create 201': (r) => r.status === 201,
    'created as PENDING': (r) => r.status === 201 && r.json('status') === 'PENDING',
  });

  const id = created.status === 201 ? created.json('id') : null;
  if (id) {
    const updated = http.patch(
      `${BASE_URL}/landmarks/${id}`,
      JSON.stringify({ description: `updated by k6 at ${Date.now()}` }),
      authParams(token, 'landmark_update'),
    );
    check(updated, { 'update 200': (r) => r.status === 200 });
  }

  sleep(0.2);
}
