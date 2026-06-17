/**
 * TEST 9: DB Write Stress via Registration (adapted for live app)
 * Goal: Hammer the registration endpoint (DB INSERT) under heavy concurrency
 *       Each VU attempts to register a unique account — pure write load
 *       Also stresses the auth/login write path concurrently
 * Users: Ramp to 80 concurrent writers
 * Duration: ~10 minutes
 * Run: k6 run tests\load\09_db_write_stress.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const writeErrors    = new Rate('write_errors');
const signupDuration = new Trend('signup_duration');
const loginDuration  = new Trend('login_write_duration');
const totalWrites    = new Counter('total_writes');

export const options = {
  stages: [
    { duration: '1m',  target: 10 },
    { duration: '2m',  target: 40 },
    { duration: '3m',  target: 80 },
    { duration: '2m',  target: 80 },
    { duration: '2m',  target: 0  },
  ],
  thresholds: {
    http_req_failed:  ['rate<0.70'],
    write_errors:     ['rate<0.70'],
    signup_duration:  ['p(95)<10000'],
  },
};

const APP = 'https://app.terravo.cc';

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

export default function () {
  // ── Registration — unique user per VU per iteration (DB INSERT) ────────────
  group('User Registration (DB Write)', () => {
    const uniqueEmail = `loadtest_${__VU}_${__ITER}_${Date.now()}@terravo-test.cc`;
    const r = http.post(
      `${APP}/api/auth/register`,
      JSON.stringify({ email: uniqueEmail, password: 'TestPass123!', name: `LT User ${__VU}` }),
      { headers: CSRF_HEADERS }
    );

    signupDuration.add(r.timings.duration);
    totalWrites.add(1);

    const ok = check(r, {
      'register CSRF accepted': (res) => res.status !== 403,
      'register not 500':       (res) => res.status < 500,
      'register < 10s':         (res) => res.timings.duration < 10000,
      'register processed':     (res) => [200, 201, 400, 409, 422, 429].includes(res.status),
    });
    writeErrors.add(!ok);
  });

  sleep(1);

  // ── Login — concurrent write to auth session / token store ─────────────────
  group('Login Write (Session DB)', () => {
    const r = http.post(
      `${APP}/api/auth/login`,
      JSON.stringify({ email: `writer${__VU}@terravo.cc`, password: 'TestPass123!' }),
      { headers: CSRF_HEADERS }
    );

    loginDuration.add(r.timings.duration);
    totalWrites.add(1);

    const ok = check(r, {
      'login CSRF accepted': (res) => res.status !== 403,
      'login not 500':       (res) => res.status < 500,
      'login < 10s':         (res) => res.timings.duration < 10000,
    });
    writeErrors.add(!ok);
  });

  sleep(2);
}

export function handleSummary(data) {
  const total     = data.metrics.total_writes?.values?.count ?? 0;
  const errPct    = ((data.metrics.write_errors?.values?.rate    ?? 0) * 100).toFixed(1);
  const failPct   = ((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(1);
  const signP95   = (data.metrics.signup_duration?.values['p(95)']  ?? 0).toFixed(0);
  const loginP95  = (data.metrics.login_write_duration?.values['p(95)'] ?? 0).toFixed(0);
  const rps       = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);

  return {
    stdout: `
┌──────────────────────────────────────────────────────┐
│           DB WRITE STRESS TEST RESULTS (09)           │
├──────────────────────────────────────────────────────┤
│ Total writes:       ${String(total).padEnd(34)}│
│ Throughput:         ${String(rps + ' req/s').padEnd(34)}│
│ Register p95:       ${String(signP95 + 'ms').padEnd(34)}│
│ Login p95:          ${String(loginP95 + 'ms').padEnd(34)}│
│ Write error rate:   ${String(errPct + '%').padEnd(34)}│
│ HTTP fail rate:     ${String(failPct + '%').padEnd(34)}│
└──────────────────────────────────────────────────────┘
`,
  };
}
