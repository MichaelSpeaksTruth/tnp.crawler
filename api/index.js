import { loadSeenStore, getPersistenceMode } from '../lib/store.js';
import { getISTTimeInfo } from '../lib/time.js';

export default async function handler(req, res) {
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
        silenceWindowIST: '01:00 - 04:00 IST',
        inSilenceHours: ist.inSilenceHours,
        istTime: ist.formatted,
        persistenceMode,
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
