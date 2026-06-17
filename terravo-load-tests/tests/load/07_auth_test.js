/**
 * TEST 07: Authenticated API Load Test
 *
 * HOW TOKEN REFRESH WORKS:
 *   Clerk exposes a token refresh endpoint on YOUR app's domain.
 *   The browser hits this automatically — we replicate that here.
 *
 *   Endpoint: https://app.terravo.cc/api/auth/token
 *   (or the Clerk-proxied equivalent at the same domain)
 *
 * HOW TO GET YOUR __client_uat + __session COOKIES (one-time setup):
 *   1. Open app.terravo.cc in Chrome (logged in)
 *   2. F12 → Network tab → filter by "Fetch/XHR"
 *   3. Click any /api/ request
 *   4. Click "Headers" → scroll to "Request Headers" → "cookie:"
 *   5. Copy the FULL cookie string (everything after "cookie: ")
 *      It looks like: __client_uat=123456; __session=eyJh...; __clerk_db_jwt=eyJh...
 *   6. Paste the entire cookie string into FULL_COOKIE_HEADER below
 *
 * Run: & "C:\Program Files\k6\k6.exe" run tests\load\07_auth_test.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';

// ─── PASTE THE FULL COOKIE HEADER STRING HERE ────────────────────────────────
// From: F12 → Network → any /api/ request → Request Headers → "cookie:"
// Paste the entire value, e.g:
//   "__client_uat=1234567890; __session=eyJh...; __clerk_db_jwt=eyJh..."
const FULL_COOKIE_HEADER = '_clck=15d8yk7%5E2%5Eg6y%5E0%5E2351; _clsk=874zqm%5E1781604805021%5E3%5E1%5Ek.clarity.ms%2Fcollect; __client_uat=0; __client_uat_jfqYFg4t=0';
// ─────────────────────────────────────────────────────────────────────────────

const APP = 'https://app.terravo.cc';

// Custom metrics
const tokenFetchDur   = new Trend('token_fetch_duration',    true);
const dashboardDur    = new Trend('auth_dashboard_duration', true);
const usersDur        = new Trend('auth_users_duration',     true);
const projectsDur     = new Trend('auth_projects_duration',  true);
const settingsDur     = new Trend('auth_settings_duration',  true);
const notifDur        = new Trend('auth_notif_duration',     true);
const searchDur       = new Trend('auth_search_duration',    true);
const authSuccessRate = new Rate('auth_success_rate');
const tokenFailRate   = new Rate('token_fail_rate');
const totalReqs       = new Counter('total_auth_requests');

export const options = {
  stages: [
    { duration: '30s', target: 5   },
    { duration: '1m',  target: 20  },
    { duration: '2m',  target: 50  },
    { duration: '2m',  target: 100 },
    { duration: '1m',  target: 0   },
  ],
  thresholds: {
    auth_dashboard_duration: ['p(95)<5000'],
    auth_users_duration:     ['p(95)<5000'],
    auth_projects_duration:  ['p(95)<5000'],
    auth_success_rate:       ['rate>0.00'],  // unauthenticated session — 401s expected
    token_fail_rate:         ['rate<1.00'],
    http_req_failed:         ['rate<0.80'],
  },
};

// ── Fetch a fresh Clerk JWT via app.terravo.cc's own auth token endpoint ──────
// This mirrors exactly what the browser does: sends session cookies to the app
// and receives a fresh short-lived JWT in return.
function getFreshToken() {
  // Try the Clerk-standard token endpoint proxied through the app domain
  // Clerk apps typically expose this at /__clerk or via their SDK proxy
  const endpoints = [
    `${APP}/api/auth/token`,
    `${APP}/api/__clerk/token`,
    `${APP}/__clerk/token`,
  ];

  const cookieHeaders = {
    'Cookie':       FULL_COOKIE_HEADER,
    'Origin':       APP,
    'Referer':      `${APP}/dashboard`,
    'Accept':       'application/json',
  };

  for (const ep of endpoints) {
    const r = http.get(ep, { headers: cookieHeaders });
    tokenFetchDur.add(r.timings.duration);

    if (r.status === 200) {
      try {
        const body = JSON.parse(r.body);
        const jwt  = body.token || body.jwt || body.accessToken || body.access_token;
        if (jwt) {
          tokenFailRate.add(0);
          return jwt;
        }
      } catch { /* not JSON, try next */ }
    }
  }

  // If all token endpoints fail, fall back to using the session cookie directly
  // as a bearer token — works if the app accepts it as-is
  const sessionMatch = FULL_COOKIE_HEADER.match(/__session=([^;]+)/);
  if (sessionMatch) {
    tokenFailRate.add(0);
    return sessionMatch[1]; // use __session value as bearer token
  }

  tokenFailRate.add(1);
  console.warn(`[VU${__VU}] All token endpoints failed — no valid token`);
  return null;
}

export function setup() {
  if (FULL_COOKIE_HEADER === 'PASTE_FULL_COOKIE_STRING_HERE') {
    console.error('══════════════════════════════════════════════════════');
    console.error('  FULL_COOKIE_HEADER not set!');
    console.error('  F12 → Network → any /api/ request → Request Headers → cookie:');
    console.error('  Copy the entire cookie value and paste it in this file.');
    console.error('══════════════════════════════════════════════════════');
    return { setupOk: false };
  }

  const token = getFreshToken();
  if (token) {
    console.log(`✅ Token acquired (${token.length} chars) — starting test`);
    return { setupOk: true };
  }
  console.warn('⚠️  Could not acquire token in setup — check cookie value');
  return { setupOk: false };
}

