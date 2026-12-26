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
    unspecified: ['เลขที่เอกสารแสดงตนที่บันทึกไว้ในระบบ', 'Identification No.'],
    thaiNationalId: ['เลขประจำตัวประชาชน', 'National ID'],
    passport: ['เลขที่หนังสือเดินทาง', 'Passport no.'],
    workPermit: ['เลขที่ใบอนุญาตทำงาน', 'Work permit no.'],
    other: ['เลขที่เอกสารแสดงตนที่บันทึกไว้ในระบบ', 'Identification No.'],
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

const isCd4PercentTest = (name) => {
  const n = String(name ?? '').toLowerCase();
  return n.includes('cd4') && (n.includes('%') || n.includes('percent'));
};
const isCd4CountTest = (name) => {
  const n = String(name ?? '').toLowerCase();
  return n.includes('cd4') && !isCd4PercentTest(name);
};
const isReportedLab = (lab) => {
  const r = preserveLabResult(lab?.result);
  return Boolean(r) && !/^(pending|รอผลการตรวจ)$/i.test(r);
};
const sortableDate = (lab) => parseClinicalDate(lab?.date)?.iso || '';

// All laboratory observations retrieved from our clinic's HIS are internal clinic records.
// Absolute CD4 count takes precedence when selecting the primary observation date.
// Count and percentage are combined ONLY when sharing the exact same specimen date unambiguously.
export function selectCd4Observation(results = [], mode = 'earliest') {
  const valid = results.filter((lab) => isReportedLab(lab) && sortableDate(lab));
  const counts = valid.filter((lab) => isCd4CountTest(lab.test));
  const percents = valid.filter((lab) => isCd4PercentTest(lab.test));

  const sortByDate = (a, b) =>
    mode === 'latest'
      ? sortableDate(b).localeCompare(sortableDate(a))
      : sortableDate(a).localeCompare(sortableDate(b));

  const sortedCounts = [...counts].sort(sortByDate);
  const sortedPercents = [...percents].sort(sortByDate);

  if (!sortedCounts.length && !sortedPercents.length) return null;

  if (!sortedCounts.length) {
    const primaryDate = sortableDate(sortedPercents[0]);
    const sameDate = sortedPercents.filter((l) => sortableDate(l) === primaryDate);
    return {
      mode,
      ambiguous: sameDate.length > 1,
      count: null,
      countDate: null,
      countUnit: null,
      percent: sameDate.length === 1 ? preserveLabResult(sameDate[0].result).replace(/\s*%$/, '') : null,
      percentDate: primaryDate,
      countCandidates: [],
      percentCandidates: sameDate,
      sameDate: false,
    };
  }

  const primaryDate = sortableDate(sortedCounts[0]);
  const countsOnDate = sortedCounts.filter((l) => sortableDate(l) === primaryDate);
  const matchingPercents = sortedPercents.filter((l) => sortableDate(l) === primaryDate);
  const fallbackPercent = !matchingPercents.length && sortedPercents.length ? sortedPercents[0] : null;
  const fallbackPercentsOnDate = fallbackPercent
    ? sortedPercents.filter((l) => sortableDate(l) === sortableDate(fallbackPercent))
    : [];

  const ambiguousCount = countsOnDate.length > 1;
  const ambiguousPercent = matchingPercents.length > 1 || (!matchingPercents.length && fallbackPercentsOnDate.length > 1);
  const chosenCount = countsOnDate.length === 1 ? countsOnDate[0] : null;
  const chosenPercent = matchingPercents.length === 1
    ? matchingPercents[0]
    : (!matchingPercents.length && fallbackPercentsOnDate.length === 1 ? fallbackPercentsOnDate[0] : null);

  return {
    mode,
    ambiguous: ambiguousCount || ambiguousPercent,
    count: chosenCount ? preserveLabResult(chosenCount.result) : null,
    countDate: primaryDate,
    countUnit: chosenCount?.unit || 'cells/mm³',
    percent: chosenPercent ? preserveLabResult(chosenPercent.result).replace(/\s*%$/, '') : null,
    percentDate: chosenPercent ? sortableDate(chosenPercent) : null,
    countCandidates: countsOnDate,
    percentCandidates: matchingPercents.length ? matchingPercents : fallbackPercentsOnDate,
    sameDate: Boolean(chosenPercent && sortableDate(chosenPercent) === primaryDate),
  };
}

