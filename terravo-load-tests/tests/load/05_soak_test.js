/**
 * TEST 5: Soak Test — Endurance / Memory Leak Detection
 * Goal: Run steady load for 30 minutes to catch:
 *   - Memory leaks (response times slowly increase)
 *   - Connection pool exhaustion
 *   - Session/cookie memory buildup
 *   - Degradation over time
 *
 * Users: 15 concurrent (steady)
 * Duration: 30 minutes
 * Run: k6 run tests\load\05_soak_test.js
 *
 * NOTE: Watch the p95 trend — if it climbs continuously, you have a memory leak.
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Trend } from 'k6/metrics';

// Custom metric to track response time trend over time
const marketingTrend = new Trend('marketing_response_time');
const appTrend       = new Trend('app_response_time');

export const options = {
  stages: [
    { duration: '2m',  target: 15 },   // Ramp up
    { duration: '26m', target: 15 },   // SOAK — 26 minutes sustained
    { duration: '2m',  target: 0  },   // Ramp down
  ],
  thresholds: {
    http_req_failed:            ['rate<0.01'],
    http_req_duration:          ['p(95)<2000'],
    marketing_response_time:    ['p(95)<1000'],
    app_response_time:          ['p(95)<1500'],
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

export default function () {
  group('Marketing Soak', () => {
    const r = http.get(MARKETING, { tags: { site: 'marketing' } });
    marketingTrend.add(r.timings.duration);
    check(r, {
      '[marketing] 200':          (res) => res.status === 200,
      '[marketing] < 1s':         (res) => res.timings.duration < 1000,
    });
    sleep(2);
  });

  group('App Soak', () => {
    const r = http.get(APP, { tags: { site: 'app' } });
    appTrend.add(r.timings.duration);
    check(r, {
      '[app] ok status':          (res) => [200, 301, 302].includes(res.status),
      '[app] < 1.5s':             (res) => res.timings.duration < 1500,
    });
    sleep(2);
  });

  sleep(1);
}
