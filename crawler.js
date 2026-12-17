import axios from 'axios';
import * as cheerio from 'cheerio';
import { wrapper } from 'axios-cookiejar-support';
import { CookieJar } from 'tough-cookie';
import dotenv from 'dotenv';
import { pathToFileURL } from 'url';
import { loadSeenStore, saveSeenStore, getPersistenceMode } from './lib/store.js';
import { floorToMinute, formatIST, parsePortalDate, parsePortalDateTime } from './lib/time.js';
import { sendDualAlert, sendNtfyAlert } from './lib/notify.js';

dotenv.config();

function getConfig() {
  return {
    portalUrl: (process.env.PORTAL_URL || 'https://tp.bitmesra.co.in').replace(/\/+$/, ''),
    loginId: process.env.LOGIN_ID,
    password: process.env.PASSWORD,
    graduationYear: parseInt(process.env.GRADUATION_YEAR || '2028', 10),
    watchRoles: (process.env.WATCH_ROLES || '2M,3M,6M,FTE')
      .split(',')
      .map(r => r.trim().toUpperCase())
      .filter(Boolean),
    ntfyTopic: process.env.NTFY_TOPIC || 'bit-placement-anurag-9281',
    lookbackMinutes: parseInt(process.env.LOOKBACK_MINUTES || '15', 10),
    reminderBeforeEndHours: parseFloat(process.env.REMINDER_BEFORE_END_HOURS || '4'),
  };
}

function detectRoleType(text) {
  const t = (text || '').toLowerCase();
  if (t.includes('two months') || t.includes('2 month') || t.includes('2m') || t.includes('sip') || t.includes('summer')) return '2M';
  if (t.includes('three months') || t.includes('3 month') || t.includes('3m')) return '3M';
  if (t.includes('six months') || t.includes('6 month') || t.includes('6m') || t.includes('spring')) return '6M';
  if (t.includes('full time') || t.includes('fte') || t.includes('placement')) return 'FTE';
  return 'OTHER';
}

// Strict batch verification: 2028 batch is currently in 2nd/3rd year, eligible for 2M summer internships
function isDriveStrictlyEligibleForBatch(roleType, pageText, formTitle, userGradYear) {
  const text = `${formTitle} ${pageText}`.toLowerCase();

  if (userGradYear >= 2028 && (roleType === '6M' || roleType === 'FTE')) {
    if (!text.includes('2028') && !text.includes('2728')) {
      return false;
    }
  }

  const prevYrShort = (userGradYear - 1).toString().slice(-2);
  const userYrShort = userGradYear.toString().slice(-2);
  const sessionCode = `${prevYrShort}${userYrShort}`;

  if (text.includes(sessionCode) || text.includes(userGradYear.toString())) {
    return true;
  }

  if (roleType === '2M' && (text.includes('summer') || text.includes('internship'))) {
    return true;
  }

  return false;
}

/**
 * Evaluates whether an eligible job is newly posted (Starts From within lookback window)
 * and/or due for its pre-deadline confirmation alert (Ends On - reminderHours).
 */
export function evaluateJobTiming({
  startsAt,
  endsAt,
  now = new Date(),
  lookbackMinutes = 15,
  reminderHours = 4,
  existingRecord = null,
}) {
  const isExpired = Boolean(endsAt && now > endsAt);
  const windowStart = new Date(floorToMinute(now).getTime() - lookbackMinutes * 60 * 1000);

  const shouldAlertNew =
    !isExpired &&
    Boolean(startsAt) &&
    startsAt >= windowStart &&
    startsAt <= now &&
    !existingRecord?.notifiedNew;

  const remindAt = endsAt ? new Date(endsAt.getTime() - reminderHours * 60 * 60 * 1000) : null;
  const remindWindowEnd = remindAt ? new Date(remindAt.getTime() + lookbackMinutes * 60 * 1000) : null;

  const shouldRemindDeadline =
    !isExpired &&
    Boolean(remindAt) &&
    now >= remindAt &&
    now <= remindWindowEnd &&
    !existingRecord?.reminded4h;

  return { isExpired, shouldAlertNew, shouldRemindDeadline, windowStart, remindAt, remindWindowEnd };
}

