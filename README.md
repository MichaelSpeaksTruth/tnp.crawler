# Universal Training and Placement (T&P) Monitoring Engine

An open-source, automated recruitment tracking and real-time notification engine designed for university placement portals. The system autonomously monitors institutional portals, validates student eligibility criteria, discards expired listings, and broadcasts instant push alerts to mobile devices with zero external database dependencies.

---

## 1. Abstract and Purpose

University Training and Placement (T&P) portals frequently publish high-priority application windows, online assessment (OA) links, and interview schedules with minimal advance notice. Students face operational challenges in monitoring these portals continuously due to:

- Short application windows (frequently closing within 2 to 4 hours of posting).
- High volume of irrelevant postings (drives targeted at non-eligible batches, unpermitted degree branches, or completed academic sessions).
- Absence of native push notification infrastructure on institutional web platforms.

This project provides a universal, serverless monitoring engine that acts as a continuous background sentinel. It simulates secure student sessions, analyzes newly posted drives, filters for user-specific graduation batches and internship classifications, and delivers instant, high-priority notifications to mobile devices.

---

## 2. Core Architectural Principles

```text
+-----------------------------------------------------------------------------------+
|                        SCHEDULING & TRIGGER LAYER (Serverless)                    |
|         UptimeRobot HTTP Ping (Every 5 Minutes -> GET /api/check on Vercel)       |
|         [Built-in Silence Hours: 01:00 AM to 04:00 AM IST Auto-Skipped]           |
+------------------------------------------+----------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------+
|                        SESSION AND EXTRACTION SUBSYSTEM                           |
|   - HTTP Session Management (Cookie Jar Support via tough-cookie)                 |
|   - CodeIgniter / Apache Redirect & Refresh Header Resolution                     |
|   - Server-Side HTML DOM Parsing (cheerio)                                        |
+------------------------------------------+----------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------+
|                        INTELLIGENT FILTERING PIPELINE                             |
|   - Active Deadline Verification: Discards all expired listings (DD/MM/YYYY)     |
|   - Batch Eligibility Validator: Checks JAF session codes & graduation batch     |
|   - Role Classifier: Categorizes into 2M, 3M, 6M Internships and Full-Time (FTE) |
|   - Institutional Eligibility Cross-Check: Reads portal eligibility modals        |
+------------------------------------------+----------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------+
|                        DEDUPLICATION AND STATE STORAGE                            |
|   - Pluggable Ledger: Upstash Redis / Vercel KV, GitHub Gist, or seen_jobs.json   |
|   - Historical Drive Seeding: Eliminates duplicate notifications across cycles   |
+------------------------------------------+----------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------+
|                        DISPATCH AND ALERTING SUBSYSTEM                            |
|   - ntfy.sh Protocol: Priority 5 (Maximum Urgency) Heads-Up Push Notification    |
|   - Interactive Actions: One-click portal redirection from device lock screen     |
|   - Optional Email Relay: Automatic forwarding to personal inbox                  |
+-----------------------------------------------------------------------------------+
```