export function isViralLoadTest(name) {
  const n = String(name ?? '').toLowerCase().replaceAll('_', ' ');
  return (
    (/viral[\s-]*load/.test(n) || n === 'vl' || (/hiv/.test(n) && /\brna\b|\bvl\b/.test(n))) &&
    !/\blog\b/.test(n) &&
    !/hcv|hbv/.test(n)
  );
}

export function isRprTest(name) {
  const test=String(name??'').toLowerCase();
  return /\brpr\b/.test(test)&&!isVdrlTest(test)&&!isTphaTest(test);
}

export function isVdrlTest(name) {
  return String(name ?? '').toLowerCase().includes('vdrl');
}

export function isTphaTest(name) {
  const n = String(name ?? '').toLowerCase();
  return /tpha|tp-pa|tppa/.test(n);
}

export function selectLatestByCategory(results = []) {
  const matchers = {
    hivVl: isViralLoadTest,
    rpr: isRprTest,
    vdrl: isVdrlTest,
    tpha: isTphaTest,
    creatinine: (n) => n.includes('creatinine') && !/urine|clearance/.test(n),
    egfr: (n) => n.includes('egfr'),
    phosphate: (n) => /phosphat|phosphor|po4/.test(n) && !/phosphatase/.test(n),
    alt: (n) => /(^|\W)alt(\W|$)/.test(n),
    hbsag: (n) => /hbs-ag|hbsag/.test(n),
    antiHbs: (n) => /anti[ -]?hbs|hbsab/.test(n),
    antiHcv: (n) => /anti[ -]?hcv|hcv[ -]?(?:ab|antibody)/.test(n) && !/ag|antigen|duo|combo/.test(n),
    hcvAg: (n) => /hcv[ -]?(?:ag|antigen)/.test(n) && !/ab|antibod|duo|combo/.test(n),
  };
  const valid = results.filter((l) => isReportedLab(l) && sortableDate(l));
  const out = {};
  for (const [key, match] of Object.entries(matchers)) {
    const matched = valid
      .filter((l) => match(String(l.test ?? '').toLowerCase()))
      .sort((a, b) => sortableDate(b).localeCompare(sortableDate(a)));
    if (matched.length) {
      const latestDate = sortableDate(matched[0]);
      out[key] = matched.filter((l) => sortableDate(l) === latestDate);
    }
  }
  return out;
}

export function selectCd4Summary(results = []) {
  return {
    first: selectCd4Observation(results, 'earliest'),
    latest: selectCd4Observation(results, 'latest'),
  };
}

// Re-export lab test list for UI display without inventing clinical interpretations.
export const LAB_FIELD_LABELS = {
  hivVl: { th: 'HIV viral load ล่าสุด', en: 'Latest HIV viral load', field: 'hiv.latestVL', dateField: 'hiv.latestVLDate', unitField: 'hiv.latestVLUnit' },
  rpr: { th: 'ผลตรวจ RPR', en: 'RPR', field: 'rpr.result', dateField: 'rpr.date' },
  tpha: { th: 'ผลตรวจ TPHA', en: 'TPHA', field: 'lab.tpha', dateField: 'lab.tphaDate' },
  creatinine: { th: 'Creatinine', en: 'Creatinine', field: 'lab.creatinine', dateField: 'lab.creatinineDate', unitField: 'lab.creatinineUnit' },
  egfr: { th: 'eGFR', en: 'eGFR', field: 'lab.egfr', dateField: 'lab.egfrDate', unitField: 'lab.egfrUnit' },
  phosphate: { th: 'Phosphate', en: 'Phosphate', field: 'lab.phosphate', dateField: 'lab.phosphateDate', unitField: 'lab.phosphateUnit' },
  alt: { th: 'ALT', en: 'ALT', field: 'lab.alt', dateField: 'lab.altDate', unitField: 'lab.altUnit' },
  hbsag: { th: 'HBsAg', en: 'HBsAg', field: 'lab.hbsag', dateField: 'lab.hbsagDate' },
  antiHbs: { th: 'Anti-HBs', en: 'Anti-HBs', field: 'lab.antiHbs', dateField: 'lab.antiHbsDate' },
  antiHcv: { th: 'Anti-HCV', en: 'Anti-HCV', field: 'lab.antiHcv', dateField: 'lab.antiHcvDate' },
  hcvAg: { th: 'HCV Ag', en: 'HCV Ag', field: 'lab.hcvAg', dateField: 'lab.hcvAgDate' },
};
