export const ERA_BE = 'BE';
export const ERA_CE = 'CE';

const pad2 = (n) => String(n).padStart(2, '0');
const digitsOnly = (value) => String(value ?? '').replace(/[^0-9]/g, '');

export function formatDate(date, era = ERA_CE) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const d = pad2(date.getDate());
  const m = pad2(date.getMonth() + 1);
  const y = date.getFullYear() + (era === ERA_BE ? 543 : 0);
  return `${d}/${m}/${y}`;
}

export function formatDateInputValue(value) {
  const raw = digitsOnly(value).slice(0, 8);
  let out = raw.slice(0, 2);
  if (raw.length >= 3) out += `/${raw.slice(2, 4)}`;
  if (raw.length >= 5) out += `/${raw.slice(4, 8)}`;
  return out;
}

export function formatMonthYearInputValue(value) {
  const raw = digitsOnly(value).slice(0, 6);
  let out = raw.slice(0, 2);
  if (raw.length >= 3) out += `/${raw.slice(2, 6)}`;
  return out;
}

export function formatTimeInputValue(value, padThreeDigits = false) {
  let raw = digitsOnly(value).slice(0, 4);
  if (padThreeDigits && raw.length === 3) raw = `0${raw}`;
  if (raw.length === 3) return raw;
  let out = raw.slice(0, 2);
  if (raw.length >= 3) out += `:${raw.slice(2, 4)}`;
  return out;
}

export function parseTime24(str) {
  if (!str) return null;
  const match = String(str).match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export function clearLegacyPatientStore() {
  try {
    globalThis.localStorage?.removeItem('sharedPatientInfo');
  } catch {
    // Ignore storage-restricted contexts.
  }
}

export function parseClinicalDate(value) {
  let raw = String(value || '').trim();
  if (!raw) return null;
  if (/^\d{8}$/.test(raw)) raw = formatDateInputValue(raw);
  const iso = raw.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  const full = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const partial = raw.match(/^(\d{1,2})\/(\d{4})$/);
  let year, month, day;
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = iso[3] ? Number(iso[3]) : undefined;
  } else if (full) {
    year = Number(full[3]);
    month = Number(full[2]);
    day = Number(full[1]);
  } else if (partial) {
    year = Number(partial[2]);
    month = Number(partial[1]);
  } else if (/^\d{4}$/.test(raw)) {
    year = Number(raw);
  } else {
    return null;
  }
  if (!iso && year >= 2300) year -= 543;
  if (year < 100 || year > 2299 || (month !== undefined && (month < 1 || month > 12))) return null;
  if (day !== undefined) {
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  }
  const precision = day !== undefined ? 'day' : month !== undefined ? 'month' : 'year';
  return {
    year,
    month,
    day,
    precision,
    iso:
      String(year).padStart(4, '0') +
      (month !== undefined ? `-${pad2(month)}` : '') +
      (day !== undefined ? `-${pad2(day)}` : ''),
  };
}

// Mandatory human-readable format: DD/MM/YYYY with leading zeros (BE in Thai, CE in English).
// Preserves genuinely incomplete month/year or year-only precision without inventing a day.
export function displayDate(value, language) {
  const d = parseClinicalDate(value);
  if (!d) return String(value || '');
  const y = d.year + (language === 'th' ? 543 : 0);
  return (d.day !== undefined ? `${pad2(d.day)}/` : '') + (d.month !== undefined ? `${pad2(d.month)}/` : '') + y;
}

export function formatTimestampLocal(isoTimestamp, language = 'en') {
  if (!isoTimestamp) return '';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return String(isoTimestamp);
  const d = formatDate(date, language === 'th' ? ERA_BE : ERA_CE);
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return `${hh}:${mm} on ${d}`;
}

export function exactDate(value) {
  const d = parseClinicalDate(value);
  return d?.precision === 'day' ? d : null;
}

const utc = (d) => Date.UTC(d.year, d.month - 1, d.day);

export function calculateAge(dob, reference) {
  const d = exactDate(dob);
  const r = exactDate(reference);
  if (!d || !r || utc(d) > utc(r)) return null;
  return r.year - d.year - Number(r.month < d.month || (r.month === d.month && r.day < d.day));
}

export function addCalendarDays(value, days) {
  const d = exactDate(value);
  if (!d) return '';
  const date = new Date(utc(d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function inclusiveDays(start, end) {
  const a = exactDate(start);
  const b = exactDate(end);
  return a && b && utc(b) >= utc(a) ? (utc(b) - utc(a)) / 86400000 + 1 : null;
}

export function today() {
  return formatDate(new Date(), ERA_CE);
}

export function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
