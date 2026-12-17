import { runScraper } from '../crawler.js';
import { getPersistenceMode } from '../lib/store.js';
import { getISTTimeInfo } from '../lib/time.js';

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

  const force = url.searchParams.get('force') === 'true';
  const ist = getISTTimeInfo();
  const persistenceMode = getPersistenceMode();

  if (!force && ist.inSilenceHours) {
    return sendJson(
      res,
      200,
      {
        triggered: false,
        skipped: true,
        reason: 'Silence hours active (01:00 - 04:00 IST)',
        istTime: ist.formatted,
        persistenceMode,
        timestamp: new Date().toISOString(),
      },
      isHead
    );
  }

  const result = await runScraper();

  return sendJson(
    res,
    200,
    {
      triggered: true,
      skipped: false,
      istTime: ist.formatted,
      persistenceMode,
      timestamp: new Date().toISOString(),
      result,
    },
    isHead
  );
}
