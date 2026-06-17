# Terravo Load Test Suite
### Sites: terravo.cc + app.terravo.cc | Windows 10 | k6

---

## 📦 Step 1 — Install k6 (Windows 10)

Open **PowerShell or Command Prompt as Administrator**, then run ONE of:

```powershell
# Option A — winget (built into Windows 10)
winget install k6 --source winget

# Option B — Chocolatey
choco install k6

# Option C — Download MSI installer directly
# https://dl.k6.io/msi/k6-latest-amd64.msi
```

Verify:
```cmd
k6 version
```

---

## 📁 Step 2 — Set Up Folder

Place this folder anywhere, e.g. `C:\Users\YourName\terravo-load-tests\`

Structure:
```
terravo-load-tests\
├── run_all_tests.bat          ← Run ALL tests in sequence
├── tests\load\
│   ├── 01_smoke_test.js       ← Quick sanity check (30s)
│   ├── 02_baseline_load.js    ← Normal load (3.5 min)
│   ├── 03_stress_test.js      ← Find breaking point (15 min)
│   ├── 04_spike_test.js       ← Sudden traffic burst (5 min)
│   ├── 05_soak_test.js        ← Memory leak detection (30 min)
│   ├── 06_full_potential.js   ← Maximum capacity (18 min)
│   ├── 07_auth_test.js        ← Authenticated user flows (6 min)
│   ├── 08_api_endpoints.js    ← API read/write load (8 min)
│   ├── 09_db_write_stress.js  ← DB write stress — signup/submit (10 min)
│   ├── 10_login_storm.js      ← 100 concurrent logins (5 min)
│   ├── 11_file_upload.js      ← File upload / heavy payload (7 min)
│   ├── 12_browser_test.js     ← Core Web Vitals / real browser (2 min)
│   └── results\               ← JSON results saved here
└── README.md
```

### ⚙️ Before Running Tests 7–11

These tests require authentication. Open each file and update the marked section:

```
// ─── UPDATE THESE ───────────────────────────────
const LOGIN_ENDPOINT = `${APP}/api/auth/login`;  ← your login route
const TOKEN_FIELD    = 'token';                  ← key in login response JSON
const TEST_USERS     = [ ... ];                  ← seeded test accounts
```

Tests 8, 9, 11 also need real API routes set — look for `READ_ENDPOINTS`, `WRITE_ENDPOINTS`, `UPLOAD_ENDPOINT`.

---

## 🚀 Step 3 — Running Tests

### Run everything (recommended order):
```cmd
cd C:\Users\YourName\terravo-load-tests
run_all_tests.bat
```

### Run individual tests:
```cmd
k6 run tests\load\01_smoke_test.js
k6 run tests\load\02_baseline_load.js
k6 run tests\load\03_stress_test.js
k6 run tests\load\04_spike_test.js
k6 run tests\load\05_soak_test.js
k6 run tests\load\06_full_potential.js
```

### Save output to file:
```cmd
k6 run tests\load\03_stress_test.js --out json=tests\load\results\stress_output.json
```

---

## 📊 Test Summary

| # | Test | Users | Duration | Goal |
|---|------|-------|----------|------|
| 1 | Smoke Test | 3 | 30s | Verify sites are up |
| 2 | Baseline Load | up to 20 | 3.5 min | Normal traffic |
| 3 | Stress Test | up to 200 | 15 min | Find breaking point |
| 4 | Spike Test | spike to 150 | 5 min | Burst traffic |
| 5 | Soak Test | 15 steady | 30 min | Memory leaks |
| 6 | Full Potential | up to 300 | 18 min | Max capacity |
| 7 | Auth Test | up to 50 | 6 min | Authenticated routes ⚙️ |
| 8 | API Endpoints | up to 100 | 8 min | API read + write load ⚙️ |
| 9 | DB Write Stress | up to 80 | 10 min | Signups, submissions, updates ⚙️ |
| 10 | Login Storm | 100 concurrent | 5 min | Simultaneous logins ⚙️ |
| 11 | File Upload | up to 50 | 7 min | Upload + heavy payloads ⚙️ |
| 12 | Browser Test | 2 VUs | 2 min | Core Web Vitals (real browser) |

⚙️ = Requires updating credentials/endpoints before running

---

## 📈 Reading Results

### Key metrics in k6 output:

| Metric | What it means | Target |
|--------|--------------|--------|
| `http_req_failed` | % of failed requests | < 1% |
| `http_req_duration p(95)` | 95% of requests complete in X ms | < 1000ms |
| `http_reqs rate` | Requests per second (throughput) | Higher = better |
| `vus` | Active concurrent virtual users | — |

### Status indicators:
- ✅ `✓` next to checks = passing
- ❌ `✗` next to checks = failing
- 🔴 Red threshold lines = threshold breached

### What to watch during stress/full-potential:
- **Response times climbing?** → Server is getting overwhelmed
- **HTTP 502/503/504 errors?** → App crashing or restart happening
- **`http_req_failed > 5%`?** → You've likely found the limit
- **Times drop back down after test?** → Good recovery

---

## ⚠️ Tips

- Run tests during **off-peak hours** (night/weekend)
- Start with **Test 1** first — confirms sites are reachable
- The **Full Potential test (Test 6)** is the most intensive — run it last
- Keep an eye on your hosting dashboard (Railway / Vercel / etc.) during tests
- Results JSON files are saved in `tests\load\results\` after each run

---

## 🔧 Troubleshooting

**`k6` not found after install:**
- Restart Command Prompt after installing
- Or add k6 to PATH manually: `C:\Program Files\k6\`

**All requests failing immediately:**
- Check if sites are up: open terravo.cc in browser
- Check firewall / VPN isn't blocking outbound HTTPS

**Very high error rates from the start:**
- Run smoke test first to confirm connectivity
- Sites may have rate limiting — reduce VUs with `--vus 5`
