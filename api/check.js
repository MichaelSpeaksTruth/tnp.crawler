import { runScraper } from '../crawler.js';
import { getPersistenceMode } from '../lib/store.js';
import { getISTTimeInfo } from '../lib/time.js';
import { isEmailConfigured } from '../lib/notify.js';

function sendJson(res, statusCode, payload, isHead = false) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(isHead ? undefined : JSON.stringify(payload, null, 2));
}

export default async function handler(req, res) {
  const isHead = req.method === 'HEAD';
  if (req.method !== 'GET' && req.method !== 'POST' && !isHead) {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  const url = new URL(req.url || '/api/check', 'http://localhost');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret) {
    const authHeader = req.headers?.authorization || '';
    const querySecret = url.searchParams.get('secret');
    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return sendJson(res, 401, { error: 'Unauthorized' }, isHead);
    }
  }

  const ist = getISTTimeInfo();
  const persistenceMode = getPersistenceMode();
  const result = await runScraper();

  return sendJson(
    res,
    200,
    {
      triggered: true,
      scheduleMode: '24x7-uniform',
      istTime: ist.formatted,
      persistenceMode,
      emailConfigured: isEmailConfigured(),
      timestamp: new Date().toISOString(),
      result,
    },
    isHead
  );
}
