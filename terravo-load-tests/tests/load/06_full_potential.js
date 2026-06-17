/**
 * TEST 6: Full Potential Test — Maximum Capacity
 * Goal: Determine the absolute maximum the servers can handle before total failure
 * Users: Ramp to 300 concurrent
 * Duration: ~18 minutes
 * Run: k6 run tests\load\06_full_potential.js
 *
 * THIS IS THE BIG ONE.
 * After this test you'll know:
 *   - Max concurrent users supported
 *   - Max requests/second
 *   - Exact point of degradation
 *   - Recovery behavior
 *
 * ⚠️  Run this on off-peak hours.
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const errorRate     = new Rate('custom_error_rate');
const successRate   = new Rate('custom_success_rate');
const totalRequests = new Counter('total_requests');

export const options = {
  stages: [
    { duration: '1m',  target: 25  },   // Warm up
    { duration: '2m',  target: 50  },   // Light load
    { duration: '2m',  target: 75  },   // Moderate
    { duration: '2m',  target: 100 },   // High
    { duration: '2m',  target: 150 },   // Very high
    { duration: '2m',  target: 200 },   // Extreme
    { duration: '2m',  target: 250 },   // Near-breaking
    { duration: '2m',  target: 300 },   // Max
    { duration: '3m',  target: 0   },   // Full recovery test
  ],
  thresholds: {
    // These are MEASUREMENT thresholds, not pass/fail
    // We want to see WHERE things break
    http_req_failed:        ['rate<0.50'],   // Abort if >50% fail
    custom_error_rate:      ['rate<0.50'],
    http_req_duration:      ['p(99)<10000'], // Abort if p99 > 10s
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

export default function () {
  totalRequests.add(1);

  // Round-robin between both sites
  const isMkt = __VU % 2 === 0;
  const url   = isMkt ? MARKETING : APP;
  const tag   = isMkt ? 'marketing' : 'app';

  const r = http.get(url, {
    timeout: '10s',
    tags: { site: tag },
  });

  const ok = check(r, {
    'status < 500':     (res) => res.status < 500,
    'responded':        (res) => res.status !== 0,
    'time < 5s':        (res) => res.timings.duration < 5000,
  });

  errorRate.add(!ok);
  successRate.add(ok);

  sleep(1);
}

// Summary at end of test
export function handleSummary(data) {
  const summary = {
    timestamp: new Date().toISOString(),
    sites: {
      marketing: 'https://terravo.cc',
      app: 'https://app.terravo.cc',
    },
    results: {
      totalRequests:    data.metrics.total_requests?.values?.count ?? 'N/A',
      errorRate:        (data.metrics.http_req_failed?.values?.rate * 100).toFixed(2) + '%',
      avgDuration:      data.metrics.http_req_duration?.values?.avg?.toFixed(0) + 'ms',
      p95Duration:      data.metrics.http_req_duration?.values['p(95)']?.toFixed(0) + 'ms',
      p99Duration:      data.metrics.http_req_duration?.values['p(99)']?.toFixed(0) + 'ms',
      maxDuration:      data.metrics.http_req_duration?.values?.max?.toFixed(0) + 'ms',
      reqPerSec:        data.metrics.http_reqs?.values?.rate?.toFixed(2) + ' req/s',
      peakVUs:          data.metrics.vus_max?.values?.max,
    },
  };

  // Save JSON result
  return {
    'tests/load/results/full_potential_summary.json': JSON.stringify(summary, null, 2),
    stdout: `
╔══════════════════════════════════════════════╗
║       TERRAVO — FULL POTENTIAL RESULTS       ║
╠══════════════════════════════════════════════╣
║  Sites:    terravo.cc + app.terravo.cc       ║
║  Total Requests:   ${String(summary.results.totalRequests).padEnd(25)}║
║  Error Rate:       ${String(summary.results.errorRate).padEnd(25)}║
║  Avg Duration:     ${String(summary.results.avgDuration).padEnd(25)}║
║  p95 Duration:     ${String(summary.results.p95Duration).padEnd(25)}║
║  p99 Duration:     ${String(summary.results.p99Duration).padEnd(25)}║
║  Max Duration:     ${String(summary.results.maxDuration).padEnd(25)}║
║  Throughput:       ${String(summary.results.reqPerSec).padEnd(25)}║
║  Peak VUs:         ${String(summary.results.peakVUs).padEnd(25)}║
╚══════════════════════════════════════════════╝
Results saved to: tests/load/results/full_potential_summary.json
`,
  };
}
