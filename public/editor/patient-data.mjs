import { isIsoClinicalDate, isMaskedValue } from './clinical-rules.mjs';
import { displayDate } from './dates.mjs';

const sectionStatus = new Set(['complete', 'partial', 'unavailable', 'unrequested']);
const text = (value, limit) => typeof value === 'string' && value.length <= limit;
const optionalText = (value, limit) => value == null || text(value, limit);
const isoDate = isIsoClinicalDate;

const LAB_FIELDS = {
  latest_viral_load: { value: 'hiv.latestVL', unit: 'hiv.latestVLUnit', date: 'hiv.latestVLDate' },
  rpr: { value: 'rpr.result', date: 'rpr.date' },
  tpha: { value: 'lab.tpha', date: 'lab.tphaDate' },
  creatinine: { value: 'lab.creatinine', unit: 'lab.creatinineUnit', date: 'lab.creatinineDate' },
  egfr: { value: 'lab.egfr', unit: 'lab.egfrUnit', date: 'lab.egfrDate' },
  phosphate: { value: 'lab.phosphate', unit: 'lab.phosphateUnit', date: 'lab.phosphateDate' },
  alt: { value: 'lab.alt', unit: 'lab.altUnit', date: 'lab.altDate' },
  hbsag: { value: 'lab.hbsag', date: 'lab.hbsagDate' },
  anti_hbs: { value: 'lab.antiHbs', date: 'lab.antiHbsDate' },
  anti_hcv: { value: 'lab.antiHcv', date: 'lab.antiHcvDate' },
  hcv_ag: { value: 'lab.hcvAg', date: 'lab.hcvAgDate' },
  tb_afb: { value: 'tbActive.afb', date: 'tbActive.afb', combined: true },
  tb_xpert: { value: 'tbActive.xpert', date: 'tbActive.xpert', combined: true },
  tb_culture: { value: 'tbActive.culture', date: 'tbActive.culture', combined: true },
  tb_dst: { value: 'tbActive.dst', date: 'tbActive.dst', combined: true },
  tb_lpa: { value: 'tbActive.lpa', date: 'tbActive.lpa', combined: true },
  crag: { date: 'crag.date' },
};

function selectedEntry(entry) {
  if (entry == null) return undefined;
  if (typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Invalid laboratory selection');
  const { value, unit, date, percentage, percentage_date } = entry;
  if (!optionalText(value, 4096) || !optionalText(unit, 100) || !optionalText(percentage, 100)
    || (date != null && !isoDate(date)) || (percentage_date != null && !isoDate(percentage_date))) {
    throw new Error('Invalid laboratory selection');
  }
  const out = {};
  for (const [key, raw] of [['value', value], ['unit', unit], ['date', date], ['percentage', percentage], ['percentageDate', percentage_date]]) {
    if (typeof raw === 'string' && raw.trim()) out[key] = raw;
  }
  return Object.keys(out).length ? out : undefined;
}

function cumulativeData(input) {
  if (input == null) return { dates: [], rows: [] };
  if (typeof input !== 'object' || Array.isArray(input)
    || !Array.isArray(input.dates) || !input.dates.every(isoDate)
    || !Array.isArray(input.rows)) {
    throw new Error('Invalid cumulative laboratory data');
  }
  const dateSet = new Set(input.dates);
  const optionalNumber = value => value == null || (Number.isInteger(value) && value >= 0 && value <= 1_000_000);
  const rows = input.rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)
      || !text(row.id, 200) || !row.id.trim()
      || !text(row.label, 300) || !row.label.trim()
      || !optionalText(row.unit, 100) || !optionalText(row.reference, 300) || !optionalText(row.group, 200)
      || !optionalNumber(row.group_order) || !optionalNumber(row.report_order) || !optionalNumber(row.item_order)
      || (row.review != null && typeof row.review !== 'boolean')
      || !Array.isArray(row.observations) || !row.observations.length) {
      throw new Error('Invalid cumulative laboratory row');
    }
    const observations = row.observations.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)
        || !text(item.id, 200) || !isoDate(item.date) || !dateSet.has(item.date)
        || !text(item.value, 4096) || !item.value.trim()) {
        throw new Error('Invalid cumulative laboratory observation');
      }
      return { id: item.id, date: item.date, value: item.value };
    });
    return {
      id: row.id, label: row.label, unit: row.unit || '', reference: row.reference || '', group: row.group || '',
      review: row.review === true, observations,
    };
  });
  return { dates: [...input.dates], rows };
}

