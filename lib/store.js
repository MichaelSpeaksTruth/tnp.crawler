import axios from 'axios';
import fs from 'fs';
import path from 'path';

const STORE_KEY = 'tnp_crawler_seen_store';
const TMP_SEEN_FILE = '/tmp/seen_jobs.json';

function getBundledSeenFile() {
  if (process.env.DATA_DIR) {
    return path.resolve(process.env.DATA_DIR, 'seen_jobs.json');
  }
  return path.join(process.cwd(), 'seen_jobs.json');
}

function getUpstashConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

function getGistConfig() {
  const token = process.env.GITHUB_TOKEN;
  const gistId = process.env.GIST_ID;
  if (token && gistId) {
    return { token, gistId };
  }
  return null;
}

function normalizeStore(raw) {
  return {
    jobs: raw?.jobs && typeof raw.jobs === 'object' ? raw.jobs : {},
    notices: raw?.notices && typeof raw.notices === 'object' ? raw.notices : {},
  };
}

function readLocalFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      return normalizeStore(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
    }
  } catch (err) {
    console.error(`[STORE] Failed reading ${filePath}:`, err.message);
  }
  return null;
}

function readBundledSeed() {
  return readLocalFile(getBundledSeenFile()) || { jobs: {}, notices: {} };
}

/**
 * Reports which storage backend is active for seen-state persistence.
 */
export function getPersistenceMode() {
  if (getUpstashConfig()) return 'upstash';
  if (getGistConfig()) return 'gist';
  if (process.env.VERCEL) return 'tmp-ephemeral';
  return 'local';
}

/**
 * Loads the seen jobs and notices store from the configured backend, falling back to bundled seed data.
 */
export async function loadSeenStore() {
  const mode = getPersistenceMode();

  if (mode === 'upstash') {
    const { url, token } = getUpstashConfig();
    try {
      const res = await axios.get(`${url}/get/${STORE_KEY}`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000,
      });
      if (res.data?.result) {
        const parsed = typeof res.data.result === 'string'
          ? JSON.parse(res.data.result)
          : res.data.result;
        return normalizeStore(parsed);
      }
    } catch (err) {
      console.error('[STORE] Upstash read failed, falling back to bundled seed:', err.message);
    }
    return readBundledSeed();
  }

  if (mode === 'gist') {
    const { token, gistId } = getGistConfig();
    try {
      const res = await axios.get(`https://api.github.com/gists/${gistId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
        },
        timeout: 10000,
      });
      const content = res.data?.files?.['seen_jobs.json']?.content;
      if (content) {
        return normalizeStore(JSON.parse(content));
      }
    } catch (err) {
      console.error('[STORE] Gist read failed, falling back to bundled seed:', err.message);
    }
    return readBundledSeed();
  }

  if (mode === 'tmp-ephemeral') {
    return readLocalFile(TMP_SEEN_FILE) || readBundledSeed();
  }

  return readBundledSeed();
}

/**
 * Persists the seen jobs and notices store to the active backend.
 */
export async function saveSeenStore(store) {
  const normalized = normalizeStore(store);
  const serialized = JSON.stringify(normalized, null, 2);
  const mode = getPersistenceMode();

  if (mode === 'upstash') {
    const { url, token } = getUpstashConfig();
    await axios.post(`${url}/set/${STORE_KEY}`, serialized, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'text/plain',
      },
      timeout: 10000,
    });
    return;
  }

  if (mode === 'gist') {
    const { token, gistId } = getGistConfig();
    await axios.patch(
      `https://api.github.com/gists/${gistId}`,
      { files: { 'seen_jobs.json': { content: serialized } } },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
        },
        timeout: 10000,
      }
    );
    return;
  }

  const targetFile = mode === 'tmp-ephemeral' ? TMP_SEEN_FILE : getBundledSeenFile();
  fs.writeFileSync(targetFile, serialized, 'utf-8');
}
