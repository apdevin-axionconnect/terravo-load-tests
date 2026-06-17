/**
 * TEST 14: API & Auth System Stress Test
 * Goal: Stress the REAL confirmed API endpoints under load:
 *   - /health              — DB health check (real JSON endpoint)
 *   - /api/auth/login      — Auth endpoint with correct CSRF headers
 *   - /api/auth/register   — Registration endpoint with CSRF headers
 *   - /api/users           — Protected API (tests 401 handling under load)
 *   - /api/dashboard       — Protected API
 *   - /api/projects        — Protected API
 *   - /api/settings        — Protected API
 *   - /api/notifications   — Protected API
 *   - /api/search          — Protected API
 *
 * The app uses CSRF protection — we include Origin + Referer headers.
 * 401 responses are expected and CORRECT for protected routes without a token.
 * This test measures: can the auth/API layer handle concurrent load without 500s?
 *
 * Users: Ramp to 150 concurrent
 * Duration: ~10 minutes
 * Run: k6 run tests\load\14_api_auth_stress.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const authErrorRate   = new Rate('auth_errors');    // unexpected errors (not 401/403)
const healthDuration  = new Trend('health_duration');
const authDuration    = new Trend('auth_duration');
const apiDuration     = new Trend('api_duration');
const totalRequests   = new Counter('total_api_reqs');

export const options = {
  stages: [
    { duration: '1m',  target: 25  },  // Warm up
    { duration: '2m',  target: 75  },  // Moderate
    { duration: '3m',  target: 150 },  // Heavy load
    { duration: '2m',  target: 150 },  // Sustain
    { duration: '2m',  target: 0   },  // Recovery
  ],
  thresholds: {
    http_req_failed:  ['rate<0.05'],    // <5% unexpected failures
    auth_errors:      ['rate<0.05'],
    health_duration:  ['p(95)<500'],    // Health check should be fast
    auth_duration:    ['p(95)<2000'],   // Auth layer < 2s even under load
    api_duration:     ['p(95)<1500'],   // API responses < 1.5s
  },
};

const APP = 'https://app.terravo.cc';

// CSRF headers — required by the app, discovered from endpoint probe
const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

// Protected API endpoints confirmed to exist (return 401, not 404)
const PROTECTED_ENDPOINTS = [
  '/api/users',
  '/api/dashboard',
  '/api/projects',
  '/api/settings',
  '/api/notifications',
  '/api/search',
];

export default function () {
  // ── 1. Health check — real DB health endpoint ──────────────────────────────
  group('Health Check', () => {
    const res = http.get(`${APP}/health`);
    healthDuration.add(res.timings.duration);
    totalRequests.add(1);

    const ok = check(res, {
      'health status 200':    (r) => r.status === 200,
      'health has status ok': (r) => {
        try { return JSON.parse(r.body).status === 'ok'; } catch { return false; }
      },
      'health db ok':         (r) => {
        try { return JSON.parse(r.body).db === 'ok'; } catch { return false; }
      },
      'health < 500ms':       (r) => r.timings.duration < 500,
    });
    authErrorRate.add(!ok);
  });

  sleep(0.5);

  // ── 2. Auth endpoint stress — CSRF-aware login attempt ────────────────────
  group('Auth Login Endpoint', () => {
    // Use unique emails per VU/iteration — tests bcrypt+DB lookup under load
    const payload = JSON.stringify({
      email:    `loadtest_vu${__VU}@example.com`,
      password: 'WrongPasswordOnPurpose123!',
    });

    const res = http.post(`${APP}/api/auth/login`, payload, { headers: CSRF_HEADERS });
    authDuration.add(res.timings.duration);
    totalRequests.add(1);

    // Expect 401 (wrong creds) or 429 (rate limit) — both are correct behaviour
    const ok = check(res, {
      'auth not 500':         (r) => r.status < 500,
      'auth CSRF accepted':   (r) => r.status !== 403,  // 403 = CSRF still failing
      'auth responds < 2s':   (r) => r.timings.duration < 2000,
    });
    authErrorRate.add(!ok);
  });

  sleep(0.5);

  // ── 3. Registration endpoint under load ───────────────────────────────────
  // Only 20% of VUs hit register — mirrors real signup:login ratio
  if (__VU % 5 === 0) {
    group('Auth Register Endpoint', () => {
      const payload = JSON.stringify({
        email:    `regtest_vu${__VU}_it${__ITER}@example.com`,
        password: 'TestPass123!',
        name:     `Load Test User ${__VU}`,
      });

      const res = http.post(`${APP}/api/auth/register`, payload, { headers: CSRF_HEADERS });
      authDuration.add(res.timings.duration);
      totalRequests.add(1);

      check(res, {
        'register not 500':       (r) => r.status < 500,
        'register CSRF accepted': (r) => r.status !== 403,
        'register < 3s':          (r) => r.timings.duration < 3000,
      });
    });

    sleep(0.5);
  }

  // ── 4. Protected API endpoints — test 401 handling under load ─────────────
  // Each VU hits a different endpoint (round-robin) to spread the load
  group('Protected API Endpoints', () => {
    const ep  = PROTECTED_ENDPOINTS[__VU % PROTECTED_ENDPOINTS.length];
    const res = http.get(`${APP}${ep}`, { headers: { 'Content-Type': 'application/json' } });

    apiDuration.add(res.timings.duration);
    totalRequests.add(1);

    const ok = check(res, {
      [`${ep} returns 401`]:    (r) => r.status === 401,   // Correct — no token
      [`${ep} not 500`]:        (r) => r.status < 500,
      [`${ep} has message`]:    (r) => {
        try { return !!JSON.parse(r.body).message; } catch { return false; }
      },
      [`${ep} < 1.5s`]:         (r) => r.timings.duration < 1500,
    });
    authErrorRate.add(!ok);
  });

  sleep(1);
}

export function handleSummary(data) {
  const healthP95 = (data.metrics.health_duration?.values['p(95)']  ?? 0).toFixed(0);
  const authP95   = (data.metrics.auth_duration?.values['p(95)']    ?? 0).toFixed(0);
  const apiP95    = (data.metrics.api_duration?.values['p(95)']     ?? 0).toFixed(0);
  const errRate   = ((data.metrics.auth_errors?.values?.rate ?? 0) * 100).toFixed(2);
  const total     = data.metrics.total_api_reqs?.values?.count ?? 0;
  const failRate  = ((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2);
  const throughput= (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);

  return {
    stdout: `
╔══════════════════════════════════════════════════════╗
║        TERRAVO — API & AUTH STRESS RESULTS           ║
╠══════════════════════════════════════════════════════╣
║  Endpoints tested:                                   ║
║    /health + /api/auth/login + /api/auth/register    ║
║    /api/users /api/dashboard /api/projects           ║
║    /api/settings /api/notifications /api/search      ║
╠══════════════════════════════════════════════════════╣
║  Total API requests: ${String(total).padEnd(33)}║
║  Throughput:         ${String(throughput + ' req/s').padEnd(33)}║
║  HTTP fail rate:     ${String(failRate + '%').padEnd(33)}║
║  Auth error rate:    ${String(errRate + '%').padEnd(33)}║
╠══════════════════════════════════════════════════════╣
║  Health check p95:   ${String(healthP95 + 'ms').padEnd(33)}║
║  Auth endpoint p95:  ${String(authP95 + 'ms').padEnd(33)}║
║  Protected API p95:  ${String(apiP95 + 'ms').padEnd(33)}║
╚══════════════════════════════════════════════════════╝
`,
  };
}
