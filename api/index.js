import { loadSeenStore, getPersistenceMode } from '../lib/store.js';
import { getISTTimeInfo } from '../lib/time.js';
import { isEmailConfigured } from '../lib/notify.js';
import checkHandler from './check.js';

export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');

  if (url.pathname === '/api/check') {
    return checkHandler(req, res);
  }

  if (url.pathname !== '/' && url.pathname !== '/api/index') {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Not Found');
    return;
  }

  const ist = getISTTimeInfo();
  const store = await loadSeenStore();
  const persistenceMode = getPersistenceMode();

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify(
      {
        service: 'BIT Mesra Placement Monitor',
        status: 'healthy',
        platform: process.env.VERCEL ? 'vercel' : 'node',
        scheduleMode: '24x7-uniform',
        lookbackMinutes: parseInt(process.env.LOOKBACK_MINUTES || '15', 10),
        reminderBeforeEndHours: parseFloat(process.env.REMINDER_BEFORE_END_HOURS || '4'),
        istTime: ist.formatted,
        persistenceMode,
        emailConfigured: isEmailConfigured(),
        trackedOpportunitiesCount: Object.keys(store.jobs || {}).length,
        trackedNoticesCount: Object.keys(store.notices || {}).length,
        endpoints: {
          health: '/',
          check: '/api/check',
        },
      },
      null,
      2
    )
  );
}
