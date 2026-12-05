// Public read load test (Member 3) — public API cache OFF vs ON.
//
// Same data, same script, same load; the only change between the two runs is
// PUBLIC_CACHE_ENABLED=false / true (restart the API between runs).
// 3 iterations/s x 5 requests = 15 requests/s (900/min), below the 1200/min rate limit.
//
//   k6 run -e OUT=k6/results/cache-off.json k6/read-public-cache.js
//   k6 run -e OUT=k6/results/cache-on.json  k6/read-public-cache.js
import http from 'k6/http';
import { check } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3000/api/v1';
const cacheHit = new Rate('cache_hit');

export const options = {
  scenarios: {
    public_reads: {
      executor: 'constant-arrival-rate',
      rate: 3,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      maxVUs: 60,
    },
  },
  // One threshold per endpoint also makes k6 report each endpoint separately.
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    'http_req_duration{name:village_detail}': ['p(95)<500'],
    'http_req_duration{name:population_history}': ['p(95)<500'],
    'http_req_duration{name:landmarks_list}': ['p(95)<500'],
    'http_req_duration{name:governorate_report}': ['p(95)<500'],
    'http_req_duration{name:villages_search}': ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

// 50 public villages from the performance dataset, read in a fixed order (a "hot set").
export function setup() {
  const res = http.get(`${BASE}/villages?search=Perf&limit=50&sortBy=createdAt&order=asc`);
  const ids = res.json('data').map((v) => v.id);
  if (ids.length < 10) {
    throw new Error('Run k6/perf-seed-villages.sql first (needs public "Perf" villages)');
  }
  return { ids };
}

function get(path, name) {
  const res = http.get(`${BASE}${path}`, { tags: { name } });
  check(res, { [`${name} 200`]: (r) => r.status === 200 });
  cacheHit.add(res.headers['X-Cache'] === 'HIT', { name });
  return res;
}

export default function ({ ids }) {
  const id = ids[__ITER % ids.length];
  get(`/villages/${id}`, 'village_detail');
  get(`/villages/${id}/population`, 'population_history');
  get(`/villages/${id}/landmarks?sortBy=name`, 'landmarks_list');
  get('/population/stats/by-governorate', 'governorate_report');
  get(`/villages?search=${encodeURIComponent('سبسطيه')}&limit=20`, 'villages_search');
}

export function handleSummary(data) {
  const out = __ENV.OUT || 'k6/results/cache.json';
  const names = ['village_detail', 'population_history', 'landmarks_list', 'governorate_report', 'villages_search'];
  const row = (label, m) =>
    m ? `${label.padEnd(20)} avg ${m.values.avg.toFixed(2).padStart(8)} ms   p95 ${m.values['p(95)'].toFixed(2).padStart(8)} ms` : '';
  const lines = names.map((n) => row(n, data.metrics[`http_req_duration{name:${n}}`]));
  const hit = data.metrics.cache_hit ? (data.metrics.cache_hit.values.rate * 100).toFixed(1) : '0.0';
  return {
    [out]: JSON.stringify(data, null, 2),
    stdout:
      `\n${row('ALL requests', data.metrics.http_req_duration)}\n${lines.join('\n')}\n` +
      `requests ${data.metrics.http_reqs.values.count}, errors ${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)} %, cache hit ratio ${hit} %\n` +
      `saved: ${out}\n`,
  };
}
