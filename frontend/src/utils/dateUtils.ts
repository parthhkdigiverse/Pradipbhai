/**
 * Returns today's date as YYYY-MM-DD string using LOCAL timezone (not UTC).
 * This avoids date-shift issues on VPS servers where Date.toISOString() returns UTC.
 */
export function localDateStr(date?: Date | number): string {
  const d = date ? new Date(date) : new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns YYYY-MM-DD for N days ago using LOCAL timezone.
 */
export function localDateStrDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return localDateStr(d);
}

function getJobCreatedMs(raw?: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, day] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, day).getTime();
  }
  const t = new Date(trimmed).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function getJobIdTimestamp(id?: string): number {
  if (!id) return 0;
  const match = String(id).match(/^job-(\d+)/);
  return match ? Number(match[1]) || 0 : 0;
}

/**
 * Compares two jobs chronologically by creation date, breaking same-day ties
 * using the embedded timestamp in `job-<ms>` IDs and then lexical ID order.
 */
export function compareJobsByCreatedAsc(a: { createdAt?: string; id?: string }, b: { createdAt?: string; id?: string }): number {
  const dateDiff = getJobCreatedMs(a?.createdAt) - getJobCreatedMs(b?.createdAt);
  if (dateDiff !== 0) return dateDiff;
  const idTsDiff = getJobIdTimestamp(a?.id) - getJobIdTimestamp(b?.id);
  if (idTsDiff !== 0) return idTsDiff;
  return String(a?.id || '').localeCompare(String(b?.id || ''));
}
