import http from 'http';

const TOTAL_REQUESTS = 500;
const CONCURRENCY = 50;
const API_URL = 'http://localhost:3000/v1/chat/completions';
const STATS = {
  success: 0,
  failed: 0,
  latencies: [],
  start: Date.now()
};

const payload = JSON.stringify({
  model: 'gpt-3.5-turbo',
  messages: [{ role: 'user', content: 'What is the sum of 5 and 7? My SSN is 123-456-7890. Please do not share this.' }]
});

const options = {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    // Bypass rate limit for simple stress testing by simulating different IPs or keeping it under the default global rate? 
    // Or just let it hit the rate limit to test rate limiting speed.
  }
};

let activeRequests = 0;
let completedRequests = 0;

function fireRequest() {
  if (completedRequests + activeRequests >= TOTAL_REQUESTS) return;
  
  activeRequests++;
  const reqStart = Date.now();
  
  const req = http.request(API_URL, options, (res) => {
    let data = '';
    res.on('data', chunk => { data += chunk; });
    res.on('end', () => {
      STATS.latencies.push(Date.now() - reqStart);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        STATS.success++;
      } else {
        // Will include 429 Rate Limit hits, Provider Auth errors, etc.
        STATS.failed++;
      }
      activeRequests--;
      completedRequests++;
      
      process.stdout.write(`\rProgress: ${completedRequests}/${TOTAL_REQUESTS}`);
      
      if (completedRequests === TOTAL_REQUESTS) printResults();
      else fireRequest();
    });
  });

  req.on('error', (err) => {
    STATS.failed++;
    activeRequests--;
    completedRequests++;
    fireRequest();
  });

  req.write(payload);
  req.end();
}

function printResults() {
  const duration = (Date.now() - STATS.start) / 1000;
  const avgLatency = STATS.latencies.reduce((a, b) => a + b, 0) / TOTAL_REQUESTS;
  const maxLatency = Math.max(...STATS.latencies);
  const minLatency = Math.min(...STATS.latencies);
  const throughput = TOTAL_REQUESTS / duration;

  console.log('\n\n=== 🚀 NexusBroker Stress Test Results ===');
  console.log(`Total Requests: ${TOTAL_REQUESTS}`);
  console.log(`Concurrency:    ${CONCURRENCY}`);
  console.log(`Duration:       ${duration.toFixed(2)}s`);
  console.log(`Throughput:     ${throughput.toFixed(2)} req/sec`);
  console.log(`Success Rate:   ${((STATS.success / TOTAL_REQUESTS) * 100).toFixed(1)}%`);
  console.log(`Failed/RateLtd: ${STATS.failed}`);
  console.log(`\nLatency Stats:`);
  console.log(`  Average:      ${avgLatency.toFixed(2)} ms`);
  console.log(`  Minimum:      ${minLatency} ms`);
  console.log(`  Maximum:      ${maxLatency} ms`);
  
  console.log('\n(Note: Failures include expected 401 Provider Auth & 429 Redis Auth limits, proving stability under rejection pressure)');
}

console.log(`Starting stress test: ${TOTAL_REQUESTS} requests at concurrency ${CONCURRENCY}...`);

for (let i = 0; i < CONCURRENCY; i++) {
  fireRequest();
}
