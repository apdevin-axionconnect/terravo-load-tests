@echo off
REM ============================================================
REM  TERRAVO — Full Load Test Suite Runner (Windows 10)
REM  Run this from the terravo-load-tests folder:
REM    cd terravo-load-tests
REM    run_all_tests.bat
REM ============================================================

echo.
echo ============================================================
echo   TERRAVO LOAD TEST SUITE
echo   Sites: terravo.cc + app.terravo.cc
echo ============================================================
echo.

REM Create results directory if missing
if not exist "tests\load\results" mkdir "tests\load\results"

REM ---- Check k6 is installed ----
k6 version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] k6 is not installed or not in PATH.
    echo.
    echo Install options:
    echo   winget install k6 --source winget
    echo   choco install k6
    echo   Download: https://dl.k6.io/msi/k6-latest-amd64.msi
    echo.
    pause
    exit /b 1
)

echo [OK] k6 found.
echo.

REM ============================================================
REM TEST 1 — Smoke Test (30s, 3 users)
REM ============================================================
echo [1/6] Running SMOKE TEST (30 seconds)...
echo       Goal: Verify both sites are up
echo.
k6 run --out json=tests\load\results\01_smoke_test.json tests\load\01_smoke_test.js
echo.
echo [1/6] Smoke test complete.
echo.
timeout /t 10 /nobreak >nul

REM ============================================================
REM TEST 2 — Baseline Load (3.5 min, up to 20 users)
REM ============================================================
echo [2/6] Running BASELINE LOAD TEST (3.5 minutes)...
echo       Goal: Normal traffic simulation
echo.
k6 run --out json=tests\load\results\02_baseline_load.json tests\load\02_baseline_load.js
echo.
echo [2/6] Baseline load test complete.
echo.
timeout /t 15 /nobreak >nul

REM ============================================================
REM TEST 3 — Stress Test (15 min, up to 200 users)
REM ============================================================
echo [3/6] Running STRESS TEST (15 minutes)...
echo       Goal: Find breaking point
echo       WATCH: Response times, error rate, 5xx errors
echo.
k6 run --out json=tests\load\results\03_stress_test.json tests\load\03_stress_test.js
echo.
echo [3/6] Stress test complete.
echo.
timeout /t 30 /nobreak >nul

REM ============================================================
REM TEST 4 — Spike Test (5 min, spike to 150)
REM ============================================================
echo [4/6] Running SPIKE TEST (5 minutes)...
echo       Goal: Simulate viral traffic burst
echo.
k6 run --out json=tests\load\results\04_spike_test.json tests\load\04_spike_test.js
echo.
echo [4/6] Spike test complete.
echo.
timeout /t 20 /nobreak >nul

REM ============================================================
REM TEST 5 — Soak Test (30 min, 15 users steady)
REM ============================================================
echo [5/6] Running SOAK TEST (30 minutes)...
echo       Goal: Detect memory leaks and degradation over time
echo       This takes 30 minutes — grab a coffee!
echo.
k6 run --out json=tests\load\results\05_soak_test.json tests\load\05_soak_test.js
echo.
echo [5/6] Soak test complete.
echo.
timeout /t 30 /nobreak >nul

REM ============================================================
REM TEST 6 — Full Potential (18 min, up to 300 users)
REM ============================================================
echo [6/6] Running FULL POTENTIAL TEST (18 minutes)...
echo       Goal: Maximum capacity — absolute limits
echo       Results saved to: tests\load\results\full_potential_summary.json
echo.
k6 run --out json=tests\load\results\06_full_potential.json tests\load\06_full_potential.js
echo.
echo [6/6] Full potential test complete.
echo.
timeout /t 30 /nobreak >nul

REM ============================================================
REM NOTE: Tests 7-11 require credentials + API routes configured.
REM       Edit each file and fill in the UPDATE THESE section.
REM       Run them individually once configured:
REM
REM   k6 run tests\load\07_auth_test.js
REM   k6 run tests\load\08_api_endpoints.js
REM   k6 run tests\load\09_db_write_stress.js
REM   k6 run tests\load\10_login_storm.js
REM   k6 run tests\load\11_file_upload.js
REM   k6 run --browser tests\load\12_browser_test.js
REM ============================================================

REM ============================================================
REM DONE
REM ============================================================
echo ============================================================
echo   PUBLIC TESTS COMPLETE!
echo   Results saved in: tests\load\results\
echo.
echo   Tests 7-11 (auth/API/upload) need credentials configured.
echo   See README.md for instructions.
echo ============================================================
echo.
echo Files:
dir tests\load\results\
echo.
pause
