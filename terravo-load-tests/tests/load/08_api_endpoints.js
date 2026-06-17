/**
 * TEST 8: API Endpoints Load Test (adapted for live app)
 * Goal: Hit all confirmed API endpoints under 100 concurrent users
 *       Tests both auth-required endpoints (expect 401) and public routes
 * Users: Ramp to 100 concurrent
 * Duration: ~8 minutes
 * Run: k6 run tests\load\08_api_endpoints.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const apiErrorRate   = new Rate('api_errors');
const readDuration   = new Trend('api_read_duration');
const authApiDur     = new Trend('auth_api_duration');
const healthDur      = new Trend('health_duration');

export const options = {
  stages: [
    { duration: '1m',  target: 20  },
    { duration: '2m',  target: 100 },
    { duration: '3m',  target: 100 },
    { duration: '1m',  target: 0   },
  ],
  thresholds: {
    http_req_failed:   ['rate<0.60'],
    health_duration:   ['p(95)<500'],    // Health must stay fast
    api_read_duration: ['p(95)<2000'],
  },
};

const APP = 'https://app.terravo.cc';

// Confirmed real API endpoints from discovery
// 401 = exists, auth required | 200 = public
const AUTH_REQUIRED_ENDPOINTS = [
  '/api/users',
  '/api/dashboard',
  '/api/projects',
  '/api/settings',
  '/api/notifications',
  '/api/search',
];

// Public SPA routes (200 HTML)
const PUBLIC_APP_ROUTES = [
  '/',
  '/login',
  '/auth/login',
  '/workspace',
  '/auth/signin',
];

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

export default function () {
  // ── 1. Health check (real JSON endpoint) ──────────────────────────────────
  group('Health Check', () => {
    const r = http.get(`${APP}/health`);
    healthDur.add(r.timings.duration);
    check(r, {
      'health 200':      (res) => res.status === 200,
      'health db ok':    (res) => { try { return JSON.parse(res.body).db === 'ok'; } catch { return false; } },
      'health < 500ms':  (res) => res.timings.duration < 500,
    });
  });

  sleep(0.3);

  // ── 2. Auth-protected API endpoints (expect 401) ──────────────────────────
  group('Auth-Required API', () => {
    // Round-robin through protected endpoints
    const ep = AUTH_REQUIRED_ENDPOINTS[__VU % AUTH_REQUIRED_ENDPOINTS.length];
    const r  = http.get(`${APP}${ep}`);
    authApiDur.add(r.timings.duration);

    const ok = check(r, {
      [`${ep} returns 401`]:    (res) => res.status === 401,
      [`${ep} not 500`]:        (res) => res.status < 500,
      [`${ep} has JSON body`]:  (res) => { try { return !!JSON.parse(res.body).message; } catch { return false; } },
      [`${ep} < 2s`]:           (res) => res.timings.duration < 2000,
    });
    apiErrorRate.add(!ok);
  });

  sleep(0.3);

  // ── 3. Public SPA routes ──────────────────────────────────────────────────
  group('Public App Routes', () => {
    const route = PUBLIC_APP_ROUTES[__VU % PUBLIC_APP_ROUTES.length];
    const r     = http.get(`${APP}${route}`);
    readDuration.add(r.timings.duration);

    const ok = check(r, {
      'public route 200':   (res) => res.status === 200,
      'public has HTML':    (res) => res.body && res.body.includes('<html'),
      'public < 2s':        (res) => res.timings.duration < 2000,
    });
    apiErrorRate.add(!ok);
  });

  sleep(0.5);

  // ── 4. Auth login API (10% of VUs) ────────────────────────────────────────
  if (__VU % 10 === 0) {
    group('Auth Login API', () => {
      const r = http.post(
        `${APP}/api/auth/login`,
        JSON.stringify({ email: `vu${__VU}@test.com`, password: 'test123' }),
        { headers: CSRF_HEADERS }
      );
      authApiDur.add(r.timings.duration);
      check(r, {
        'login CSRF ok':   (res) => res.status !== 403,
        'login not 500':   (res) => res.status < 500,
      });
    });
    sleep(0.5);
  }

  sleep(1);
}

export function handleSummary(data) {
  const healthP95  = (data.metrics.health_duration?.values['p(95)']   ?? 0).toFixed(0);
  const apiP95     = (data.metrics.auth_api_duration?.values['p(95)'] ?? 0).toFixed(0);
  const readP95    = (data.metrics.api_read_duration?.values['p(95)'] ?? 0).toFixed(0);
  const errPct     = ((data.metrics.api_errors?.values?.rate          ?? 0) * 100).toFixed(1);
  const failPct    = ((data.metrics.http_req_failed?.values?.rate     ?? 0) * 100).toFixed(1);
  const rps        = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);
  const total      = data.metrics.http_reqs?.values?.count ?? 0;

  return {
    stdout: `
┌──────────────────────────────────────────────────────┐
│            API ENDPOINTS TEST RESULTS (08)            │
├──────────────────────────────────────────────────────┤
│ Total requests:     ${String(total).padEnd(34)}│
│ Throughput:         ${String(rps + ' req/s').padEnd(34)}│
│ Health p95:         ${String(healthP95 + 'ms').padEnd(34)}│
│ Auth API p95:       ${String(apiP95 + 'ms').padEnd(34)}│
│ Public routes p95:  ${String(readP95 + 'ms').padEnd(34)}│
│ API error rate:     ${String(errPct + '%').padEnd(34)}│
│ HTTP fail rate:     ${String(failPct + '%').padEnd(34)}│
└──────────────────────────────────────────────────────┘
`,
  };
}
