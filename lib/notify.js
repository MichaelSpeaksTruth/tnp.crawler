import axios from 'axios';
import nodemailer from 'nodemailer';

function sanitizeHeaderValue(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

function getEmailConfig() {
  const to = process.env.ALERT_EMAIL_TO || process.env.EMAIL_TO || process.env.EMAIL_USER;
  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey && to) {
    return {
      provider: 'resend',
      apiKey: resendApiKey,
      from: process.env.ALERT_EMAIL_FROM || 'Placement Monitor <onboarding@resend.dev>',
      to,
    };
  }

  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;
  if (user && pass && to) {
    const host = process.env.SMTP_HOST;
    const port = parseInt(process.env.SMTP_PORT || '465', 10);
    return {
      provider: 'smtp',
      host,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      user,
      pass,
      from: process.env.ALERT_EMAIL_FROM || `"Placement Monitor" <${user}>`,
      to,
    };
  }

  return null;
}

/**
 * Reports whether an email delivery provider (Resend or SMTP/Gmail) is configured.
 */
export function isEmailConfigured() {
  return Boolean(getEmailConfig());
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

/**
 * Sends an email alert via Resend API or SMTP (Gmail/custom SMTP).
 */
export async function sendEmailAlert({ subject, text }) {
  const cfg = getEmailConfig();
  if (!cfg) {
    console.log('[EMAIL] Skipped (configure RESEND_API_KEY + ALERT_EMAIL_TO, or EMAIL_USER + EMAIL_PASS + ALERT_EMAIL_TO).');
    return false;
  }

  try {
    if (cfg.provider === 'resend') {
      await axios.post(
        'https://api.resend.com/emails',
        {
          from: cfg.from,
          to: [cfg.to],
          subject,
          text,
        },
        {
          headers: {
            Authorization: `Bearer ${cfg.apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 10000,
        }
      );
      console.log(`[EMAIL] Sent via Resend: "${subject}"`);
      return true;
    }

    const transportConfig = cfg.host
      ? { host: cfg.host, port: cfg.port, secure: cfg.secure, auth: { user: cfg.user, pass: cfg.pass } }
      : { service: 'gmail', auth: { user: cfg.user, pass: cfg.pass } };

    const transporter = nodemailer.createTransport(transportConfig);
    await transporter.sendMail({
      from: cfg.from,
      to: cfg.to,
      subject,
      text,
    });
    console.log(`[EMAIL] Sent via SMTP: "${subject}"`);
    return true;
  } catch (err) {
    console.error('[EMAIL] Delivery failed:', err.message);
    return false;
  }
}

/**
 * Sends both an ntfy push notification and an email alert in parallel.
 */
export async function sendDualAlert({ ntfyTopic, portalUrl, title, emailSubject, message, url, priority = '5' }) {
  const fullMessage = url ? `${message}\n\nPortal Link: ${url}` : message;
  const [ntfySent, emailSent] = await Promise.all([
    sendNtfyAlert({ ntfyTopic, portalUrl, title, message, url, priority }),
    sendEmailAlert({ subject: emailSubject || title, text: fullMessage }),
  ]);
  return { ntfySent, emailSent };
}