### 2.1. Flexible Zero-Maintenance State Persistence
The crawler deduplicates jobs and placement notices against a unified `{ jobs, notices }` ledger seeded from `seen_jobs.json`:
- **Upstash Redis / Vercel KV** (`upstash` mode): When `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) are set, state is persisted remotely across all serverless cold starts.
- **GitHub Gist** (`gist` mode): When `GITHUB_TOKEN` + `GIST_ID` are set, `seen_jobs.json` is stored in a private Gist.
- **Vercel `/tmp` Fallback** (`tmp-ephemeral` mode): If no external store is configured on Vercel, updates are cached in `/tmp/seen_jobs.json` (seeded from the bundled `seen_jobs.json`) without read-only filesystem errors.
- **Local Mode** (`local` mode): When running locally via `npm start` or `npm run check-now`, state is read from and written directly to `seen_jobs.json`.

### 2.2. Lightweight Session Emulation
Rather than spinning up resource-intensive headless browser runtimes (such as Chromium or Puppeteer, which consume 400 MB to 1 GB RAM and frequently crash on container free tiers), the engine performs pure HTTP session emulation with automated cookie persistence. A complete inspection cycle executes in under 3 seconds using less than 30 MB of system memory.

### 2.3. Universal Portal Compatibility
While configured out of the box for Sankalp Infotech (SIIPL) placement ERP systems (e.g., BIT Mesra at `tp.bitmesra.co.in`), the parser follows a modular pattern that can be extended to other university placement platforms (such as Superset or custom college portals) by implementing standard extraction interfaces.

---

## 3. Classification and Filtering Logic

### 3.1. Role Classification
Opportunities are classified using strict string pattern matching:

- **2M (Two-Month Internship)**: Summer Internship Programmes (SIP), 8-week engagements, summer placements.
- **3M (Three-Month Internship)**: Specialized intermediate internship drives.
- **6M (Six-Month Internship)**: Spring or final-semester industrial training drives.
- **FTE (Full-Time Employment)**: Direct graduate recruitment, Graduate Engineer Trainees (GET), campus placements.

### 3.2. Batch and Graduation Year Verification
To prevent junior students from receiving notifications for graduating batches:
- The engine checks Job Announcement Form (JAF) session identifiers. For example, `JAF-BITM2627` identifies the 2026-2027 graduating batch, whereas `JAF-BITM2728` identifies the 2027-2028 graduating batch.
- 6M and FTE drives targeted strictly at final-year batches are excluded for junior students unless the job description explicitly designates their graduating year.
- 2M drives targeted at pre-final year students (SIP) are prioritized.

### 3.3. Deadline Validation
Deadlines in the format `DD/MM/YYYY` are parsed into UTC timestamps and compared against current system time. Expired drives are automatically archived in `seen_jobs.json` as skipped, guaranteeing that only active opportunities trigger alerts.

---

## 4. Setup and Installation

### 4.1. Mobile Application Configuration (ntfy)
1. Install the **ntfy** application:
   - Android: Available via Google Play and F-Droid.
   - iOS: Available via Apple App Store.
2. Open the application, tap **+ (Subscribe to topic)**.
3. Choose a private, high-entropy topic name (e.g., `bit-placement-student-9821`).
4. In device settings:
   - Enable notifications for ntfy.
   - Permit lock-screen banners and sound.
   - Set battery management to **Unrestricted** to prevent the operating system from terminating background sync.

### 4.2. Cloud Execution Setup (Vercel + UptimeRobot)

This is the recommended deployment method. Vercel Hobby hosts the serverless scraper endpoints (`/` and `/api/check`), and UptimeRobot triggers checks every 5 minutes without hitting Vercel's Hobby cron limits.

#### Step 1: Push to a Private GitHub Repository
1. Create a **Private** repository on GitHub (so your `seen_jobs.json` seed remains private).
2. Push this codebase to `main`:
   ```bash
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
   git branch -M main
   git push -u origin main
   ```

#### Step 2: Import and Deploy on Vercel
1. Go to [vercel.com/new](https://vercel.com/new) and import your repository.
2. Keep **Root Directory** as `./` and **Application Preset** as `Node` (default **Build and Output Settings**).
3. Expand **Environment Variables** and import or paste your `.env` file (`PORTAL_URL`, `LOGIN_ID`, `PASSWORD`, `GRADUATION_YEAR`, `WATCH_ROLES`, `NTFY_TOPIC`).
   - *(Recommended for cold-start persistence)* Also add **Upstash Redis / Vercel KV** (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) or **GitHub Gist** (`GITHUB_TOKEN`, `GIST_ID`), plus optional `CRON_SECRET`.
4. Click **Deploy**. Your check endpoint will be:
   ```text
   https://<your-project-name>.vercel.app/api/check
   ```

#### Step 3: Configure UptimeRobot (5-Minute Polling)
1. In UptimeRobot, create a new **HTTP(s)** monitor.
2. Set the **URL** to `https://<your-project-name>.vercel.app/api/check` (append `?secret=YOUR_CRON_SECRET` if you configured `CRON_SECRET`).
3. Set **Monitoring Interval** to **5 minutes**.
4. Save the monitor.

