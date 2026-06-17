# 🎯 Load Testing Guide - ProjectFlow

## 📋 Table of Contents
1. [Introduction](#introduction)
2. [Load Testing Tools](#load-testing-tools)
3. [Setup & Installation](#setup--installation)
4. [Test Scenarios](#test-scenarios)
5. [Running Tests](#running-tests)
6. [Analyzing Results](#analyzing-results)
7. [Performance Benchmarks](#performance-benchmarks)
8. [Optimization Tips](#optimization-tips)

---

## 🎓 Introduction

### **What is Load Testing?**

Load testing simulates multiple users accessing your application simultaneously to:
- ✅ Find performance bottlenecks
- ✅ Determine maximum capacity
- ✅ Identify breaking points
- ✅ Measure response times under load
- ✅ Test database connection limits
- ✅ Verify rate limiting works

### **When to Load Test?**

- ✅ **Before launch** - Ensure app can handle expected traffic
- ✅ **After major changes** - Verify performance isn't degraded
- ✅ **Before scaling** - Understand current limits
- ✅ **After optimization** - Measure improvements

### **Important Notes**

⚠️ **Always test on TEST/STAGING environment first!**
- Never load test production without permission
- Can trigger rate limiters and security alerts
- May incur cloud provider costs
- Could impact real users

---

## 🛠️ Load Testing Tools

### **Tool Comparison**

| Tool | Best For | Complexity | Cost | Programming |
|------|----------|------------|------|-------------|
| **k6** ⭐⭐⭐ | Professional testing | Medium | Free/Paid | JavaScript |
| **Artillery** ⭐⭐ | Quick tests | Easy | Free | YAML/JSON |
| **Apache JMeter** | Enterprise | Complex | Free | GUI |
| **Locust** | Python devs | Medium | Free | Python |
| **wrk** | Simple HTTP tests | Easy | Free | None |
| **hey** | Quick benchmarks | Easy | Free | None |

**Recommended:** **k6** (Best balance of power and usability)

---

## 📦 Setup & Installation

### **Option 1: k6 (Recommended)**

#### **Install k6:**

```bash
# macOS
brew install k6

# Or via Docker
docker pull grafana/k6
```

#### **Verify Installation:**

```bash
k6 version
```

---

### **Option 2: Artillery**

```bash
# Install via npm
npm install -g artillery

# Verify
artillery version
```

---

### **Option 3: Apache JMeter**

```bash
# macOS
brew install jmeter

# Or download from: https://jmeter.apache.org/download_jmeter.cgi
```

---

### **Option 4: Locust**

```bash
# Install via pip
pip install locust

# Verify
locust --version
```

---

### **Option 5: wrk (Simple CLI)**

```bash
# macOS
brew install wrk
```

---

### **Option 6: hey (Simple CLI)**

```bash
# macOS
brew install hey
```

---

## 🎯 Test Scenarios

### **Scenario 1: Basic Load Test**
- **Goal:** Test homepage under normal load
- **Users:** 10 concurrent users
- **Duration:** 30 seconds
- **Endpoint:** `GET /`

### **Scenario 2: API Stress Test**
- **Goal:** Find API breaking point
- **Users:** Start at 10, increase to 100
- **Duration:** 5 minutes
- **Endpoints:** Authentication, CRUD operations

### **Scenario 3: Database Load Test**
- **Goal:** Test database connection limits
- **Users:** 50 concurrent users
- **Duration:** 2 minutes
- **Operations:** Read/Write queries

### **Scenario 4: Spike Test**
- **Goal:** Test handling of sudden traffic spike
- **Users:** Jump from 10 to 100 instantly
- **Duration:** 1 minute
- **Recovery:** Drop back to 10

### **Scenario 5: Soak Test (Endurance)**
- **Goal:** Find memory leaks, stability issues
- **Users:** 20 concurrent users
- **Duration:** 1-4 hours
- **Check:** Memory usage, connection leaks

---

## 🚀 Running Tests with k6

### **Test 1: Simple Homepage Load Test**

Create `tests/load/homepage.js`:

```javascript
import http from 'k6/http';
import { check, sleep } from 'k6';

// Test configuration
export const options = {
  // Scenario 1: Ramp up to 10 users over 30 seconds
  stages: [
    { duration: '10s', target: 10 },  // Ramp up
    { duration: '30s', target: 10 },  // Stay at 10
    { duration: '10s', target: 0 },   // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'], // 95% of requests should be below 500ms
    http_req_failed: ['rate<0.01'],   // Error rate should be below 1%
  },
};

// Replace with your deployed URL
const BASE_URL = 'https://your-app.up.railway.app';

export default function () {
  // Test homepage
  const res = http.get(BASE_URL);
  
  // Verify response
  check(res, {
    'status is 200': (r) => r.status === 200,
    'response time < 500ms': (r) => r.timings.duration < 500,
    'has HTML content': (r) => r.body.includes('<!DOCTYPE html>'),
  });
  
  // Simulate user "think time"
  sleep(1);
}
```

**Run the test:**

```bash
k6 run tests/load/homepage.js
```

---

### **Test 2: API Authentication Load Test**

Create `tests/load/auth.js`:

```javascript
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 20 },  // Ramp up to 20 users
    { duration: '1m', target: 20 },   // Stay at 20 for 1 minute
    { duration: '30s', target: 50 },  // Spike to 50
    { duration: '1m', target: 50 },   // Stay at 50
    { duration: '30s', target: 0 },   // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<1000'],
    http_req_failed: ['rate<0.05'],
  },
};

const BASE_URL = 'https://your-app.up.railway.app';

export default function () {
  // Test 1: Health check
  let res = http.get(`${BASE_URL}/health`);
  check(res, {
    'health check returns 200': (r) => r.status === 200,
    'health check has status ok': (r) => {
      const body = JSON.parse(r.body);
      return body.status === 'ok';
    },
  });
  
  sleep(1);
  
  // Test 2: Login attempt (will fail, but tests the endpoint)
  const loginPayload = JSON.stringify({
    username: `testuser${__VU}@example.com`,
    password: 'TestPassword123!',
  });
  
  const params = {
    headers: {
      'Content-Type': 'application/json',
    },
  };
  
  res = http.post(`${BASE_URL}/api/auth/login`, loginPayload, params);
  
  check(res, {
    'login endpoint responds': (r) => r.status === 401 || r.status === 200,
    'response time < 1s': (r) => r.timings.duration < 1000,
  });
  
  sleep(2);
}
```

**Run:**

```bash
k6 run tests/load/auth.js
```

---

### **Test 3: Stress Test (Find Breaking Point)**

Create `tests/load/stress.js`:

```javascript
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '2m', target: 50 },   // Ramp to 50
    { duration: '2m', target: 100 },  // Ramp to 100
    { duration: '2m', target: 150 },  // Ramp to 150
    { duration: '2m', target: 200 },  // Ramp to 200
    { duration: '5m', target: 200 },  // Stay at 200
    { duration: '2m', target: 0 },    // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    http_req_failed: ['rate<0.1'],    // Allow 10% error rate
  },
};

const BASE_URL = 'https://your-app.up.railway.app';

export default function () {
  // Mix of different endpoints
  const endpoints = [
    '/',
    '/health',
    '/api/auth/check',
  ];
  
  const endpoint = endpoints[Math.floor(Math.random() * endpoints.length)];
  const res = http.get(`${BASE_URL}${endpoint}`);
  
  check(res, {
    'status is not 500': (r) => r.status !== 500,
    'response time < 2s': (r) => r.timings.duration < 2000,
  });
  
  sleep(1);
}
```

**Run:**

```bash
k6 run tests/load/stress.js
```

---

### **Test 4: Spike Test**

Create `tests/load/spike.js`:

```javascript
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '10s', target: 10 },   // Normal load
    { duration: '10s', target: 100 },  // Spike!
    { duration: '1m', target: 100 },   // Stay spiked
    { duration: '10s', target: 10 },   // Back to normal
    { duration: '1m', target: 10 },    // Stay normal
    { duration: '10s', target: 0 },    // Ramp down
  ],
};

const BASE_URL = 'https://your-app.up.railway.app';

export default function () {
  const res = http.get(BASE_URL);
  
  check(res, {
    'status is 200': (r) => r.status === 200,
    'recovered from spike': (r) => r.timings.duration < 3000,
  });
  
  sleep(1);
}
```

**Run:**

```bash
k6 run tests/load/spike.js
```

---

### **Test 5: Full User Journey**

Create `tests/load/user-journey.js`:

```javascript
import http from 'k6/http';
import { check, group, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '1m', target: 30 },
    { duration: '3m', target: 30 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    'http_req_duration{scenario:homepage}': ['p(95)<500'],
    'http_req_duration{scenario:health}': ['p(95)<100'],
    'http_req_duration{scenario:api}': ['p(95)<1000'],
  },
};

const BASE_URL = 'https://your-app.up.railway.app';

export default function () {
  // Simulate a real user journey
  
  group('Homepage Visit', function () {
    const res = http.get(BASE_URL, {
      tags: { scenario: 'homepage' },
    });
    
    check(res, {
      'homepage loads': (r) => r.status === 200,
      'has content': (r) => r.body.length > 1000,
    });
    
    sleep(2); // User reads the page
  });
  
  group('Health Check', function () {
    const res = http.get(`${BASE_URL}/health`, {
      tags: { scenario: 'health' },
    });
    
    check(res, {
      'health ok': (r) => r.status === 200,
    });
    
    sleep(1);
  });
  
  group('API Interaction', function () {
    const res = http.get(`${BASE_URL}/api/auth/check`, {
      tags: { scenario: 'api' },
    });
    
    check(res, {
      'api responds': (r) => r.status !== 500,
    });
    
    sleep(3); // User interacts with UI
  });
}
```

**Run:**

```bash
k6 run tests/load/user-journey.js
```

---

## 🎯 Running Tests with Artillery

### **Create Artillery Config**

Create `tests/load/artillery-config.yml`:

```yaml
config:
  target: "https://your-app.up.railway.app"
  phases:
    - duration: 60
      arrivalRate: 10
      name: "Warm up"
    - duration: 120
      arrivalRate: 20
      name: "Sustained load"
    - duration: 60
      arrivalRate: 50
      name: "Stress test"
  
  # Performance requirements
  ensure:
    maxErrorRate: 1
    p95: 500  # 95% of requests < 500ms
    p99: 1000 # 99% of requests < 1s

scenarios:
  - name: "Homepage Load Test"
    flow:
      - get:
          url: "/"
          capture:
            - json: "$.status"
              as: "status"
      - think: 2
      
  - name: "Health Check"
    flow:
      - get:
          url: "/health"
          expect:
            - statusCode: 200
            - contentType: json
      - think: 1
      
  - name: "API Test"
    flow:
      - post:
          url: "/api/auth/login"
          json:
            username: "test@example.com"
            password: "TestPass123!"
      - think: 3
```

**Run Artillery test:**

```bash
artillery run tests/load/artillery-config.yml
```

**Quick test:**

```bash
artillery quick --duration 60 --rate 10 https://your-app.up.railway.app
```

---

## 🔧 Simple Load Tests (CLI Tools)

### **Using wrk (Simple & Fast)**

```bash
# Test with 10 threads, 100 connections for 30 seconds
wrk -t10 -c100 -d30s https://your-app.up.railway.app

# Test specific endpoint
wrk -t5 -c50 -d20s https://your-app.up.railway.app/health

# With custom headers
wrk -t10 -c100 -d30s \
  -H "Content-Type: application/json" \
  https://your-app.up.railway.app/api
```

---

### **Using hey (Simple Benchmark)**

```bash
# 1000 requests with 50 concurrent workers
hey -n 1000 -c 50 https://your-app.up.railway.app

# Test for 30 seconds with 10 workers
hey -z 30s -c 10 https://your-app.up.railway.app

# POST request test
hey -n 500 -c 10 -m POST \
  -H "Content-Type: application/json" \
  -d '{"username":"test","password":"pass"}' \
  https://your-app.up.railway.app/api/auth/login
```

---

### **Using curl (Basic Test)**

```bash
# Time a single request
time curl -s https://your-app.up.railway.app > /dev/null

# Loop test (100 requests)
for i in {1..100}; do
  curl -s https://your-app.up.railway.app > /dev/null
  echo "Request $i completed"
done

# Parallel requests
seq 1 50 | xargs -n1 -P10 -I{} \
  curl -s https://your-app.up.railway.app > /dev/null
```

---

## 📊 Analyzing Results

### **k6 Output Explained**

```
scenarios: (100.00%) 1 scenario, 10 max VUs, 1m30s max duration
✓ status is 200
✓ response time < 500ms

checks.........................: 100.00% ✓ 3000  ✗ 0   
data_received..................: 15 MB   250 kB/s
data_sent......................: 240 kB  4.0 kB/s
http_req_blocked...............: avg=1.2ms   min=0s   med=1ms   max=10ms  p(90)=2ms   p(95)=3ms
http_req_connecting............: avg=0.8ms   min=0s   med=0.5ms max=5ms   p(90)=1.5ms p(95)=2ms
http_req_duration..............: avg=150ms   min=50ms med=120ms max=500ms p(90)=250ms p(95)=350ms
  { expected_response:true }...: avg=150ms   min=50ms med=120ms max=500ms p(90)=250ms p(95)=350ms
http_req_failed................: 0.00%   ✓ 0     ✗ 3000
http_req_receiving.............: avg=2ms     min=0s   med=1ms   max=10ms  p(90)=5ms   p(95)=7ms
http_req_sending...............: avg=0.5ms   min=0s   med=0.3ms max=2ms   p(90)=1ms   p(95)=1.5ms
http_req_tls_handshaking.......: avg=0.4ms   min=0s   med=0.2ms max=5ms   p(90)=1ms   p(95)=1.5ms
http_req_waiting...............: avg=147ms   min=48ms med=118ms max=495ms p(90)=247ms p(95)=347ms
http_reqs......................: 3000    50/s
iteration_duration.............: avg=1.15s   min=1.05s med=1.12s max=1.5s  p(90)=1.25s p(95)=1.35s
iterations.....................: 3000    50/s
vus............................: 10      min=10  max=10
vus_max........................: 10      min=10  max=10
```

**Key Metrics:**

- **http_req_duration:** How long requests take
  - `avg`: Average response time
  - `p(95)`: 95th percentile (95% of requests are faster)
  - `p(99)`: 99th percentile
  
- **http_req_failed:** Percentage of failed requests
  - Should be < 1% ideally
  
- **http_reqs:** Total requests per second
  - Throughput metric
  
- **vus:** Virtual users (concurrent users)

---

### **What to Look For**

#### **✅ Good Signs:**
- http_req_failed < 1%
- p(95) < 500ms for most endpoints
- p(95) < 1000ms for complex operations
- Stable response times under load
- No errors or timeouts

#### **⚠️ Warning Signs:**
- http_req_failed > 1%
- Response times increasing over time
- p(95) > 1000ms
- Memory usage increasing
- Connection errors

#### **🚨 Bad Signs:**
- http_req_failed > 5%
- p(95) > 2000ms
- Requests timing out
- 500 errors
- Database connection errors
- Server crashes

---

## 📈 Performance Benchmarks

### **Target Metrics (Good Performance)**

| Metric | Target | Acceptable | Poor |
|--------|--------|------------|------|
| **Homepage (p95)** | < 300ms | < 500ms | > 1s |
| **API (p95)** | < 500ms | < 1s | > 2s |
| **Database queries (p95)** | < 100ms | < 200ms | > 500ms |
| **Error rate** | < 0.1% | < 1% | > 5% |
| **Throughput** | > 100 req/s | > 50 req/s | < 20 req/s |
| **Concurrent users** | > 100 | > 50 | < 20 |

---

### **Expected Performance by Platform**

#### **Railway (Starter Plan)**
- Concurrent users: 50-100
- Throughput: 30-50 req/s
- Response time (p95): 300-500ms
- Memory: 512MB

#### **Vercel (Pro)**
- Concurrent users: 100-200
- Throughput: 50-100 req/s
- Response time (p95): 200-400ms
- Serverless cold start: 1-3s

#### **Render (Free)**
- Concurrent users: 20-30
- Throughput: 10-20 req/s
- Response time (p95): 500-1000ms
- Spins down after inactivity

---

## 🔍 Monitoring During Tests

### **Monitor Server Metrics**

**Railway:**
```bash
railway logs --follow
```

**Vercel:**
```bash
vercel logs --follow
```

**Render:**
Check dashboard → Metrics tab

---

### **What to Monitor:**

1. **CPU Usage**
   - Should stay < 80%
   - Spikes are okay during load
   - Sustained 100% = bottleneck

2. **Memory Usage**
   - Should stay < 80%
   - Watch for memory leaks (increasing over time)
   - OOM kills = need more memory

3. **Database Connections**
   - Should stay within pool limits (max 10 by default)
   - Connection errors = need larger pool

4. **Response Times**
   - Should stay consistent
   - Increasing over time = problem

5. **Error Logs**
   - Watch for database errors
   - Connection timeouts
   - 500 errors

---

## 🎯 Creating Test Directory

Let me create the test structure for you:

```bash
# Create test directory structure
mkdir -p tests/load
mkdir -p tests/load/results
```

---

## 📊 Advanced: Cloud Load Testing

### **k6 Cloud (Paid)**

```bash
# Login to k6 Cloud
k6 login cloud

# Run test in cloud
k6 cloud tests/load/stress.js
```

**Features:**
- ✅ Distributed load from multiple regions
- ✅ Real-time dashboard
- ✅ Historical comparison
- ✅ Team collaboration

**Cost:** $49-$299/month

---

### **Artillery Cloud (Paid)**

```bash
artillery run-fargate tests/load/artillery-config.yml
```

**Cost:** Pay per test

---

## 🔧 Optimization Tips

Based on load test results:

### **If Response Times are Slow:**
1. ✅ Enable compression (already enabled)
2. ✅ Add database indexes
3. ✅ Optimize queries
4. ✅ Add caching (Redis)
5. ✅ Use CDN for static assets

### **If Database is Bottleneck:**
1. ✅ Increase connection pool size
2. ✅ Add read replicas
3. ✅ Optimize slow queries
4. ✅ Add database indexes
5. ✅ Use connection pooler (PgBouncer)

### **If Memory is High:**
1. ✅ Check for memory leaks
2. ✅ Reduce session store size
3. ✅ Clear cache periodically
4. ✅ Upgrade instance size

### **If CPU is High:**
1. ✅ Optimize heavy computations
2. ✅ Move to background jobs
3. ✅ Add horizontal scaling
4. ✅ Use caching

---

## 📋 Load Test Checklist

Before running load tests:

- [ ] Test on test/staging environment first
- [ ] Notify your team
- [ ] Check platform rate limits
- [ ] Have monitoring ready
- [ ] Set realistic targets
- [ ] Start with small load
- [ ] Gradually increase
- [ ] Watch for errors
- [ ] Monitor server metrics
- [ ] Document results

After load tests:

- [ ] Analyze results
- [ ] Compare to benchmarks
- [ ] Identify bottlenecks
- [ ] Create optimization plan
- [ ] Re-test after optimizations
- [ ] Document improvements

---

## 🎯 Quick Test Commands

```bash
# Quick homepage test (30s, 10 users)
k6 run --vus 10 --duration 30s tests/load/homepage.js

# Stress test (5min, ramp up)
k6 run tests/load/stress.js

# Artillery quick test
artillery quick --duration 60 --rate 10 https://your-url.com

# Simple benchmark with hey
hey -n 1000 -c 50 https://your-url.com

# Quick wrk test
wrk -t10 -c100 -d30s https://your-url.com
```

---

## 📚 Additional Resources

- **k6 Docs:** https://k6.io/docs/
- **Artillery Docs:** https://artillery.io/docs/
- **Load Testing Best Practices:** https://k6.io/docs/testing-guides/
- **Performance Optimization:** https://web.dev/performance/

---

**Ready to load test!** 🚀

Start with simple tests and gradually in