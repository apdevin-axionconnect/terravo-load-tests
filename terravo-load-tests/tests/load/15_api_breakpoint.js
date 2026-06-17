/**
 * TEST 15: API Breaking Point Test
 * Goal: Find the EXACT VU count where the API layer starts degrading
 *       We know from test 14 that 150 VUs causes 50% failures.
 *       This test climbs slowly to pinpoint the threshold.
 *
 * Endpoints: /health + /api/auth/login + protected APIs
 * Users: Ramp 5 → 10 → 20 → 30 → 40 → 50 → 75 → 100 (slow steps)
 * Duration: ~16 minutes
 * Run: k6 run tests\load\15_api_breakpoint.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const errorRate      = new Rate('api_error_rate');
const healthDur      = new Trend('health_dur');
const authDur        = new Trend('auth_dur');
const protectedDur   = new Trend('protected_dur');
const reqCount       = new Counter('req_count');

export const options = {
  stages: [
    { duration: '1m',  target: 5   },  // Baseline — should be clean
    { duration: '1m',  target: 10  },  // Step 1
    { duration: '1m',  target: 20  },  // Step 2
    { duration: '1m',  target: 30  },  // Step 3
    { duration: '1m',  target: 40  },  // Step 4
    { duration: '1m',  target: 50  },  // Step 5 — likely still OK
    { duration: '2m',  target: 50  },  // Hold at 50
    { duration: '1m',  target: 75  },  // Step 6 — watch for degradation
    { duration: '2m',  target: 75  },  // Hold at 75
    { duration: '1m',  target: 100 },  // Step 7 — near breaking point
    { duration: '2m',  target: 100 },  // Hold at 100
    { duration: '2m',  target: 0   },  // Recovery
  ],
  thresholds: {
    // Intentionally lenient — we're observing not enforcing
    http_req_failed:  ['rate<0.50'],
    api_error_rate:   ['rate<0.50'],
    health_dur:       ['p(95)<1000'],
  },
};

const APP = 'https://app.terravo.cc';

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

const PROTECTED = [
  '/api/users',
  '/api/dashboard',
  '/api/projects',
  '/api/settings',
  '/api/notifications',
  '/api/search',
];

export default function () {
  // Health — should stay green throughout
  group('Health', () => {
    const r = http.get(`${APP}/health`);
    healthDur.add(r.timings.duration);
    reqCount.add(1);
    check(r, {
      'health 200':      (res) => res.status === 200,
      'health db ok':    (res) => { try { return JSON.parse(res.body).db === 'ok'; } catch { return false; } },
      'health < 500ms':  (res) => res.timings.duration < 500,
    });
  });

  sleep(0.3);

  // Auth login — the bcrypt bottleneck
  group('Auth Login', () => {
    const r = http.post(
      `${APP}/api/auth/login`,
      JSON.stringify({ email: `vu${__VU}@probe.com`, password: 'probe123' }),
      { headers: CSRF_HEADERS }
    );
    authDur.add(r.timings.duration);
    reqCount.add(1);
    const ok = check(r, {
      'auth not 500':    (res) => res.status < 500,
      'auth CSRF ok':    (res) => res.status !== 403,
      'auth < 5s':       (res) => res.timings.duration < 5000,
    });
    errorRate.add(!ok);
  });

  sleep(0.3);

  // Protected API middleware check
  group('Protected API', () => {
    const ep = PROTECTED[__VU % PROTECTED.length];
    const r  = http.get(`${APP}${ep}`);
    protectedDur.add(r.timings.duration);
    reqCount.add(1);
    const ok = check(r, {
      'api not 500':     (res) => res.status < 500,
      'api responds':    (res) => res.status !== 0,
      'api < 5s':        (res) => res.timings.duration < 5000,
    });
    errorRate.add(!ok);
  });

  sleep(1);
}

export function handleSummary(data) {
  const healthP95    = (data.metrics.health_dur?.values['p(95)']    ?? 0).toFixed(0);
  const authP95      = (data.metrics.auth_dur?.values['p(95)']      ?? 0).toFixed(0);
  const protectedP95 = (data.metrics.protected_dur?.values['p(95)'] ?? 0).toFixed(0);
  const authAvg      = (data.metrics.auth_dur?.values?.avg          ?? 0).toFixed(0);
  const errPct       = ((data.metrics.api_error_rate?.values?.rate  ?? 0) * 100).toFixed(1);
  const failPct      = ((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(1);
  const total        = data.metrics.req_count?.values?.count ?? 0;
  const rps          = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);

  return {
    stdout: `
╔══════════════════════════════════════════════════════╗
║         TERRAVO — API BREAKPOINT TEST RESULTS        ║
╠══════════════════════════════════════════════════════╣
║  Total requests:     ${String(total).padEnd(33)}║
║  Throughput:         ${String(rps + ' req/s').padEnd(33)}║
║  HTTP fail rate:     ${String(failPct + '%').padEnd(33)}║
║  API error rate:     ${String(errPct + '%').padEnd(33)}║
╠══════════════════════════════════════════════════════╣
║  Health p95:         ${String(healthP95 + 'ms').padEnd(33)}║
║  Auth login p95:     ${String(authP95 + 'ms').padEnd(33)}║
║  Auth login avg:     ${String(authAvg + 'ms').padEnd(33)}║
║  Protected API p95:  ${String(protectedP95 + 'ms').padEnd(33)}║
╠══════════════════════════════════════════════════════╣
║  NOTE: Check per-stage behaviour in JSON results.    ║
║  The VU count where p95 exceeds 2000ms is your limit.║
╚══════════════════════════════════════════════════════╝
`,
  };
}
