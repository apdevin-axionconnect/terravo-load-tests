/**
 * TEST 10: Login Storm (adapted for live app)
 * Goal: 100 users all hitting the login endpoint simultaneously
 *       Simulates a marketing email blast or viral moment
 *       Tests: CSRF handling, rate limiting, auth middleware at peak concurrency
 * Users: Spike to 100 concurrent
 * Duration: ~5 minutes
 * Run: k6 run tests\load\10_login_storm.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const loginReachRate   = new Rate('login_endpoint_reached');  // got non-403 response
const rateLimitedRate  = new Rate('rate_limited');             // got 429
const loginDuration    = new Trend('login_storm_duration');
const postLoginDur     = new Trend('post_login_page_dur');
const totalLogins      = new Counter('total_login_attempts');

export const options = {
  stages: [
    { duration: '10s', target: 10  },  // Normal
    { duration: '20s', target: 100 },  // STORM — fast ramp
    { duration: '2m',  target: 100 },  // Sustained storm
    { duration: '20s', target: 10  },  // Drop back
    { duration: '1m',  target: 10  },  // Recovery check
    { duration: '10s', target: 0   },
  ],
  thresholds: {
    http_req_failed:        ['rate<0.80'],
    login_storm_duration:   ['p(95)<15000'],
    post_login_page_dur:    ['p(95)<1000'],  // HTML page must still be fast
  },
};

const APP = 'https://app.terravo.cc';

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

export default function () {
  // ── Storm the login endpoint ───────────────────────────────────────────────
  group('Login Storm', () => {
    const r = http.post(
      `${APP}/api/auth/login`,
      JSON.stringify({
        email:    `stormuser${__VU % 50}@terravo.cc`,
        password: 'TestPass123!',
      }),
      { headers: CSRF_HEADERS }
    );

    loginDuration.add(r.timings.duration);
    totalLogins.add(1);

    const reached    = r.status !== 403 && r.status !== 0;
    const isLimited  = r.status === 429;

    loginReachRate.add(reached);
    rateLimitedRate.add(isLimited);

    check(r, {
      'login CSRF accepted':  (res) => res.status !== 403,
      'login not 500':        (res) => res.status < 500,
      'login not hung':       (res) => res.timings.duration < 15000,
    });

    // Respect rate limiting — back off
    if (isLimited) {
      const wait = parseInt(r.headers['Retry-After'] ?? '3', 10);
      sleep(wait);
      return;
    }
  });

  sleep(0.2);

  // ── Even during the storm, HTML pages must stay fast ──────────────────────
  group('App HTML During Storm', () => {
    const r = http.get(`${APP}/login`);
    postLoginDur.add(r.timings.duration);
    check(r, {
      'login page still up':     (res) => res.status === 200,
      'login page still fast':   (res) => res.timings.duration < 1000,
    });
  });

  sleep(1);
}

export function handleSummary(data) {
  const stormP95    = (data.metrics.login_storm_duration?.values['p(95)']  ?? 0).toFixed(0);
  const pageP95     = (data.metrics.post_login_page_dur?.values['p(95)']   ?? 0).toFixed(0);
  const reachPct    = ((data.metrics.login_endpoint_reached?.values?.rate  ?? 0) * 100).toFixed(1);
  const limitedPct  = ((data.metrics.rate_limited?.values?.rate            ?? 0) * 100).toFixed(1);
  const failPct     = ((data.metrics.http_req_failed?.values?.rate         ?? 0) * 100).toFixed(1);
  const total       = data.metrics.total_login_attempts?.values?.count ?? 0;
  const peakVUs     = data.metrics.vus_max?.values?.max ?? 0;
  const rps         = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);

  const rateLimitStatus = parseFloat(limitedPct) > 0
    ? `✅ Rate limiting active (${limitedPct}% limited)`
    : `⚠️  No 429s seen — rate limiter may not be configured`;

  return {
    stdout: `
┌──────────────────────────────────────────────────────┐
│             LOGIN STORM TEST RESULTS (10)             │
├──────────────────────────────────────────────────────┤
│ Peak VUs:           ${String(peakVUs).padEnd(34)}│
│ Total login hits:   ${String(total).padEnd(34)}│
│ Throughput:         ${String(rps + ' req/s').padEnd(34)}│
│ Login p95:          ${String(stormP95 + 'ms').padEnd(34)}│
│ HTML page p95:      ${String(pageP95 + 'ms').padEnd(34)}│
│ Login endpoint hit: ${String(reachPct + '%').padEnd(34)}│
│ HTTP fail rate:     ${String(failPct + '%').padEnd(34)}│
├──────────────────────────────────────────────────────┤
│ ${rateLimitStatus.padEnd(53)}│
└──────────────────────────────────────────────────────┘
`,
  };
}