export async function runScraper({ now = new Date() } = {}) {
  const cfg = getConfig();
  const persistenceMode = getPersistenceMode();

  console.log(`\n======================================================`);
  console.log(`[${formatIST(now)}] Running 24/7 Placement Monitor Cycle`);
  console.log(`Batch: ${cfg.graduationYear} | Roles: ${cfg.watchRoles.join(', ')} | Lookback: ${cfg.lookbackMinutes}m | Store: ${persistenceMode}`);
  console.log(`======================================================`);

  if (!cfg.loginId || !cfg.password) {
    console.error('[ERROR] Missing LOGIN_ID or PASSWORD in environment configuration.');
    return { success: false, error: 'Missing credentials', persistenceMode };
  }

  const jar = new CookieJar();
  const client = wrapper(
    axios.create({
      jar,
      withCredentials: true,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
      },
      maxRedirects: 10,
      timeout: 20000,
    })
  );

  const store = await loadSeenStore();
  let storeDirty = false;

  const markJob = (jobId, jobData) => {
    store.jobs[jobId] = {
      ...(store.jobs[jobId] || {}),
      recordedAt: new Date().toISOString(),
      ...jobData,
    };
    storeDirty = true;
  };

  const markNoticeSeen = (noticeId, noticeData) => {
    store.notices[noticeId] = {
      recordedAt: new Date().toISOString(),
      ...noticeData,
    };
    storeDirty = true;
  };

  try {
    await client.get(`${cfg.portalUrl}/login.html`);

    const params = new URLSearchParams();
    params.append('identity', cfg.loginId);
    params.append('password', cfg.password);
    params.append('submit', 'Login');

    const authRes = await client.post(`${cfg.portalUrl}/auth/login.html`, params.toString(), {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': `${cfg.portalUrl}/login.html`,
      },
    });

    const refreshHeader = authRes.headers['refresh'];
    let dashboardUrl = `${cfg.portalUrl}/index.html`;
    if (refreshHeader) {
      const match = refreshHeader.match(/url=(.*)/i);
      if (match) dashboardUrl = match[1].trim();
    }

    console.log('[AUTH] Logged in. Fetching student dashboard...');
    const dashRes = await client.get(dashboardUrl);
    const $dash = cheerio.load(dashRes.data);

    // Extract student's pre-computed eligible companies from #eligibleModal
    const officiallyEligibleCompanies = [];
    $dash('#eligibleModal .modal-body ul li').each((_, el) => {
      const name = $dash(el).text().trim();
      if (name) officiallyEligibleCompanies.push(name.toLowerCase());
    });

    console.log(`[PROFILE] Portal verified companies (${officiallyEligibleCompanies.length}):`, officiallyEligibleCompanies);

    const isFirstNoticeRun = Object.keys(store.notices || {}).length === 0;
    const newNotices = [];

    // Check live notice board (Shortlists, OA, Interview schedules)
    $dash('table.newseventsx1 tbody tr, .newseventsx1 tr').each((_, tr) => {
      const text = $dash(tr).text().replace(/\s+/g, ' ').trim();
      const dateText = $dash(tr).find('td').last().text().trim();
      if (!text || text.startsWith('Notification Details')) return;

      const noticeId = Buffer.from(text.slice(0, 80)).toString('base64');
      if (!store.notices[noticeId]) {
        markNoticeSeen(noticeId, { text, date: dateText });
        if (!isFirstNoticeRun) {
          newNotices.push({ text, date: dateText });
        }
      }
    });

    for (const notice of newNotices) {
      await sendNtfyAlert({
        ntfyTopic: cfg.ntfyTopic,
        portalUrl: cfg.portalUrl,
        title: 'BIT Placement Notice / Shortlist',
        message: notice.text,
        url: `${cfg.portalUrl}/index.html`,
        priority: '5',
      });
    }

    console.log('[JOBS] Fetching active openings from /applyjobs.html...');
    const jobsRes = await client.get(`${cfg.portalUrl}/applyjobs.html`);
    const $jobs = cheerio.load(jobsRes.data);

    const rows = $jobs('#job-listings tbody tr');
    console.log(`[JOBS] Total openings listed: ${rows.length}`);

    const newEligibleJobs = [];
    const remindedJobs = [];

    for (let i = 0; i < rows.length; i++) {
      const tr = rows.eq(i);
      const company = tr.find('td').eq(0).text().trim();
      const deadlineStr = tr.find('td').eq(1).text().trim();
      const postedOn = tr.find('td').eq(2).text().trim();
      const relInfoLink = tr.find('a[href*="job/info"]').attr('href');

      if (!company || !relInfoLink) continue;

      const jobId = relInfoLink.split('/').pop();
      const existing = store.jobs[jobId];

      // Skip jobs already permanently filtered out or already reminded 4h before deadline
      if (existing?.skipped || existing?.expired || existing?.reminded4h) {
        continue;
      }

      // 1. STRICT PORTAL ELIGIBILITY GATE (Only companies in your #eligibleModal list)
      const isOfficiallyEligible = officiallyEligibleCompanies.some(e =>
        company.toLowerCase().includes(e) || e.includes(company.toLowerCase())
      );

      if (!isOfficiallyEligible) {
        markJob(jobId, { company, isOfficiallyEligible: false, skipped: true });
        continue;
      }

      // 2. DATE-LEVEL DEADLINE PRE-FILTER
      const fallbackDeadlineDate = parsePortalDate(deadlineStr);
      if (fallbackDeadlineDate && fallbackDeadlineDate < now) {
        markJob(jobId, { company, deadline: deadlineStr, expired: true });
        continue;
      }

      const fullInfoUrl = relInfoLink.startsWith('http')
        ? relInfoLink
        : `${cfg.portalUrl}/${relInfoLink.replace(/^\//, '')}`;

      let roleType = 'OTHER';
      let designation = '';
      let ctcOrStipend = '';
      let pageText = '';
      let pageTitle = '';

      try {
        const detailRes = await client.get(fullInfoUrl);
        const $detail = cheerio.load(detailRes.data);
        pageText = $detail('body').text().replace(/\s+/g, ' ');
        pageTitle = $detail('title').text().trim();

        roleType = detectRoleType(pageText);

        const desigMatch = pageText.match(/Job Designation\s*([^\n\r|]{2,50})/i);
        if (desigMatch) designation = desigMatch[1].trim();

        const ctcMatch = pageText.match(/(?:CTC|Stipend)\s*(?:Rs\.?)?\s*([0-9,]+(?:\s*(?:LPA|per month|\/mo))?)/i);
        if (ctcMatch) ctcOrStipend = ctcMatch[0].trim();
      } catch (e) {
        console.error(`[WARNING] Failed to fetch details for ${company}:`, e.message);
        continue;
      }

      // 3. STRICT BATCH & ROLE ELIGIBILITY CHECK
      const isBatchEligible = isDriveStrictlyEligibleForBatch(roleType, pageText, pageTitle, cfg.graduationYear);
      const roleMatches = cfg.watchRoles.includes(roleType) || cfg.watchRoles.includes('ALL');

      if (!isBatchEligible || !roleMatches) {
        markJob(jobId, { company, roleType, isBatchEligible, skipped: true });
        continue;
      }

      const startsAt = parsePortalDateTime(pageText, 'Starts From');
      const endsAt = parsePortalDateTime(pageText, 'Ends On') || fallbackDeadlineDate;

      const timing = evaluateJobTiming({
        startsAt,
        endsAt,
        now,
        lookbackMinutes: cfg.lookbackMinutes,
        reminderHours: cfg.reminderBeforeEndHours,
        existingRecord: existing,
      });

      if (timing.isExpired) {
        markJob(jobId, { company, deadline: deadlineStr, endsAt: endsAt?.toISOString(), expired: true });
        continue;
      }

      const jobData = {
        company,
        roleType,
        designation: designation || roleType,
        deadline: deadlineStr,
        postedOn,
        ctc: ctcOrStipend,
        link: fullInfoUrl,
        graduationYear: cfg.graduationYear,
        startsAt: startsAt ? startsAt.toISOString() : null,
        endsAt: endsAt ? endsAt.toISOString() : null,
      };

      // A) New job alert (Starts From within past LOOKBACK_MINUTES)
      if (timing.shouldAlertNew) {
        console.log(`[MATCH:NEW] [${roleType}] ${company} (Starts From: ${formatIST(startsAt)})`);
        newEligibleJobs.push(jobData);
        markJob(jobId, { ...jobData, notifiedNew: true, notifiedNewAt: now.toISOString() });

        await sendDualAlert({
          ntfyTopic: cfg.ntfyTopic,
          portalUrl: cfg.portalUrl,
          title: `Active ${roleType} Opening: ${company}`,
          emailSubject: `[New ${roleType} Eligible Job] ${company}`,
          message: [
            `Company: ${company}`,
            designation ? `Role: ${designation}` : null,
            `Type: ${roleType}`,
            ctcOrStipend ? `Compensation: ${ctcOrStipend}` : null,
            startsAt ? `Starts From: ${formatIST(startsAt)}` : null,
            endsAt ? `Ends On: ${formatIST(endsAt)}` : `Deadline: ${deadlineStr}`,
            `Eligible Batch: ${cfg.graduationYear}`,
          ].filter(Boolean).join('\n'),
          url: fullInfoUrl,
          priority: '5',
        });
      }

      // B) 4-hour-before-Ends-On confirmation reminder ("Applied ???")
      if (timing.shouldRemindDeadline) {
        console.log(`[MATCH:4H_REMINDER] [${roleType}] ${company} (Ends On: ${formatIST(endsAt)})`);
        remindedJobs.push(jobData);
        markJob(jobId, { ...jobData, reminded4h: true, reminded4hAt: now.toISOString() });

        await sendDualAlert({
          ntfyTopic: cfg.ntfyTopic,
          portalUrl: cfg.portalUrl,
          title: `Applied ??? ${company} closes in ~${cfg.reminderBeforeEndHours}h`,
          emailSubject: `[Applied ???] ${company} (${roleType}) closes in ~${cfg.reminderBeforeEndHours} hours`,
          message: [
            `Confirmation Check: Have you applied to ${company}?`,
            designation ? `Role: ${designation}` : null,
            `Type: ${roleType}`,
            `Ends On: ${formatIST(endsAt)}`,
            `Eligible Batch: ${cfg.graduationYear}`,
            `If you already applied, ignore this reminder. Otherwise apply before the deadline!`,
          ].filter(Boolean).join('\n'),
          url: fullInfoUrl,
          priority: '5',
        });
      }
    }

    console.log(
      `[SUMMARY] Finished check. ${newEligibleJobs.length} new eligible, ${remindedJobs.length} 4h-reminders, ${newNotices.length} notices.`
    );
    return {
      success: true,
      newEligibleCount: newEligibleJobs.length,
      reminded4hCount: remindedJobs.length,
      newNoticesCount: newNotices.length,
      eligibleJobs: newEligibleJobs,
      remindedJobs,
      persistenceMode,
    };
  } catch (err) {
    console.error('[ERROR] Failure during scraper execution:', err.message);
    return { success: false, error: err.message, persistenceMode };
  } finally {
    if (storeDirty) {
      try {
        await saveSeenStore(store);
      } catch (err) {
        console.error('[STORE] Failed to persist seen store:', err.message);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runScraper();
}
