/**
 * TEST 17: Realistic User Journey Test
 * Goal: Simulate what a real visitor actually does:
 *   1. Land on marketing homepage
 *   2. Browse a few pages
 *   3. Navigate to the app
 *   4. Hit the login page
 *   5. Attempt auth API
 *   6. Browse app pages (unauthenticated SPA routes)
 *
 * This blends all confirmed working endpoints into a realistic
 * traffic pattern — closest to what real user load looks like.
 *
 * Users: Ramp to 75 concurrent
 * Duration: ~8 minutes
 * Run: k6 run tests\load\17_realistic_journey.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const journeyErrors  = new Rate('journey_errors');
const mktDuration    = new Trend('marketing_journey_dur');
const appDuration    = new Trend('app_journey_dur');
const apiDuration    = new Trend('api_journey_dur');
const completedJourneys = new Counter('completed_journeys');

export const options = {
  stages: [
    { duration: '1m',  target: 15 },   // Warm up
    { duration: '2m',  target: 75 },   // Ramp to peak
    { duration: '3m',  target: 75 },   // Sustain peak
    { duration: '2m',  target: 0  },   // Ramp down
  ],
  thresholds: {
    http_req_failed:      ['rate<0.05'],
    journey_errors:       ['rate<0.10'],
    marketing_journey_dur:['p(95)<1000'],
    app_journey_dur:      ['p(95)<1500'],
    api_journey_dur:      ['p(95)<3000'],
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

// SPA routes that serve HTML (confirmed 200 from discovery)
const APP_PAGES = [
  '/',
  '/login',
  '/auth/login',
  '/auth/signin',
  '/workspace',
];

// Marketing pages to browse
const MKT_PAGES = [
  '/',
  '/pricing',
  '/features',
  '/about',
  '/blog',
];

export default function () {
  let journeyOk = true;

  // ── Phase 1: Marketing site visit ─────────────────────────────────────────
  group('Marketing Visit', () => {
    // Homepage
    let r = http.get(MARKETING, { tags: { phase: 'marketing' } });
    mktDuration.add(r.timings.duration);
    const ok1 = check(r, {
      'mkt homepage 200':   (res) => res.status === 200,
      'mkt has HTML':       (res) => res.body && res.body.includes('<html'),
      'mkt < 1s':           (res) => res.timings.duration < 1000,
    });
    if (!ok1) journeyOk = false;

    sleep(2); // User reads homepage

    // Browse one more marketing page (simulate scrolling, clicking nav)
    const mktPage = MKT_PAGES[(__VU + __ITER) % MKT_PAGES.length];
    r = http.get(`${MARKETING}${mktPage}`, { tags: { phase: 'marketing' } });
    mktDuration.add(r.timings.duration);
    check(r, {
      'mkt page not 500':  (res) => res.status < 500,
      'mkt page < 1s':     (res) => res.timings.duration < 1000,
    });

    sleep(3); // User reads content, decides to try the app
  });

  // ── Phase 2: Navigate to app ───────────────────────────────────────────────
  group('App Navigation', () => {
    // Land on app homepage
    let r = http.get(APP, { tags: { phase: 'app' } });
    appDuration.add(r.timings.duration);
    check(r, {
      'app loads':          (res) => [200, 301, 302].includes(res.status),
      'app < 1.5s':         (res) => res.timings.duration < 1500,
    });

    sleep(1);

    // Hit login page (SPA route)
    r = http.get(`${APP}/login`, { tags: { phase: 'app' } });
    appDuration.add(r.timings.duration);
    check(r, {
      'login page 200':     (res) => res.status === 200,
      'login page < 1.5s':  (res) => res.timings.duration < 1500,
    });

    sleep(2); // User fills in login form
  });

  // ── Phase 3: Auth attempt ──────────────────────────────────────────────────
  group('Auth Attempt', () => {
    const r = http.post(
      `${APP}/api/auth/login`,
      JSON.stringify({ email: `visitor${__VU}@example.com`, password: 'wrongpass' }),
      { headers: CSRF_HEADERS, tags: { phase: 'auth' } }
    );
    apiDuration.add(r.timings.duration);
    const ok = check(r, {
      'auth not 500':       (res) => res.status < 500,
      'auth CSRF accepted': (res) => res.status !== 403,
      'auth < 3s':          (res) => res.timings.duration < 3000,
    });
    if (!ok) journeyOk = false;
    journeyErrors.add(!ok);

    sleep(1);
  });

  // ── Phase 4: Browse app pages post-auth-attempt ───────────────────────────
  group('App Browse', () => {
    const appPage = APP_PAGES[__VU % APP_PAGES.length];
    const r = http.get(`${APP}${appPage}`, { tags: { phase: 'app_browse' } });
    appDuration.add(r.timings.duration);
    check(r, {
      'app browse not 500': (res) => res.status < 500,
      'app browse < 1.5s':  (res) => res.timings.duration < 1500,
    });

    sleep(1);

    // Check health endpoint (background app health ping)
    const health = http.get(`${APP}/health`);
    check(health, {
      'health ok during journey': (res) => res.status === 200,
    });
  });

  if (journeyOk) completedJourneys.add(1);

  sleep(2); // User session ends
}

export function handleSummary(data) {
  const mktP95      = (data.metrics.marketing_journey_dur?.values['p(95)'] ?? 0).toFixed(0);
  const appP95      = (data.metrics.app_journey_dur?.values['p(95)']       ?? 0).toFixed(0);
  const apiP95      = (data.metrics.api_journey_dur?.values['p(95)']       ?? 0).toFixed(0);
  const errPct      = ((data.metrics.journey_errors?.values?.rate          ?? 0) * 100).toFixed(1);
  const failPct     = ((data.metrics.http_req_failed?.values?.rate         ?? 0) * 100).toFixed(1);
  const completed   = data.metrics.completed_journeys?.values?.count ?? 0;
  const rps         = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);
  const peakVUs     = data.metrics.vus_max?.values?.max ?? 0;

  return {
    stdout: `
╔══════════════════════════════════════════════════════╗
║       TERRAVO — REALISTIC USER JOURNEY RESULTS       ║
╠══════════════════════════════════════════════════════╣
║  Peak VUs:           ${String(peakVUs).padEnd(33)}║
║  Throughput:         ${String(rps + ' req/s').padEnd(33)}║
║  Completed journeys: ${String(completed).padEnd(33)}║
║  HTTP fail rate:     ${String(failPct + '%').padEnd(33)}║
║  Journey error rate: ${String(errPct + '%').padEnd(33)}║
╠══════════════════════════════════════════════════════╣
║  Marketing pages p95:${String(mktP95 + 'ms').padEnd(33)}║
║  App pages p95:      ${String(appP95 + 'ms').padEnd(33)}║
║  Auth API p95:       ${String(apiP95 + 'ms').padEnd(33)}║
╚══════════════════════════════════════════════════════╝
`,
  };
}
