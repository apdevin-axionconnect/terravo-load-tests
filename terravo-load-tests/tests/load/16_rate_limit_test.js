/**
 * TEST 16: Rate Limiter & Security Stress Test
 * Goal: Verify rate limiting works correctly under load
 *   - Does the app return 429 Too Many Requests?
 *   - At what request rate does limiting kick in?
 *   - Does it recover gracefully after backing off?
 *   - Is CSRF protection consistent at scale?
 *
 * Users: 20 VUs hammering auth endpoints as fast as possible
 * Duration: ~6 minutes
 * Run: k6 run tests\load\16_rate_limit_test.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Counter, Trend } from 'k6/metrics';

const rateLimitHits  = new Rate('rate_limited');       // 429 responses
const csrfBlocked    = new Rate('csrf_blocked');        // 403 responses
const authSuccessful = new Rate('auth_successful');     // 200/401 (endpoint reached)
const responseDur    = new Trend('response_duration');
const reqCounter     = new Counter('total_requests');

export const options = {
  stages: [
    { duration: '30s', target: 5  },   // Gentle — establish baseline
    { duration: '30s', target: 20 },   // Ramp up fast
    { duration: '2m',  target: 20 },   // Sustain — watch for 429s
    { duration: '30s', target: 5  },   // Back off — does limit reset?
    { duration: '1m',  target: 5  },   // Recovery window
    { duration: '30s', target: 20 },   // Hit again — does it re-limit?
    { duration: '1m',  target: 0  },
  ],
  thresholds: {
    // We WANT to see 429s — that means rate limiting is working
    // Fail only if we see unexpected 500s
    http_req_failed:  ['rate<0.60'],  // Allow high failure — 429 is expected
    response_duration:['p(95)<5000'],
  },
};

const APP = 'https://app.terravo.cc';

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

// No CSRF headers — should get 403
const NO_CSRF_HEADERS = {
  'Content-Type': 'application/json',
};

export default function () {
  // ── 1. Auth endpoint WITH correct CSRF headers ────────────────────────────
  group('Auth With CSRF', () => {
    const r = http.post(
      `${APP}/api/auth/login`,
      JSON.stringify({ email: `ratelimit_vu${__VU}@test.com`, password: 'test' }),
      { headers: CSRF_HEADERS }
    );

    responseDur.add(r.timings.duration);
    reqCounter.add(1);

    const is429 = r.status === 429;
    const is403 = r.status === 403;
    const isOk  = r.status === 200 || r.status === 401 || r.status === 422;

    rateLimitHits.add(is429);
    csrfBlocked.add(is403);
    authSuccessful.add(isOk);

    check(r, {
      'auth CSRF: reached endpoint':   () => isOk || is429,
      'auth CSRF: no unexpected 500':  () => r.status < 500 || r.status === 503,
    });

    if (is429) {
      // Respect the rate limit — back off before retrying
      const retryAfter = parseInt(r.headers['Retry-After'] ?? '2', 10);
      sleep(retryAfter > 0 ? retryAfter : 2);
      return;
    }
  });

  sleep(0.1); // Minimal think time — we're intentionally hammering

  // ── 2. Auth endpoint WITHOUT CSRF headers ─────────────────────────────────
  group('Auth Without CSRF', () => {
    const r = http.post(
      `${APP}/api/auth/login`,
      JSON.stringify({ email: `noCsrf_vu${__VU}@test.com`, password: 'test' }),
      { headers: NO_CSRF_HEADERS }
    );

    responseDur.add(r.timings.duration);
    reqCounter.add(1);

    csrfBlocked.add(r.status === 403);

    check(r, {
      'no-CSRF gets 403':    () => r.status === 403,
      'CSRF msg in body':    () => {
        try { return r.body.includes('CSRF'); } catch { return false; }
      },
    });
  });

  sleep(0.1);

  // ── 3. Rapid-fire health check — should never rate-limit ──────────────────
  group('Health Rapid Fire', () => {
    const r = http.get(`${APP}/health`);
    reqCounter.add(1);
    check(r, {
      'health always 200':   () => r.status === 200,
      'health never 429':    () => r.status !== 429,
    });
  });

  sleep(0.5);
}

export function handleSummary(data) {
  const ratePct  = ((data.metrics.rate_limited?.values?.rate     ?? 0) * 100).toFixed(1);
  const csrfPct  = ((data.metrics.csrf_blocked?.values?.rate     ?? 0) * 100).toFixed(1);
  const authPct  = ((data.metrics.auth_successful?.values?.rate  ?? 0) * 100).toFixed(1);
  const p95      = (data.metrics.response_duration?.values['p(95)'] ?? 0).toFixed(0);
  const total    = data.metrics.total_requests?.values?.count ?? 0;
  const rps      = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);

  const rateLimitStatus = parseFloat(ratePct) > 0
    ? `✅ Active (${ratePct}% requests limited)`
    : `⚠️  Not triggered (no 429s seen)`;

  const csrfStatus = parseFloat(csrfPct) > 30
    ? `✅ Enforced (${csrfPct}% requests blocked)`
    : `⚠️  Inconsistent (${csrfPct}% blocked)`;

  return {
    stdout: `
╔══════════════════════════════════════════════════════╗
║        TERRAVO — RATE LIMIT & SECURITY RESULTS       ║
╠══════════════════════════════════════════════════════╣
║  Total requests:     ${String(total).padEnd(33)}║
║  Throughput:         ${String(rps + ' req/s').padEnd(33)}║
║  Response p95:       ${String(p95 + 'ms').padEnd(33)}║
╠══════════════════════════════════════════════════════╣
║  Rate Limiting:      ${String(rateLimitStatus).padEnd(33)}║
║  CSRF Protection:    ${String(csrfStatus).padEnd(33)}║
║  Auth reached:       ${String(authPct + '% of requests').padEnd(33)}║
╚══════════════════════════════════════════════════════╝
`,
  };
}
