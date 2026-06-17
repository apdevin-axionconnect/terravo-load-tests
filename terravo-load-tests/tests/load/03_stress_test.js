/**
 * TEST 3: Stress Test — Find the Breaking Point
 * Goal: Push both sites until they fail or degrade
 * Users: Ramp 10 → 200 concurrent
 * Duration: ~15 minutes
 * Run: k6 run tests\load\03_stress_test.js
 *
 * WATCH FOR:
 *   - Response times climbing past 2-3s
 *   - Error rate rising above 5%
 *   - HTTP 502 / 503 / 504 errors (server overwhelmed)
 */

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '1m',  target: 10  },   // Start gentle
    { duration: '2m',  target: 30  },   // Moderate load
    { duration: '2m',  target: 60  },   // High load
    { duration: '2m',  target: 100 },   // Very high load
    { duration: '2m',  target: 150 },   // Extreme
    { duration: '2m',  target: 200 },   // Breaking point
    { duration: '2m',  target: 0   },   // Recovery
  ],
  thresholds: {
    // Intentionally lenient — we're LOOKING for the break
    http_req_failed:    ['rate<0.20'],   // Fail test if >20% errors
    http_req_duration:  ['p(95)<5000'],  // Fail test if p95 > 5s
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

export default function () {
  // Alternate between both sites to stress both servers
  const url = (__VU % 2 === 0) ? MARKETING : APP;
  const tag = (__VU % 2 === 0) ? 'marketing' : 'app';

  const r = http.get(url, { tags: { site: tag } });

  check(r, {
    'not 5xx':              (res) => res.status < 500,
    'response < 5s':        (res) => res.timings.duration < 5000,
  });

  sleep(1);
}