export function cumulativeInvestigations(cumulative) {
  const investigations = new Map();
  for (const row of cumulative?.rows || []) {
    if (!investigations.has(row.id)) investigations.set(row.id, { id: row.id, label: row.label, group: row.group || '', review: false });
    if (row.review) investigations.get(row.id).review = true;
  }
  return [...investigations.values()];
}

export function cumulativeTable(cumulative, investigationIds, selectedDates) {
  const investigations = new Set(investigationIds), dates = new Set(selectedDates);
  const orderedDates = (cumulative?.dates || []).filter(date => dates.has(date));
  const rows = dates.size ? (cumulative?.rows || []).filter(row => investigations.has(row.id)) : [];
  if (!orderedDates.length || !rows.length) return { dates: [], rows: [], grouped: false };
  const grouped = rows.some(row => row.group);
  const entries = [];
  let previousGroup = null;
  for (const row of rows) {
    if (grouped && row.group !== previousGroup) {
      entries.push({ type: 'group', label: row.group || 'Other reported tests' });
      previousGroup = row.group;
    }
    const values = orderedDates.map(date => {
      const items = [...new Set(row.observations.filter(item => item.date === date).map(item => item.value))];
      return items.length ? items.join(' · ') : '—';
    });
    entries.push({
      type: 'data', id: row.id, label: row.label, values, review: row.review,
      reference: [row.unit, row.reference].filter(Boolean).join(' · ') || '—',
    });
  }
  return { dates: orderedDates, rows: entries, grouped };
}

