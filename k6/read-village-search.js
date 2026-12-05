// Village search load test (Member 3) — Arabic-aware search before/after.
//
// Same rules as the other k6 scripts: fixed arrival rate below the API rate limit
// (1200 requests/min per IP), so the run measures the API, not the limiter.
// Run with the public cache OFF (PUBLIC_CACHE_ENABLED=false) so every request reaches PostgreSQL.
//
//   k6 run -e OUT=k6/results/search-before.json k6/read-village-search.js
//   k6 run -e OUT=k6/results/search-after.json  k6/read-village-search.js
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3000/api/v1';

// Pairs of spellings of the same names (with/without hamza, ta marbuta/ha, diacritics) plus English.
const TERMS = [
  'سبسطية', 'سبسطيه', 'بيت إجزا', 'بيت اجزا', 'ترمسعيّا', 'ترمسعيا',
  'المزرعة القبلية', 'المزرعه القبليه', 'دير دبوان', 'Sebastia', 'Beit Ijza', 'Turmus Ayya',
];

const results = new Counter('search_results_total');

export const options = {
  scenarios: {
    search: {
      executor: 'constant-arrival-rate',
      rate: 15,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      maxVUs: 60,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:villages_search}': ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const term = TERMS[__ITER % TERMS.length];
  const res = http.get(`${BASE}/villages?search=${encodeURIComponent(term)}&limit=20`, {
    tags: { name: 'villages_search', term },
  });
  const ok = check(res, { 'status is 200': (r) => r.status === 200 });
  if (ok) {
    results.add(res.json('meta.total'), { term });
  }
}

export function handleSummary(data) {
  const out = __ENV.OUT || 'k6/results/search.json';
  const d = data.metrics['http_req_duration{name:villages_search}'] || data.metrics.http_req_duration;
  const line = (k) => `${k.padEnd(6)} ${d.values[k].toFixed(2)} ms`;
  return {
    [out]: JSON.stringify(data, null, 2),
    stdout:
      `\nvillages_search  (${data.metrics.http_reqs.values.count} requests, ` +
      `errors ${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)} %)\n` +
      ['avg', 'med', 'p(90)', 'p(95)', 'max'].map(line).join('\n') + `\nsaved: ${out}\n`,
  };
}