*(Note: [.github/workflows/check-jobs.yml](.github/workflows/check-jobs.yml) has scheduled triggers disabled and remains available for manual `workflow_dispatch` runs only.)*

---

## 5. Execution Schedules and Silence Hours

### 5.1. Active vs. Silence Hours (IST)
Because UptimeRobot's free tier pings continuously every 5 minutes, `/api/check` enforces silence hours in code using IST (`Asia/Kolkata`):

- **Active Window**: `04:00 AM` to `01:00 AM` IST — triggers a full portal check and sends `ntfy.sh` push alerts for new eligible drives and notices.
- **Silence Window**: `01:00 AM` to `04:00 AM` IST — immediately returns HTTP `200 OK` (`{ "triggered": false, "skipped": true }`) without hitting the institutional portal, keeping UptimeRobot green.
- **Manual Override**: Append `?force=true` to `/api/check` to run a manual check during silence hours.

---

## 6. Local Daemon and Webhook Execution

For users operating a local server, Raspberry Pi, or continuous container:

### 6.1. Environment Configuration
Create a local `.env` file based on `.env.example`:

```env
PORTAL_URL=https://tp.bitmesra.co.in
LOGIN_ID=your_roll_number
PASSWORD=your_password
GRADUATION_YEAR=2028
WATCH_ROLES=2M,3M,6M,FTE
NTFY_TOPIC=bit-placement-student-9821
CHECK_INTERVAL_MINUTES=10
```

### 6.2. CLI Commands
```bash
# Install dependencies
npm ci

# Execute a one-time crawl cycle
npm run check-now

# Start the continuous background server (HTTP server + automated timer)
npm start
```

### 6.3. Health and Webhook Endpoints
Both the Vercel serverless deployment and local `npm start` expose:
- `GET /`: Returns service health, IST timestamp, silence-window status, active persistence mode, and counts of tracked opportunities and notices.
- `GET /api/check` (also accepts `HEAD` and `POST`): Triggers an immediate scraping cycle unless `01:00 – 04:00 IST` silence hours are active (override with `?force=true`). Ideal for UptimeRobot 5-minute monitoring.

---

## 7. Extending for Other Institutional Portals

To adapt this framework for another university placement portal:

1. Create a portal driver in `adapters/<institution_name>.js`.
2. Implement the standard driver interface:
   - `login(client, credentials)`: Manages cookie/token authentication.
   - `getStudentProfile(client)`: Retrieves batch, department, and eligible companies.
   - `getJobFeed(client)`: Parses the recruitment drive table.
   - `getJobDetails(client, jobUrl)`: Extracts designation, CTC/stipend, deadlines, and criteria.
3. Import the adapter into `crawler.js`.

---

## 8. Security and Compliance

- **No Credential Exposure**: Credentials are never hardcoded or committed to git. They are managed exclusively through environment variables or GitHub encrypted secrets.
- **Respectful Crawling**: The engine completes its inspection in a few seconds, automatically pauses during `01:00 – 04:00 IST` silence hours, and skips already-evaluated listings via the deduplication ledger.
- **Sanitized State Storage**: `seen_jobs.json` records only public identifiers, company titles, and review timestamps. No personal student records or passwords are saved to disk.

---

## 9. Governance and License

This project is licensed under the **Apache License, Version 2.0**. See the [LICENSE](LICENSE) file for terms and conditions.

Contributions, bug reports, and portal adapter submissions are welcome. Please consult [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) for contribution guidelines and security disclosure policies.
