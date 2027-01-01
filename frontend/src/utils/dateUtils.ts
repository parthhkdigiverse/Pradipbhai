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

/** Returns YYYY-MM-DD in IST (Asia/Kolkata) regardless of PC timezone. */
export function istDateStr(date?: Date | number): string {
  const d = date !== undefined ? new Date(date) : new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Returns HH:MM (24-hour) in IST (Asia/Kolkata) regardless of PC timezone. */
export function istTimeHHMM(date?: Date | number): string {
  const d = date !== undefined ? new Date(date) : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${hh}:${get('minute')}`;
}

/** Parses YYYY-MM-DD + HH:MM in IST (+05:30) to epoch milliseconds. */
export function parseIstDateTimeMs(dateStr: string, hhmm: string): number {
  const d = String(dateStr || '').trim().slice(0, 10);
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !m) return Date.now();
  const hh = String(parseInt(m[1], 10)).padStart(2, '0');
  const mm = String(parseInt(m[2], 10)).padStart(2, '0');
  const ms = Date.parse(`${d}T${hh}:${mm}:00+05:30`);
  return Number.isNaN(ms) ? Date.now() : ms;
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

function parseIsoOrUtcMs(raw?: string): number {
  if (!raw) return 0;
  const str = String(raw).trim();
  if (!str) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, day] = str.split('-').map(Number);
    return new Date(y, m - 1, day).getTime();
  }
  const normalized = str.includes('T') && !str.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(str) ? `${str}Z` : str;
  const ms = new Date(normalized).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function getInvoiceDayMs(item: any): number {
  const rawDate = item?.issueDate || item?.date || item?.jobRef?.createdAt || item?.createdAt || item?.created_at;
  const ms = getJobCreatedMs(rawDate ? String(rawDate).split('T')[0] : '');
  if (ms > 0) {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  return 0;
}

function getInvoiceExactMs(item: any): number {
  if (item?.created_at) {
    const ms = parseIsoOrUtcMs(item.created_at);
    if (ms > 0) return ms;
  }
  if (item?.createdAt) {
    const ms = parseIsoOrUtcMs(item.createdAt);
    if (ms > 0) return ms;
  }
  const jobIdTs = getJobIdTimestamp(item?.jobRef?.id || item?.jobId || item?.id);
  if (jobIdTs > 0) return jobIdTs;
  return getJobCreatedMs(item?.issueDate || item?.date);
}

function getInvoiceSeqNum(invoiceNumber?: string): number {
  if (!invoiceNumber) return 0;
  const match = String(invoiceNumber).match(/(\d+)$/);
  return match ? Number(match[1]) || 0 : 0;
}

/**
 * Compares two invoices (or uninvoiced draft job entries) chronologically,
 * breaking same-day ties via exact creation timestamp, job ID timestamp, invoice number, and ID.
 */
export function compareInvoicesByCreatedAsc(a: any, b: any): number {
  const dayDiff = getInvoiceDayMs(a) - getInvoiceDayMs(b);
  if (dayDiff !== 0) return dayDiff;
  const exactDiff = getInvoiceExactMs(a) - getInvoiceExactMs(b);
  if (exactDiff !== 0) return exactDiff;
  const seqDiff = getInvoiceSeqNum(a?.invoiceNumber || a?.invoice_number) - getInvoiceSeqNum(b?.invoiceNumber || b?.invoice_number);
  if (seqDiff !== 0) return seqDiff;
  return String(a?.id || '').localeCompare(String(b?.id || ''));
}
