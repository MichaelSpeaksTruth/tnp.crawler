import http from 'http';
import dotenv from 'dotenv';
import { runScraper } from './crawler.js';
import { loadSeenStore, getPersistenceMode } from './lib/store.js';
import { getISTTimeInfo } from './lib/time.js';
import { isEmailConfigured } from './lib/notify.js';

dotenv.config();

const PORT = process.env.PORT || 3000;
const INTERVAL_MIN = parseInt(process.env.CHECK_INTERVAL_MINUTES || '10', 10);

let lastRunTime = null;
let lastResult = null;
let isRunning = false;

async function triggerScraper() {
  if (isRunning) {
    console.log('[MONITOR] Previous scraping cycle is still in progress. Skipping.');
    return { status: 'already_running' };
  }

  isRunning = true;
  lastRunTime = new Date().toISOString();
  try {
    lastResult = await runScraper();
  } catch (err) {
    lastResult = { success: false, error: err.message };
  } finally {
    isRunning = false;
  }
  return lastResult;
}

// Background Timer for 24/7 automated local polling
console.log(`[SERVICE] Scheduled 24/7 background execution interval: ${INTERVAL_MIN} minutes.`);
setInterval(() => triggerScraper(), INTERVAL_MIN * 60 * 1000);

// Initial execution after startup
setTimeout(() => triggerScraper(), 3000);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/check') {
    console.log('[WEBHOOK] Inbound check trigger received at /api/check.');
    const result = await triggerScraper();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      triggered: true,
      scheduleMode: '24x7-uniform',
      timestamp: new Date().toISOString(),
      result,
    }));
    return;
  }

  if (url.pathname === '/') {
    const store = await loadSeenStore();
    const ist = getISTTimeInfo();

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      service: 'BIT Mesra Placement Monitor',
      status: 'healthy',
      scheduleMode: '24x7-uniform',
      intervalMinutes: INTERVAL_MIN,
      istTime: ist.formatted,
      persistenceMode: getPersistenceMode(),
      emailConfigured: isEmailConfigured(),
      lastRunTime,
      trackedOpportunitiesCount: Object.keys(store.jobs || {}).length,
      trackedNoticesCount: Object.keys(store.notices || {}).length,
      lastResult,
    }, null, 2));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Resource Not Found');
});

server.listen(PORT, () => {
  console.log(`[SERVICE] Server listening on port ${PORT}`);
  console.log(`[SERVICE] Webhook endpoint: http://localhost:${PORT}/api/check`);
});
