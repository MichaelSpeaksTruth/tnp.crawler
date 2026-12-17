import http from 'http';
import dotenv from 'dotenv';
import { runScraper } from './crawler.js';
import { loadSeenStore, getPersistenceMode } from './lib/store.js';
import { getISTTimeInfo } from './lib/time.js';

dotenv.config();

const PORT = process.env.PORT || 3000;
const INTERVAL_MIN = parseInt(process.env.CHECK_INTERVAL_MINUTES || '10', 10);

let lastRunTime = null;
let lastResult = null;
let isRunning = false;

async function triggerScraper({ force = false } = {}) {
  const ist = getISTTimeInfo();
  if (!force && ist.inSilenceHours) {
    console.log(`[MONITOR] Silence hours active (${ist.formatted}). Skipping.`);
    return { skipped: true, reason: 'Silence hours active (01:00 - 04:00 IST)', istTime: ist.formatted };
  }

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

// Background Timer for automated local polling
console.log(`[SERVICE] Scheduled background execution interval: ${INTERVAL_MIN} minutes.`);
setInterval(() => triggerScraper(), INTERVAL_MIN * 60 * 1000);

// Initial execution after startup
setTimeout(() => triggerScraper(), 3000);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/check') {
    const force = url.searchParams.get('force') === 'true';
    console.log('[WEBHOOK] Inbound check trigger received at /api/check.');
    const result = await triggerScraper({ force });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      triggered: !result.skipped,
      skipped: Boolean(result.skipped),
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
      intervalMinutes: INTERVAL_MIN,
      silenceWindowIST: '01:00 - 04:00 IST',
      inSilenceHours: ist.inSilenceHours,
      istTime: ist.formatted,
      persistenceMode: getPersistenceMode(),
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
