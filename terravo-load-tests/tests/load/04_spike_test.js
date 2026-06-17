/**
 * TEST 4: Spike Test — Sudden Traffic Burst
 * Goal: Simulate a viral moment / marketing campaign launch
 * Users: Jump from 5 → 150 instantly, back to 5
 * Duration: ~5 minutes
 * Run: k6 run tests\load\04_spike_test.js
 *
 * WATCH FOR:
 *   - Time to recover after spike drops
 *   - Whether CDN/cache absorbs the spike
 *   - Errors during the spike window
 */

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 5   },   // Normal baseline
    { duration: '10s', target: 150 },   // SPIKE — sudden surge
    { duration: '1m',  target: 150 },   // Hold the spike
    { duration: '10s', target: 5   },   // Drop back
    { duration: '1m',  target: 5   },   // Recovery: is performance restored?
    { duration: '30s', target: 0   },
  ],
  thresholds: {
    http_req_failed:   ['rate<0.10'],   // Allow up to 10% errors during spike
    http_req_duration: ['p(95)<4000'],
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

export default function () {
  // Marketing site spike (main public landing page)
  let r = http.get(MARKETING, { tags: { site: 'marketing', phase: 'spike' } });
  check(r, {
    '[marketing] alive':          (res) => res.status !== 0,
    '[marketing] not 5xx':        (res) => res.status < 500,
    '[marketing] time < 4s':      (res) => res.timings.duration < 4000,
  });
  sleep(0.5);

  // App spike
  r = http.get(APP, { tags: { site: 'app', phase: 'spike' } });
  check(r, {
    '[app] alive':                (res) => res.status !== 0,
    '[app] not 5xx':              (res) => res.status < 500,
    '[app] time < 4s':            (res) => res.timings.duration < 4000,
  });
  sleep(0.5);
}