export function validateSnapshot(raw, requestedHn) {
  const patient = raw?.patient;
  const laboratory = raw?.laboratory;
  const medications = raw?.medications;
  if (raw?.schema_version !== 1 || !['complete', 'partial'].includes(raw.status)
    || raw.identity_verified !== true || patient?.hn !== requestedHn
    || !text(patient.full_name, 300) || !patient.full_name.trim()
    || !optionalText(patient.identification_number, 100) || !optionalText(patient.sex, 80)
    || !optionalText(patient.salutation, 40)
    || (patient.salutation_conflict != null && typeof patient.salutation_conflict !== 'boolean')
    || (patient.date_of_birth != null && !isoDate(patient.date_of_birth))
    || !text(raw.retrieved_at, 40) || !Number.isFinite(Date.parse(raw.retrieved_at))
    || typeof raw.cached !== 'boolean'
    || !sectionStatus.has(laboratory?.status) || !Array.isArray(laboratory.results)
    || !laboratory.selected || typeof laboratory.selected !== 'object' || Array.isArray(laboratory.selected)
    || !Array.isArray(laboratory.groups) || !Array.isArray(laboratory.review_required)
    || !sectionStatus.has(medications?.status) || !Array.isArray(medications.history)) {
    throw new Error('Invalid patient data');
  }

  const results = laboratory.results.map(({ id, test, result, unit, date, titer_reference, reference, flag, titer_note, report_group }) => {
    if (!text(test, 300) || !text(result, 4096) || !optionalText(unit, 100) || !isoDate(date)
      || !optionalText(id, 200) || !optionalText(titer_reference, 100)
      || !optionalText(reference, 300) || !optionalText(flag, 100) || !optionalText(titer_note, 1024)
      || !optionalText(report_group, 200)) {
      throw new Error('Invalid laboratory observation');
    }
    return { id: id || null, test, result, unit, date, titer: titer_reference, reference, flag, titerNote: titer_note, group: report_group || '' };
  });
  const selected = {};
  for (const key of ['first_cd4', 'latest_cd4', ...Object.keys(LAB_FIELDS)]) {
    const entry = selectedEntry(laboratory.selected[key]);
    if (entry) selected[key] = entry;
  }
  const groups = laboratory.groups.map(group => {
    if (!group || typeof group !== 'object' || !optionalText(group.name, 200)
      || !Number.isInteger(group.order) || group.order < 0
      || !Array.isArray(group.ids) || !group.ids.every(id => typeof id === 'string' && id.length <= 200)) {
      throw new Error('Invalid laboratory group');
    }
    return { name: group.name || '', order: group.order, ids: [...group.ids] };
  });
  const cumulative = cumulativeData(laboratory.cumulative);
  const reviewRequired = laboratory.review_required.map(entry => {
    if (!entry || typeof entry !== 'object' || !text(entry.field, 100) || !text(entry.label, 200)
      || !text(entry.message, 500) || (entry.ids != null && (!Array.isArray(entry.ids) || !entry.ids.every(id => typeof id === 'string' && id.length <= 200)))) {
      throw new Error('Invalid laboratory review record');
    }
    return { field: entry.field, label: entry.label, message: entry.message, ids: [...(entry.ids || [])] };
  });
  const history = medications.history.map(({ date, items }) => {
    if (!isoDate(date) || !Array.isArray(items)) throw new Error('Invalid medication record');
    return { date, items: items.map(({ name, quantity, instructions }) => {
      if (!text(name, 1024) || !optionalText(quantity, 100) || !optionalText(instructions, 1024)) {
        throw new Error('Invalid medication item');
      }
      return { name, quantity, instructions };
    }) };
  });
  const { hn, full_name, identification_number, date_of_birth, sex, salutation, salutation_conflict } = patient;
  return {
    patient: { hn, full_name, identification_number, date_of_birth, sex, salutation, salutation_conflict: salutation_conflict === true },
    laboratory: {
      status: laboratory.status,
      scope: laboratory.scope === 'clinic_records' ? 'clinic_records' : null,
      results,
      selected,
      groups,
      review_required: reviewRequired,
      cumulative,
    },
    medications: { status: medications.status, history },
    status: raw.status, cached: raw.cached, retrievedAt: raw.retrieved_at,
  };
}

function applyCd4(values, entry, prefix) {
  if (!entry) return;
  const base = `hiv.${prefix}CD4`;
  if (typeof entry.value === 'string' && entry.value.trim()) {
    values[base] = entry.value;
    if (entry.date) values[`${base}Date`] = entry.date;
    if (entry.unit) values[`${base}Unit`] = entry.unit;
  }
  if (typeof entry.percentage === 'string' && entry.percentage.trim()) {
    values[`${base}Percent`] = entry.percentage;
    const percentDate = entry.percentageDate || entry.date;
    if (percentDate) values[`${base}PercentDate`] = percentDate;
  }
}

export function demographics(patient) {
  const sex = patient.sex?.trim().toLowerCase();
  return Object.fromEntries(Object.entries({
    'patient.hn': patient.hn,
    'patient.salutation': patient.salutation,
    'patient.name': patient.full_name,
    'patient.dob': patient.date_of_birth,
    'patient.sex': ({ male: 'MALE', female: 'FEMALE', m: 'MALE', f: 'FEMALE', 'ชาย': 'MALE', 'หญิง': 'FEMALE' })[sex],
    'patient.identificationNumber': isMaskedValue(patient.identification_number) ? null : patient.identification_number,
  }).filter(([, value]) => typeof value === 'string' && value.trim()));
}