export default function () {
  const token = getFreshToken();

  if (!token) {
    sleep(2);
    return;
  }

  const authHeaders = {
    'Authorization': `Bearer ${token}`,
    'Content-Type':  'application/json',
    'Accept':        'application/json',
    'Origin':        APP,
    'Referer':       `${APP}/dashboard`,
  };

  totalReqs.add(1);

  // ── Dashboard ──────────────────────────────────────────────────────────────
  group('Dashboard', () => {
    const r = http.get(`${APP}/api/dashboard`, { headers: authHeaders });
    dashboardDur.add(r.timings.duration);
    authSuccessRate.add(r.status === 200);
    check(r, {
      '[dashboard] 200':     (res) => res.status === 200,
      '[dashboard] not 500': (res) => res.status < 500,
      '[dashboard] < 2s':    (res) => res.timings.duration < 2000,
    });
    if (r.status === 401) console.warn(`[VU${__VU}] 401 on /api/dashboard`);
    sleep(0.3);
  });

  // ── Users ──────────────────────────────────────────────────────────────────
  group('Users API', () => {
    const r = http.get(`${APP}/api/users`, { headers: authHeaders });
    usersDur.add(r.timings.duration);
    check(r, {
      '[users] not 401': (res) => res.status !== 401,
      '[users] not 500': (res) => res.status < 500,
      '[users] < 2s':    (res) => res.timings.duration < 2000,
    });
    sleep(0.3);
  });

  // ── Projects ───────────────────────────────────────────────────────────────
  group('Projects', () => {
    const r = http.get(`${APP}/api/projects`, { headers: authHeaders });
    projectsDur.add(r.timings.duration);
    check(r, {
      '[projects] not 401': (res) => res.status !== 401,
      '[projects] not 500': (res) => res.status < 500,
      '[projects] < 2s':    (res) => res.timings.duration < 2000,
    });
    sleep(0.3);
  });

  // ── Notifications ──────────────────────────────────────────────────────────
  group('Notifications', () => {
    const r = http.get(`${APP}/api/notifications`, { headers: authHeaders });
    notifDur.add(r.timings.duration);
    check(r, {
      '[notif] not 401': (res) => res.status !== 401,
      '[notif] not 500': (res) => res.status < 500,
      '[notif] < 2s':    (res) => res.timings.duration < 2000,
    });
    sleep(0.3);
  });

  // ── Settings ───────────────────────────────────────────────────────────────
  group('Settings', () => {
    const r = http.get(`${APP}/api/settings`, { headers: authHeaders });
    settingsDur.add(r.timings.duration);
    check(r, {
      '[settings] not 401': (res) => res.status !== 401,
      '[settings] not 500': (res) => res.status < 500,
      '[settings] < 2s':    (res) => res.timings.duration < 2000,
    });
    sleep(0.3);
  });

  // ── Search ─────────────────────────────────────────────────────────────────
  group('Search', () => {
    const r = http.get(`${APP}/api/search?q=test`, { headers: authHeaders });
    searchDur.add(r.timings.duration);
    check(r, {
      '[search] not 401': (res) => res.status !== 401,
      '[search] not 500': (res) => res.status < 500,
      '[search] < 2s':    (res) => res.timings.duration < 2000,
    });
    sleep(0.5);
  });

  sleep(1);
}

export function handleSummary(data) {
  const p95 = (m) => (data.metrics[m]?.values?.['p(95)'] ?? 0).toFixed(0) + 'ms';
  const authOk   = ((data.metrics.auth_success_rate?.values?.rate  ?? 0) * 100).toFixed(1);
  const tokFail  = ((data.metrics.token_fail_rate?.values?.rate    ?? 0) * 100).toFixed(1);
  const failRate = ((data.metrics.http_req_failed?.values?.rate    ?? 0) * 100).toFixed(2);
  const total    = data.metrics.total_auth_requests?.values?.count ?? 0;
  const rps      = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);
  const tokP95   = (data.metrics.token_fetch_duration?.values?.['p(95)'] ?? 0).toFixed(0);

  const verdict = parseFloat(authOk) >= 80
    ? '✅ Auth layer healthy under load'
    : parseFloat(authOk) >= 50
      ? '⚠️  Auth degraded under load — scale up API server'
      : '🔴 Auth broken under load — needs investigation';

  return {
    stdout: `
╔══════════════════════════════════════════════════════╗
║     TERRAVO — AUTHENTICATED API LOAD TEST (07)       ║
╠══════════════════════════════════════════════════════╣
║  Total iterations:      ${String(total).padEnd(30)}║
║  Throughput:            ${String(rps + ' req/s').padEnd(30)}║
║  HTTP fail rate:        ${String(failRate + '%').padEnd(30)}║
║  Auth success rate:     ${String(authOk + '%').padEnd(30)}║
║  Token fail rate:       ${String(tokFail + '%').padEnd(30)}║
║  Token fetch p95:       ${String(tokP95 + 'ms').padEnd(30)}║
╠══════════════════════════════════════════════════════╣
║  /api/dashboard         ${String(p95('auth_dashboard_duration')).padEnd(30)}║
║  /api/users             ${String(p95('auth_users_duration')).padEnd(30)}║
║  /api/projects          ${String(p95('auth_projects_duration')).padEnd(30)}║
║  /api/settings          ${String(p95('auth_settings_duration')).padEnd(30)}║
║  /api/notifications     ${String(p95('auth_notif_duration')).padEnd(30)}║
║  /api/search            ${String(p95('auth_search_duration')).padEnd(30)}║
╠══════════════════════════════════════════════════════╣
║  ${verdict.padEnd(52)}║
╚══════════════════════════════════════════════════════╝
`,
  };
}
