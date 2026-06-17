/**
 * TEST 12: Browser-Based Test (Core Web Vitals)
 * Goal: Measure what a REAL user experiences — JS render time, LCP, FCP, CLS
 *       Raw HTTP tests miss this entirely.
 *
 * Run: k6 run tests\load\12_browser_test.js
 *
 * k6 v2.0.0+ — browser module is built-in, no extra flags needed.
 *
 * UPDATE BEFORE RUNNING:
 *   - Update login form selectors to match your HTML (EMAIL_SELECTOR etc.)
 *   - Set TEST_USER credentials if testing authenticated pages
 */

import { browser } from 'k6/browser';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const lcpTrend  = new Trend('browser_lcp',  true);
const fcpTrend  = new Trend('browser_fcp',  true);
const loadTrend = new Trend('browser_load', true);

export const options = {
  scenarios: {
    browser_test: {
      executor: 'constant-vus',
      vus:      1,        // 1 VU = 1 Chromium tab — stable on Windows
      duration: '3m',
      options: {
        browser: {
          type: 'chromium',
        },
      },
    },
  },
  thresholds: {
    browser_lcp:  ['p(75)<2500'],  // Google "Good" LCP < 2.5s
    browser_fcp:  ['p(75)<1800'],  // FCP < 1.8s
    browser_load: ['p(75)<3000'],  // Full page load < 3s
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

// ─── UPDATE THESE if testing login flow ──────────────────────────────────────
const EMAIL_SELECTOR    = 'input[type="email"], input[name="email"], #email';
const PASSWORD_SELECTOR = 'input[type="password"], input[name="password"], #password';
const SUBMIT_SELECTOR   = 'button[type="submit"], .login-btn, #login-submit';
const TEST_USER         = { email: 'testuser1@terravo.cc', password: 'TestPass123!' };
// ─────────────────────────────────────────────────────────────────────────────

export default async function () {
  const page = await browser.newPage();

  // Longer default timeout for slower connections
  page.setDefaultTimeout(45000);

  try {
    // ── 1. Marketing homepage ────────────────────────────────────────────────
    try {
      const t0 = Date.now();
      await page.goto(MARKETING, { waitUntil: 'load', timeout: 45000 });
      const marketingLoad = Date.now() - t0;

      loadTrend.add(marketingLoad);

      const marketingVitals = await page.evaluate(() => {
        const paintEntries = performance.getEntriesByType('paint');
        const fcp = paintEntries.find(e => e.name === 'first-contentful-paint')?.startTime ?? 0;
        const lcpList = performance.getEntriesByType('largest-contentful-paint');
        const lcp = lcpList.length ? lcpList[lcpList.length - 1].startTime : 0;
        return { fcp, lcp };
      });

      fcpTrend.add(marketingVitals.fcp);
      if (marketingVitals.lcp > 0) lcpTrend.add(marketingVitals.lcp);

      check(null, {
        '[marketing] page loaded':  () => marketingLoad < 10000,
        '[marketing] FCP < 1.8s':   () => marketingVitals.fcp > 0 && marketingVitals.fcp < 1800,
        '[marketing] load < 5s':    () => marketingLoad < 5000,
      });

      // Only take screenshot on first iteration to avoid disk bloat
      if (__ITER === 0) {
        await page.screenshot({ path: `tests/load/results/screenshot_marketing_vu${__VU}.png` });
      }
    } catch (e) {
      console.warn(`[VU${__VU}] Marketing page error: ${e.message.split('\n')[0]}`);
    }

    sleep(2);

    // ── 2. App homepage ──────────────────────────────────────────────────────
    try {
      const t1 = Date.now();
      await page.goto(APP, { waitUntil: 'load', timeout: 45000 });
      const appLoad = Date.now() - t1;

      loadTrend.add(appLoad);

      const appVitals = await page.evaluate(() => {
        const paintEntries = performance.getEntriesByType('paint');
        const fcp = paintEntries.find(e => e.name === 'first-contentful-paint')?.startTime ?? 0;
        const lcpList = performance.getEntriesByType('largest-contentful-paint');
        const lcp = lcpList.length ? lcpList[lcpList.length - 1].startTime : 0;
        return { fcp, lcp };
      });

      fcpTrend.add(appVitals.fcp);
      if (appVitals.lcp > 0) lcpTrend.add(appVitals.lcp);

      check(null, {
        '[app] page loaded':        () => appLoad < 10000,
        '[app] FCP < 1.8s':         () => appVitals.fcp > 0 && appVitals.fcp < 1800,
        '[app] load < 5s':          () => appLoad < 5000,
      });

      if (__ITER === 0) {
        await page.screenshot({ path: `tests/load/results/screenshot_app_vu${__VU}.png` });
      }
    } catch (e) {
      console.warn(`[VU${__VU}] App page error: ${e.message.split('\n')[0]}`);
    }

  } finally {
    await page.close();
  }

  sleep(3);
}

export function handleSummary(data) {
  const lcpP75  = (data.metrics.browser_lcp?.values['p(75)']  ?? 0).toFixed(0);
  const fcpP75  = (data.metrics.browser_fcp?.values['p(75)']  ?? 0).toFixed(0);
  const loadP75 = (data.metrics.browser_load?.values['p(75)'] ?? 0).toFixed(0);

  // Web Vitals rating helper
  const lcpRating  = lcpP75  < 2500 ? '✅ Good' : lcpP75  < 4000 ? '⚠️ Needs Improvement' : '🔴 Poor';
  const fcpRating  = fcpP75  < 1800 ? '✅ Good' : fcpP75  < 3000 ? '⚠️ Needs Improvement' : '🔴 Poor';
  const loadRating = loadP75 < 3000 ? '✅ Good' : loadP75 < 5000 ? '⚠️ Needs Improvement' : '🔴 Poor';

  return {
    stdout: `
╔══════════════════════════════════════════════════════╗
║         TERRAVO — CORE WEB VITALS RESULTS            ║
╠══════════════════════════════════════════════════════╣
║  Sites: terravo.cc + app.terravo.cc                  ║
╠══════════════════════════════════════════════════════╣
║  LCP  p75: ${String(lcpP75 + 'ms').padEnd(10)} ${lcpRating.padEnd(28)}║
║  FCP  p75: ${String(fcpP75 + 'ms').padEnd(10)} ${fcpRating.padEnd(28)}║
║  Load p75: ${String(loadP75 + 'ms').padEnd(10)} ${loadRating.padEnd(28)}║
╠══════════════════════════════════════════════════════╣
║  Screenshots saved in: tests/load/results/           ║
╚══════════════════════════════════════════════════════╝
`,
  };
}
