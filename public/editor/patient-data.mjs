import { displayDate, parseClinicalDate } from './dates.mjs';
import { isMaskedValue, LAB_FIELD_LABELS, selectCd4Summary, selectLatestByCategory } from './clinical-rules.mjs';

const sectionStatus = new Set(['complete', 'partial', 'unavailable', 'unrequested']);
const text = (value, limit) => typeof value === 'string' && value.length <= limit;
const optionalText = (value, limit) => value == null || text(value, limit);
const isoDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && parseClinicalDate(value)?.iso === value;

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
    || !sectionStatus.has(medications?.status) || !Array.isArray(medications.history)) {
    throw new Error('Invalid patient data');
  }

  const results = laboratory.results.map(({ id, test, result, unit, date, titer_reference, reference, flag, titer_note }) => {
    if (!text(test, 300) || !text(result, 4096) || !optionalText(unit, 100) || !isoDate(date)
      || !optionalText(id, 200) || !optionalText(titer_reference, 100)
      || !optionalText(reference, 300) || !optionalText(flag, 100) || !optionalText(titer_note, 1024)) {
      throw new Error('Invalid laboratory observation');
    }
    return { id: id || null, test, result, unit, date, titer: titer_reference, reference, flag, titerNote: titer_note };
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
    laboratory: { status: laboratory.status, scope: laboratory.scope === 'clinic_records' ? 'clinic_records' : null, results },
    medications: { status: medications.status, history },
    status: raw.status, cached: raw.cached, retrievedAt: raw.retrieved_at,
  };
}

export function labSuggestions(laboratory,language='en') {
  const results = [...new Map(laboratory.results.map(row=>[JSON.stringify([row.test,row.result,row.unit,row.date]),row])).values()];
  const suggestions = [];
  for(const [category,rows] of Object.entries(selectLatestByCategory(results))){
    const field=LAB_FIELD_LABELS[category];
    if(!field||rows.length!==1)continue;
    const [row]=rows;
    if(category==='rpr'&&/\b1\s*:/.test(row.result))continue;
    const {result,date,unit}=row,values={[field.field]:result,[field.dateField]:date};
    if(field.unitField)values[field.unitField]=unit||'';
    suggestions.push({label:field.en,values,description:[result,unit,displayDate(date,language)].filter(Boolean).join(' · ')});
  }
  const {first,latest}=selectCd4Summary(results);
  for(const [prefix,entry] of [['initial',laboratory.scope==='clinic_records'?first:null],['latest',latest]]){
    if(!entry||entry.ambiguous)continue;
    const id=`hiv.${prefix}CD4`,values={};
    if(entry.count)Object.assign(values,{[id]:entry.count,[id+'Date']:entry.countDate,[id+'Unit']:entry.countCandidates[0]?.unit||''});
    if(entry.percent)Object.assign(values,{[id+'Percent']:entry.percent,[id+'PercentDate']:entry.percentDate});
    suggestions.push({label:prefix==='initial'?'First documented CD4 at our clinic':'Latest CD4',values,
      description:[entry.count,displayDate(entry.countDate,language),entry.percent&&`${entry.percent}%`,displayDate(entry.percentDate,language)].filter(Boolean).join(' · ')});
  }
  return suggestions;
}

export function ambiguousLabNotices(laboratory) {
  const notices = [];
  if (!Array.isArray(laboratory?.results)) return notices;
  const results = [...new Map(laboratory.results.map(row => [JSON.stringify([row.test, row.result, row.unit, row.date]), row])).values()];
  const { first, latest } = selectCd4Summary(results);
  if (laboratory.scope === 'clinic_records' && first?.ambiguous) {
    notices.push('Multiple earliest CD4 results share the same date. Review the observations below before entering.');
  }
  if (latest?.ambiguous) {
    notices.push('Multiple latest CD4 results share the same date. Review the observations below before entering.');
  }
  for (const [category, rows] of Object.entries(selectLatestByCategory(results))) {
    const field = LAB_FIELD_LABELS[category];
    if (field && rows.length > 1) {
      notices.push(`Multiple ${field.en} results share the latest date. Review the observations below before entering.`);
    }
  }
  return notices;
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

// PatientData is authoritative for laboratory selection; suggestions use its current results only.
export function patientImportValues(snapshot, language = 'en') {
  const values = {};
  if (snapshot?.laboratory) {
    for (const suggestion of labSuggestions(snapshot.laboratory, language)) {
      for (const [id, value] of Object.entries(suggestion.values)) {
        if (typeof value === 'string' && value.trim()) values[id] = value;
      }
    }
  }
  return { ...values, ...demographics(snapshot?.patient || {}) };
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
  try {
    return { snapshot: validateSnapshot(await response.json(), hn) };
  } catch {
    return { error: 'The provider returned invalid or mismatched patient data.' };
  }
}
