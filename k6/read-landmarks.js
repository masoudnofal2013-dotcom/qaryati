// Read-heavy scenario: list a village's landmarks (filter + sort + paginate) and open one.
// Run: k6 run --summary-export=k6/results/read-before.json k6/read-landmarks.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, LANDMARK_TYPES, VILLAGE_IDS, pick } from './lib/config.js';

export const options = {
  scenarios: {
    readers: {
      executor: 'ramping-vus',
      stages: [
        { duration: '20s', target: 20 }, // warm up
        { duration: '1m', target: 50 },  // steady load
        { duration: '20s', target: 0 },  // ramp down
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'max'],
};

export default function () {
  const villageId = pick(VILLAGE_IDS);

  // 1) default listing: VERIFIED, sorted by name, first page
  const list = http.get(`${BASE_URL}/villages/${villageId}/landmarks?sortBy=name&limit=20`, {
    tags: { name: 'landmarks_list' },
  });
  check(list, { 'list 200': (r) => r.status === 200 });

  // 2) filtered + sorted + deeper page
  const page = 1 + Math.floor(Math.random() * 5);
  const filtered = http.get(
    `${BASE_URL}/villages/${villageId}/landmarks?type=${pick(LANDMARK_TYPES)}&sortBy=createdAt&order=desc&page=${page}&limit=20`,
    { tags: { name: 'landmarks_filtered' } },
  );
  check(filtered, { 'filtered 200': (r) => r.status === 200 });

  // 3) details of one landmark from the list
  const rows = list.status === 200 ? list.json('data') : [];
  if (rows && rows.length > 0) {
    const one = http.get(`${BASE_URL}/landmarks/${pick(rows).id}`, { tags: { name: 'landmark_details' } });
    check(one, { 'details 200': (r) => r.status === 200 });
  }

  sleep(1);
}
