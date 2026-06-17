/**
 * TEST 2: Baseline Load Test
 * Goal: Normal expected traffic simulation
 * Users: Ramp to 20 concurrent
 * Duration: ~3.5 minutes
 * Run: k6 run tests\load\02_baseline_load.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 5  },   // Warm up
    { duration: '1m',  target: 20 },   // Normal load
    { duration: '1m',  target: 20 },   // Sustain
    { duration: '30s', target: 0  },   // Ramp down
  ],
  thresholds: {
    http_req_failed:                         ['rate<0.01'],   // <1% errors
    http_req_duration:                       ['p(95)<1000'],  // 95% < 1s
    'http_req_duration{site:marketing}':     ['p(95)<800'],
    'http_req_duration{site:app}':           ['p(95)<1000'],
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

export default function () {
  group('Marketing Site', () => {
    const r = http.get(MARKETING, { tags: { site: 'marketing' } });
    check(r, {
      'status 200':           (res) => res.status === 200,
      'response < 800ms':     (res) => res.timings.duration < 800,
      'body not empty':       (res) => res.body && res.body.length > 100,
    });
    sleep(2);
  });

  group('App Platform', () => {
    const r = http.get(APP, { tags: { site: 'app' } });
    check(r, {
      'status OK':            (res) => [200, 301, 302, 304].includes(res.status),
      'response < 1s':        (res) => res.timings.duration < 1000,
    });
    sleep(2);
  });

  sleep(1);
}
