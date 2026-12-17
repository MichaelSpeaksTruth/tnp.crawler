import axios from 'axios';

function sanitizeHeaderValue(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Sends a push notification to ntfy.sh.
 */
export async function sendNtfyAlert({ ntfyTopic, portalUrl, title, message, url, priority = '5' }) {
  const ntfyUrl = `https://ntfy.sh/${ntfyTopic}`;
  const targetUrl = url || portalUrl;
  try {
    await axios.post(ntfyUrl, message, {
      headers: {
        'Title': sanitizeHeaderValue(title),
        'Priority': String(priority),
        'Click': targetUrl,
        'Actions': `view, Open Portal, ${targetUrl}`,
      },
      timeout: 10000,
    });
    console.log(`[NTFY] Notification delivered: "${title}"`);
    return true;
  } catch (err) {
    console.error('[NTFY] Delivery failed:', err.message);
    return false;
  }
}
