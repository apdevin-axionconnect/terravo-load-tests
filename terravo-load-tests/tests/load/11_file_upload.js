/**
 * TEST 11: Heavy Payload & Bandwidth Stress (adapted for live app)
 * Goal: Test app performance under heavy inbound traffic / large payloads
 *       Since the upload endpoint requires auth, this test:
 *   1. Hammers auth endpoint with large JSON bodies (simulates form spam)
 *   2. Tests large GET responses (downloads app JS bundles repeatedly)
 *   3. Measures bandwidth handling and server stability under data-heavy load
 * Users: Ramp to 50 concurrent
 * Duration: ~7 minutes
 * Run: k6 run tests\load\11_file_upload.js
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const uploadErrors    = new Rate('upload_errors');
const heavyDuration   = new Trend('heavy_request_duration');
const downloadDur     = new Trend('download_duration');
const dataCounter     = new Counter('data_sent_bytes');

export const options = {
  stages: [
    { duration: '1m',  target: 10 },
    { duration: '2m',  target: 50 },
    { duration: '3m',  target: 50 },
    { duration: '1m',  target: 0  },
  ],
  thresholds: {
    http_req_failed:      ['rate<0.70'],
    heavy_request_duration:['p(95)<10000'],
    download_duration:    ['p(95)<3000'],
  },
};

const APP       = 'https://app.terravo.cc';
const MARKETING = 'https://terravo.cc';

// Generate large JSON body of target size in KB
function largeJSON(sizeKB) {
  const row = { id: 0, name: 'LoadTest', desc: 'x'.repeat(80), value: 1.23, ts: new Date().toISOString() };
  const rows = [];
  let sz = 0;
  const target = sizeKB * 1024;
  let i = 0;
  while (sz < target) {
    rows.push({ ...row, id: i++ });
    sz += 120; // approx bytes per row
  }
  return JSON.stringify({ records: rows, source: 'load-test' });
}

// Pre-generate payloads once
const SMALL_PAYLOAD  = largeJSON(10);   //  10 KB
const MEDIUM_PAYLOAD = largeJSON(50);   //  50 KB
const LARGE_PAYLOAD  = largeJSON(200);  // 200 KB

const CSRF_HEADERS = {
  'Content-Type': 'application/json',
  'Origin':       APP,
  'Referer':      `${APP}/login`,
};

export default function () {
  // ── 1. Large POST payload to auth endpoint ────────────────────────────────
  group('Large Payload POST', () => {
    const payload = [SMALL_PAYLOAD, MEDIUM_PAYLOAD, LARGE_PAYLOAD][__VU % 3];
    const label   = ['10KB', '50KB', '200KB'][__VU % 3];

    // Post large JSON to login — tests parser/middleware under heavy payload
    const r = http.post(
      `${APP}/api/auth/login`,
      payload,
      { headers: CSRF_HEADERS }
    );

    heavyDuration.add(r.timings.duration);
    dataCounter.add(payload.length);

    const ok = check(r, {
      [`${label} POST not 500`]:    (res) => res.status < 500,
      [`${label} POST not hung`]:   (res) => res.timings.duration < 10000,
      [`${label} POST < 10s`]:      (res) => res.timings.duration < 10000,
    });
    uploadErrors.add(!ok);
  });

  sleep(1);

  // ── 2. Download-heavy: fetch the full marketing page (large HTML+CSS+JS) ──
  group('Large Asset Download', () => {
    // Marketing homepage loads full Next.js bundle — ~4MB total transfer
    const r = http.get(MARKETING, {
      headers: { 'Accept-Encoding': 'identity' }, // disable compression to stress bandwidth
    });

    downloadDur.add(r.timings.duration);

    check(r, {
      'download 200':      (res) => res.status === 200,
      'download < 3s':     (res) => res.timings.duration < 3000,
      'download has body': (res) => res.body && res.body.length > 10000,
    });
  });

  sleep(1);

  // ── 3. Concurrent protected API hits — response size test ─────────────────
  group('API Response Payload', () => {
    // 401 response — measures speed of JSON error responses at scale
    const r = http.get(`${APP}/api/projects`);
    heavyDuration.add(r.timings.duration);

    check(r, {
      'api 401 fast':   (res) => res.status === 401 && res.timings.duration < 2000,
      'api has JSON':   (res) => { try { return !!JSON.parse(res.body); } catch { return false; } },
    });
  });

  sleep(3);
}

export function handleSummary(data) {
  const heavyP95   = (data.metrics.heavy_request_duration?.values['p(95)'] ?? 0).toFixed(0);
  const dlP95      = (data.metrics.download_duration?.values['p(95)']      ?? 0).toFixed(0);
  const errPct     = ((data.metrics.upload_errors?.values?.rate             ?? 0) * 100).toFixed(1);
  const failPct    = ((data.metrics.http_req_failed?.values?.rate           ?? 0) * 100).toFixed(1);
  const dataMB     = ((data.metrics.data_sent_bytes?.values?.count ?? 0) / 1024 / 1024).toFixed(1);
  const rps        = (data.metrics.http_reqs?.values?.rate ?? 0).toFixed(1);
  const dataRcvdMB = ((data.metrics.data_received?.values?.count ?? 0) / 1024 / 1024).toFixed(0);

  return {
    stdout: `
┌──────────────────────────────────────────────────────┐
│         HEAVY PAYLOAD & BANDWIDTH TEST (11)           │
├──────────────────────────────────────────────────────┤
│ Throughput:         ${String(rps + ' req/s').padEnd(34)}│
│ Data sent:          ${String(dataMB + ' MB').padEnd(34)}│
│ Data received:      ${String(dataRcvdMB + ' MB').padEnd(34)}│
│ Heavy POST p95:     ${String(heavyP95 + 'ms').padEnd(34)}│
│ Download p95:       ${String(dlP95 + 'ms').padEnd(34)}│
│ Error rate:         ${String(errPct + '%').padEnd(34)}│
│ HTTP fail rate:     ${String(failPct + '%').padEnd(34)}│
└──────────────────────────────────────────────────────┘
`,
  };
}
