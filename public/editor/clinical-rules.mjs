import { displayDate, parseClinicalDate } from './dates.mjs';

// Full hospital number validation (preserves complete string and clinic suffix).
export function validHn(hn) {
  return /^[0-9]{1,7}\/[0-9]{2}-[0-9]{1,4}$/.test(String(hn ?? '').trim());
}

// Rejects masked/redacted identifiers (e.g. "*************", "XXXX-XXXX", "###").
export function isMaskedValue(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return false;
  const compact = trimmed.replace(/[\s\-/]/g, '');
  if (!compact) return true;
  if (/^[*•#?]+$/.test(compact)) return true;
  if (/^[xX]+$/.test(compact) && compact.length >= 3) return true;
  if ((compact.match(/\*/g) || []).length >= 3) return true;
  return false;
}

// Preserves generic identification numbers as strings (leading zeros, alphanumeric, punctuation).
// Applies Thai National ID hyphenation ONLY when explicitly classified as thaiNationalId.
export function normaliseIdentificationNumber(value, idType = 'unspecified') {
  const raw = String(value ?? '').trim();
  if (!raw || isMaskedValue(raw)) return '';
  if (idType === 'thaiNationalId') {
    const digits = raw.replace(/[-\s]/g, '');
    if (/^\d{13}$/.test(digits)) {
      return `${digits[0]}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits[12]}`;
    }
  }
  return raw;
}

export function validateIdentificationNumber(value, idType = 'unspecified') {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (isMaskedValue(raw)) return 'Masked or incomplete identifier cannot be imported as verified';
  if (idType === 'thaiNationalId' && !/^\d{13}$/.test(raw.replace(/[-\s]/g, ''))) {
    return 'Thai National ID must contain 13 digits';
  }
  return '';
}

export function identificationLabel(idType, language) {
  const table = {
    unspecified: ['เลขที่เอกสารแสดงตน', 'Identification No.'],
    thaiNationalId: ['เลขประจำตัวประชาชน', 'National ID'],
    passport: ['เลขที่หนังสือเดินทาง', 'Passport no.'],
    workPermit: ['เลขที่ใบอนุญาตทำงาน', 'Work permit no.'],
    other: ['เลขที่เอกสารแสดงตน', 'Identification No.'],
  };
  const pair = table[idType] || table.unspecified;
  return pair[language === 'en' ? 1 : 0];
}

// Preserves exact source laboratory strings unmodified (e.g. "NR", "Non-reactive", "<20", "125.5", ">1:32").
export function preserveLabResult(value) {
  const raw = String(value ?? '').trim();
  if (!raw || isMaskedValue(raw)) return '';
  return raw;
}

// Internal qualitative classification for RPR without altering the displayed source string.
export function classifyRprQualitative(result) {
  const compact = String(result ?? '').replace(/[\s_-]/g, '').toLowerCase();
  if (!compact) return 'empty';
  if (/^(nr|negative|nonreactive|nonreactivity|nonreac|notreactive|neg)$/.test(compact)) return 'non-reactive';
  if (/^(reactive|positive|pos|weaklyreactive|borderline)/.test(compact) || /1\s*:\s*\d+/.test(String(result))) return 'reactive';
  return 'other';
}

// Formats RPR display string strictly omitting empty manual titers (never prints "1:").
export function formatRprDisplay({ result, titer, date, language = 'en' }) {
  const cleanResult = preserveLabResult(result);
  if (!cleanResult) return '';
  const cleanTiter = String(titer ?? '').trim().replace(/^1\s*:\s*/, '');
  const parts = [cleanResult];
  if (cleanTiter) parts.push(`(1:${cleanTiter})`);
  const cleanDate = date ? displayDate(date, language) : '';
  if (cleanDate) parts.push(`(${cleanDate})`);
  return parts.join(' ');
}

export function isIsoClinicalDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && parseClinicalDate(value)?.iso === value;
}
