

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 3,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],        // <1% error rate
    http_req_duration: ['p(95)<2000'],     // 95% under 2s
  },
};

const MARKETING = 'https://terravo.cc';
const APP       = 'https://app.terravo.cc';

export default function () {
  // --- Marketing site ---
  let r = http.get(MARKETING, { tags: { site: 'marketing' } });
  check(r, {
    '[marketing] status 200':        (res) => res.status === 200,
    '[marketing] responds < 2s':     (res) => res.timings.duration < 2000,
    '[marketing] has HTML':          (res) => res.body && res.body.includes('<'),
  });
  sleep(1);

  // --- App ---
  r = http.get(APP, { tags: { site: 'app' } });
  check(r, {
    '[app] status 200 or 301/302':   (res) => [200, 301, 302].includes(res.status),
    '[app] responds < 2s':           (res) => res.timings.duration < 2000,
  });
  sleep(1);
}
