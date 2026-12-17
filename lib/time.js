const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the current IST clock components and whether the 01:00–04:00 IST silence window is active.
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
  const inSilenceHours = hour >= 1 && hour < 4;

  return { hour, minute, formatted, inSilenceHours };
}

/**
 * Parses a DD/MM/YYYY portal deadline into an end-of-day IST Date object.
 */
export function parsePortalDate(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('/');
  if (parts.length !== 3) return null;

  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (!day || !month || !year) return null;

  const pad = n => String(n).padStart(2, '0');
  const parsed = new Date(`${year}-${pad(month)}-${pad(day)}T23:59:59+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