// PatientData is authoritative for laboratory selection; this only maps selected values into document fields.
export function patientImportValues(snapshot, language = 'en') {
  const values = {};
  const selected = snapshot?.laboratory?.selected;
  if (selected) {
    applyCd4(values, selected.first_cd4, 'initial');
    applyCd4(values, selected.latest_cd4, 'latest');
    for (const [key, fields] of Object.entries(LAB_FIELDS)) {
      const entry = selected[key];
      if (!entry) continue;
      if (fields.combined) {
        const result = [entry.value, entry.unit].filter(value => typeof value === 'string' && value.trim()).join(' ');
        if (!result.trim()) continue;
        values[fields.value] = [entry.date ? displayDate(entry.date, language) : '', result].filter(Boolean).join(': ');
        continue;
      }
      if (typeof entry.value === 'string' && entry.value.trim() && fields.value) {
        values[fields.value] = entry.value;
        if (fields.unit) values[fields.unit] = entry.unit || '';
      }
      if (fields.date && entry.date) values[fields.date] = entry.date;
    }
  }
  return { ...values, ...demographics(snapshot?.patient || {}) };
}

export async function fetchPrintout(snapshot, signal) {
  const hn = snapshot?.patient?.hn, retrievedAt = snapshot?.retrievedAt;
  if (!hn || !retrievedAt) return { error: 'Confirm a patient before requesting the PatientData printout.' };
  const response = await fetch('/api/v1/letter-printout', {
    method: 'POST', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hn, retrieved_at: retrievedAt }),
  });
  if (!response.ok) {
    const messages = {
      409: 'The cached PatientData snapshot is unavailable or has changed. Use Refresh, then try again.',
      429: 'Patient lookup is busy. Try again shortly.',
      504: 'PatientData printout timed out.',
    };
    return { error: messages[response.status] || 'The PatientData printout is unavailable.' };
  }
  let data;
  try { data = await response.json(); } catch {
    return { error: 'The provider returned an invalid PatientData printout.' };
  }
  if (data?.schema_version !== 1 || data.hn !== hn || data.retrieved_at !== retrievedAt
    || data.identity_verified !== true || data.patient?.hn !== hn || typeof data.patient?.name !== 'string'
    || !Array.isArray(data.labs) || !Array.isArray(data.visits)
    || !data.sections || typeof data.sections !== 'object'
    || !data.labs.every(lab => lab && typeof lab === 'object' && typeof lab.date === 'string' && typeof lab.test_name === 'string' && typeof lab.result === 'string')
    || !data.visits.every(visit => visit && typeof visit === 'object' && typeof visit.date === 'string' && Array.isArray(visit.medications))) {
    return { error: 'The provider returned invalid or mismatched PatientData printout data.' };
  }
  return { data };
}

export async function fetchSnapshot(hn, forceRefresh, signal) {
  const response = await fetch('/api/v1/letter-data', {
    method: 'POST', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hn, force_refresh: forceRefresh }),
  });
  if (!response.ok) {
    const messages = {
      404: 'No matching patient was found.',
      409: 'The provider could not verify the patient’s identity.',
      429: 'Patient lookup is busy. Try again shortly.',
      504: 'Patient lookup timed out.',
    };
    return { error: messages[response.status] || 'Patient data could not be retrieved.' };
  }
  let raw;
  try { raw = await response.json(); } catch {
    return { error: 'The provider returned invalid or mismatched patient data.' };
  }
  const laboratory = raw?.laboratory;
  if (laboratory && Array.isArray(laboratory.results)
    && (!laboratory.selected || !Array.isArray(laboratory.groups) || !Array.isArray(laboratory.review_required))) {
    return { error: 'The patient-data provider does not supply authoritative laboratory results. Update PatientData before importing.' };
  }
  try {
    return { snapshot: validateSnapshot(raw, hn) };
  } catch {
    return { error: 'The provider returned invalid or mismatched patient data.' };
  }
}
