/**
 * TEST 13: Endpoint Discovery & Auth Probe
 * Goal: Find which API endpoints exist and how the auth system responds
 *       — maps out what's available before running auth/API load tests
 * Users: 1 (discovery only, not a load test)
 * Duration: ~30 seconds
 * Run: k6 run tests\load\13_endpoint_discovery.js
 */

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus:      1,
  duration: '30s',
  thresholds: {},  // No thresholds — this is discovery only
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

// Common auth endpoint patterns across popular frameworks
const AUTH_ENDPOINTS = [
  '/api/auth/login',
  '/api/auth/signin',
  '/api/auth/register',
  '/api/auth/signup',
  '/api/login',
  '/api/signin',
  '/api/register',
  '/api/signup',
  '/auth/login',
  '/auth/signin',
  '/login',
  '/signin',
];

// Common API endpoint patterns
const API_ENDPOINTS = [
  '/api/health',
  '/api/status',
  '/api/user',
  '/api/user/me',
  '/api/me',
  '/api/profile',
  '/api/users',
  '/api/dashboard',
  '/api/projects',
  '/api/workspace',
  '/api/settings',
  '/api/notifications',
  '/api/upload',
  '/api/files',
  '/api/search',
  '/api/v1/health',
  '/api/v1/auth/login',
  '/api/v1/user/me',
  '/health',
  '/healthz',
  '/ping',
];

export default function () {
  const results = { found: [], auth: [] };
  const json = { headers: { 'Content-Type': 'application/json' } };

  // ── Probe auth endpoints with a dummy POST ─────────────────────────────────
  for (const ep of AUTH_ENDPOINTS) {
    const res = http.post(
      `${APP}${ep}`,
      JSON.stringify({ email: 'probe@test.com', password: 'probe' }),
      json
    );

    // Anything other than 404 means the endpoint exists
    if (res.status !== 404 && res.status !== 0) {
      console.log(`[AUTH FOUND] ${ep} → ${res.status} (${res.timings.duration.toFixed(0)}ms) body=${res.body?.substring(0, 120)}`);
      results.auth.push({ ep, status: res.status });
    }

    sleep(0.2);
  }

  // ── Probe API endpoints with GET ───────────────────────────────────────────
  for (const ep of API_ENDPOINTS) {
    const res = http.get(`${APP}${ep}`, json);

    if (res.status !== 404 && res.status !== 0) {
      console.log(`[API FOUND] ${ep} → ${res.status} (${res.timings.duration.toFixed(0)}ms) body=${res.body?.substring(0, 120)}`);
      results.found.push({ ep, status: res.status });
    }

    sleep(0.2);
  }

  // ── Also check marketing site API ─────────────────────────────────────────
  const mktEndpoints = ['/api/contact', '/api/newsletter', '/api/waitlist', '/api/demo'];
  for (const ep of mktEndpoints) {
    const res = http.get(`${MARKETING}${ep}`, json);
    if (res.status !== 404 && res.status !== 0) {
      console.log(`[MKT API FOUND] ${ep} → ${res.status} body=${res.body?.substring(0, 120)}`);
    }
    sleep(0.2);
  }
}

export function handleSummary(data) {
  return {
    stdout: `
Discovery complete — check console output above for found endpoints.
Look for lines starting with [AUTH FOUND] and [API FOUND].
Use those endpoints to configure tests 07-11.
`,
  };
}
