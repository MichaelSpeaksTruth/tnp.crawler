const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the current IST clock components and formatted timestamp.
 */
export function getISTTimeInfo(date = new Date()) {
  const istDate = new Date(date.getTime() + IST_OFFSET_MS);
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();
  const second = istDate.getUTCSeconds();

  const pad = n => String(n).padStart(2, '0');
  const year = istDate.getUTCFullYear();
  const month = pad(istDate.getUTCMonth() + 1);
  const day = pad(istDate.getUTCDate());

  const formatted = `${year}-${month}-${day} ${pad(hour)}:${pad(minute)}:${pad(second)} IST`;
  return { hour, minute, formatted };
}

/**
 * Formats a Date object as a human-readable IST timestamp.
 */
export function formatIST(date) {
  if (!date || Number.isNaN(date.getTime())) return '';
  return getISTTimeInfo(date).formatted;
}

/**
 * Floors a Date down to the start of its UTC minute boundary.
 */
export function floorToMinute(date = new Date()) {
  return new Date(Math.floor(date.getTime() / 60000) * 60000);
}

/**
 * Parses a DD/MM/YYYY portal deadline into an end-of-day IST Date object.
 */
export function parsePortalDate(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.trim().split(/[-/]/);
  if (parts.length !== 3) return null;

  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (!day || !month || !year) return null;

  const pad = n => String(n).padStart(2, '0');
  const parsed = new Date(`${year}-${pad(month)}-${pad(day)}T23:59:59+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Parses a portal registration timestamp such as "Starts From: 15-12-2026 [11:28 AM]" in IST.
 */
export function parsePortalDateTime(text, label) {
  if (!text || !label) return null;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(
    `${escaped}\\s*:\\s*(\\d{1,2})[-/](\\d{1,2})[-/](\\d{4})\\s*\\[\\s*(\\d{1,2}):(\\d{2})\\s*(AM|PM)\\s*\\]`,
    'i'
  );
  const match = text.match(regex);
  if (!match) return null;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  let hour = parseInt(match[4], 10);
  const minute = parseInt(match[5], 10);
  const meridiem = match[6].toUpperCase();

  if (meridiem === 'AM' && hour === 12) hour = 0;
  else if (meridiem === 'PM' && hour !== 12) hour += 12;

  const pad = n => String(n).padStart(2, '0');
  const parsed = new Date(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
