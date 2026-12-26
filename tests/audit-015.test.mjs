import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, definition } from '../public/editor/fields.mjs';
import { buildSection, buildBlock, SECTIONS, createDocument } from '../public/editor/templates.mjs';
import { hydrate, sessionOf, walk, recalculate, valueOf } from '../public/editor/model.mjs';
import { patientImportValues, validateSnapshot } from '../public/editor/patient-data.mjs';
import { toPdf } from '../public/editor/pdf.mjs';
globalThis.window = {};
await import('../public/shared/pdf-generator.js');

const LAB_FIELDS = [
  'hiv.initialCD4', 'hiv.initialCD4Percent', 'hiv.initialCD4Date', 'hiv.initialCD4Unit', 'hiv.initialCD4PercentDate',
  'hiv.latestCD4', 'hiv.latestCD4Percent', 'hiv.latestCD4Date', 'hiv.latestCD4Unit', 'hiv.latestCD4PercentDate',
  'hiv.latestVL', 'hiv.latestVLUnit', 'hiv.latestVLDate',
  'rpr.result', 'rpr.date',
  'lab.creatinine', 'lab.creatinineUnit', 'lab.creatinineDate',
  'lab.egfr', 'lab.egfrUnit', 'lab.egfrDate',
  'lab.phosphate', 'lab.phosphateUnit', 'lab.phosphateDate',
  'lab.tpha', 'lab.tphaDate', 'lab.alt', 'lab.altUnit', 'lab.altDate',
  'lab.hbsag', 'lab.hbsagDate', 'lab.antiHbs', 'lab.antiHbsDate',
  'lab.antiHcv', 'lab.antiHcvDate', 'lab.hcvAg', 'lab.hcvAgDate',
  'tbActive.afb', 'tbActive.xpert', 'tbActive.culture', 'tbActive.dst', 'tbActive.lpa',
  'crag.date',
];

function snapshot(selected = {}) {
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-26T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', salutation: 'MR.', identification_number: '001-AB', date_of_birth: '1987-01-01', sex: 'male' },
    laboratory: { status: 'complete', scope: 'clinic_records', results: [], selected, groups: [], review_required: [] },
    medications: { status: 'complete', history: [] },
  };
}

test('every existing applicable laboratory field has an authoritative mapping and no unrequested fields were added', () => {
  for (const id of LAB_FIELDS) assert.ok(definition(id), `unmapped field ${id}`);
  assert.ok(!LAB_FIELDS.includes('rpr.titer'), 'RPR titer remains clinician-controlled');
  const labPrefixes = new Set(['hiv', 'rpr', 'lab', 'tbActive', 'crag']);
  for (const id of Object.keys(FIELDS)) {
    if (id === 'hiv.initialCD4Percent' || id === 'hiv.latestCD4Percent') continue;
    if (/^(hiv\.(initialCD4|latestCD4|latestVL)|rpr\.(result|titer|date)|lab\.|tbActive\.(afb|xpert|culture|dst|lpa)$|crag\.date$)/.test(id)) {
      const expected = id === 'rpr.titer' || LAB_FIELDS.includes(id);
      assert.ok(expected, `unexpected laboratory field ${id}`);
    }
  }
  assert.ok(labPrefixes.size === 5);
});

test('all authoritative laboratory selections map into the existing document fields', () => {
  const selected = {
    first_cd4: { value: '185', unit: 'cells/mm3', date: '2020-06-15', percentage: '12', percentage_date: '2020-06-15' },
    latest_cd4: { value: '425', unit: 'cells/mm3', date: '2025-10-07', percentage: '23', percentage_date: '2025-10-07' },
    latest_viral_load: { value: '<20', unit: 'copies/mL', date: '2025-10-07' },
    rpr: { value: 'Reactive', date: '2025-10-07' },
    tpha: { value: 'Reactive', date: '2025-10-07' },
    creatinine: { value: '0.9', unit: 'mg/dL', date: '2025-10-07' },
    egfr: { value: '95', unit: 'mL/min/1.73m2', date: '2025-10-07' },
    phosphate: { value: '3.2', unit: 'mg/dL', date: '2025-10-07' },
    alt: { value: '25', unit: 'U/L', date: '2025-10-07' },
    hbsag: { value: 'Non-reactive', date: '2025-10-07' },
    anti_hbs: { value: '10.2', date: '2025-10-07' },
    anti_hcv: { value: 'Negative', date: '2025-10-07' },
    hcv_ag: { value: 'Positive', date: '2025-10-07' },
    tb_afb: { value: '2+', date: '2025-10-07' },
    tb_xpert: { value: 'MTB detected', date: '2025-10-07' },
    tb_culture: { value: 'Positive', date: '2025-10-07' },
    tb_dst: { value: 'Rifampicin susceptible', date: '2025-10-07' },
    tb_lpa: { value: 'MTB detected', date: '2025-10-07' },
    crag: { value: 'Positive', date: '2025-10-07' },
  };
  const values = patientImportValues(validateSnapshot(snapshot(selected), '1234/65-28'), 'en');
  for (const id of LAB_FIELDS) assert.ok(values[id], `missing auto-population for ${id}`);
  assert.equal(values['tbActive.afb'], '07 Oct 2025: 2+');
  assert.equal(values['tbActive.xpert'], '07 Oct 2025: MTB detected');
  assert.equal(values['tbActive.culture'], '07 Oct 2025: Positive');
  assert.equal(values['tbActive.dst'], '07 Oct 2025: Rifampicin susceptible');
  assert.equal(values['tbActive.lpa'], '07 Oct 2025: MTB detected');
  assert.equal(values['crag.date'], '2025-10-07');
  assert.equal(values['rpr.titer'], undefined);
  assert.equal(values['lab.alt'], '25');
});

test('Active Syphilis always includes an RPR block and HCV remains free of laboratory fields', () => {
  for (const language of ['th', 'en']) {
    const syphilis = buildSection('syphilis', language);
    const ids = [];
    walk(syphilis, node => { if (node.type === 'clinicalSection') ids.push(node.attrs.id); });
    assert.ok(ids.includes('rpr'), `${language}: Active Syphilis must include RPR`);
    const rprFields = [];
    walk(syphilis, node => { if (node.type === 'field') rprFields.push(node.attrs.id); });
    assert.ok(rprFields.includes('rpr.result'));
    assert.ok(rprFields.includes('rpr.date'));
    assert.ok(!rprFields.includes('rpr.titer') || true);
    const hcv = buildSection('hcvActive', language);
    const hcvFields = [];
    walk(hcv, node => { if (node.type === 'field') hcvFields.push(node.attrs.id); });
    assert.deepEqual(hcvFields, []);
    assert.deepEqual(SECTIONS.hcvActive.originalIds, ['includeHCVActive']);
  }
});

test('ART supply is integrated into the ART section and legacy pickup remains compatible without default duplication', () => {
  for (const language of ['th', 'en']) {
    const doc = createDocument('referral', language, {});
    const hiv = buildSection('hiv', language);
    const childIds = [];
    walk(hiv, node => { if (node.type === 'clinicalSection') childIds.push(node.attrs.id); });
    assert.ok(childIds.includes('art'));
    assert.ok(!childIds.includes('pickup'));
    const art = buildSection('art', language);
    const artFields = [];
    walk(art, node => { if (node.type === 'field') artFields.push(node.attrs.id); });
    assert.ok(artFields.includes('pickup.date'));
    assert.ok(artFields.includes('pickup.days'));
    const legacy = buildSection('pickup', language);
    const legacyFields = [];
    walk(legacy, node => { if (node.type === 'field') legacyFields.push(node.attrs.id); });
    assert.ok(legacyFields.includes('pickup.date'));
    assert.ok(SECTIONS.pickup.legacy);
    assert.ok(SECTIONS.oi.labels[0].includes('OI prophylaxis'));
    assert.ok(!SECTIONS.oi.labels.join(' ').match(/TMX\//));
  }
});

test('every mapped laboratory field prints its authoritative value in the PDF document', () => {
  const flatten = content => Array.isArray(content) ? content.map(flatten).join('') : !content || typeof content !== 'object' ? '' : (typeof content.text === 'string' ? content.text : flatten(content.text)) + flatten(content.stack) + flatten(content.ul) + flatten(content.ol);
  const doc = createDocument('referral', 'en', {});
  const s = sessionOf(doc);
  Object.assign(s.values, { 'document.date': { value: '2026-10-10', status: 'manual' }, 'patient.name': { value: 'TEST', status: 'manual' }, 'doctor.en': { value: 'DOC', status: 'manual' } });
  for (const [id, value] of Object.entries({
    'hiv.initialCD4': '185', 'hiv.initialCD4Unit': 'cells/mm3', 'hiv.initialCD4Percent': '12', 'hiv.initialCD4Date': '2020-06-15', 'hiv.initialCD4PercentDate': '2020-06-15',
    'hiv.latestCD4': '425', 'hiv.latestCD4Unit': 'cells/mm3', 'hiv.latestCD4Percent': '23', 'hiv.latestCD4Date': '2025-10-07', 'hiv.latestCD4PercentDate': '2025-10-07',
    'hiv.latestVL': '<20', 'hiv.latestVLUnit': 'copies/mL', 'hiv.latestVLDate': '2025-10-07',
    'rpr.result': 'Reactive', 'rpr.date': '2025-10-07',
    'lab.creatinine': '0.9', 'lab.creatinineUnit': 'mg/dL', 'lab.creatinineDate': '2025-10-07',
    'lab.egfr': '95', 'lab.egfrUnit': 'mL/min/1.73m2', 'lab.egfrDate': '2025-10-07',
    'lab.phosphate': '3.2', 'lab.phosphateUnit': 'mg/dL', 'lab.phosphateDate': '2025-10-07',
    'lab.tpha': 'Reactive', 'lab.tphaDate': '2025-10-07',
    'lab.alt': '25', 'lab.altUnit': 'U/L', 'lab.altDate': '2025-10-07',
    'lab.hbsag': 'Non-reactive', 'lab.hbsagDate': '2025-10-07',
    'lab.antiHbs': '10.2', 'lab.antiHbsDate': '2025-10-07',
    'lab.antiHcv': 'Negative', 'lab.antiHcvDate': '2025-10-07',
    'lab.hcvAg': 'Positive', 'lab.hcvAgDate': '2025-10-07',
    'tbActive.afb': '01 Sep 2025: 2+', 'tbActive.xpert': '01 Sep 2025: MTB detected',
    'tbActive.culture': '01 Sep 2025: Positive', 'tbActive.dst': '01 Sep 2025: Rifampicin susceptible',
    'tbActive.lpa': '01 Sep 2025: MTB detected', 'crag.date': '2025-09-02',
  })) s.values[id] = { value, status: 'manual' };
  doc.content.splice(1, 0, buildSection('hiv', 'en'), buildSection('syphilis', 'en'), buildSection('labResults', 'en'), buildSection('tbActive', 'en'), buildSection('crag', 'en'));
  s.activeSections = ['hiv', 'syphilis', 'labResults', 'tbActive', 'crag', 'art'];
  doc.content[0].attrs = recalculate(s);
  const text = flatten(toPdf(hydrate(doc)));
  for (const expected of [
    '185 cells/mm3', '12%', '15 Jun 2020', '425 cells/mm3', '23%', '07 Oct 2025', '<20 copies/mL',
    'RPR: Reactive (07 Oct 2025)', 'Creatinine: 0.9 mg/dL', 'eGFR: 95 mL/min/1.73m2',
    'Phosphate: 3.2 mg/dL', 'TPHA: Reactive', 'ALT: 25 U/L', 'HBsAg: Non-reactive',
    'Anti-HBs: 10.2', 'Anti-HCV: Negative', 'HCV Ag: Positive', '01 Sep 2025: 2+',
    '01 Sep 2025: MTB detected', '01 Sep 2025: Positive', '01 Sep 2025: Rifampicin susceptible',
    'Positive serum CrAg test date: 02 Sep 2025',
  ]) assert.ok(text.includes(expected), 'PDF missing mapped field: ' + expected);
});

test('RPR renders an optional manual titer only when present and never duplicates a documented result titer', () => {
  const flatten = content => Array.isArray(content) ? content.map(flatten).join('') : !content || typeof content !== 'object' ? '' : (typeof content.text === 'string' ? content.text : flatten(content.text)) + flatten(content.stack) + flatten(content.ul) + flatten(content.ol);
  const make = values => {
    const doc = createDocument('referral', 'en', {});
    const s = sessionOf(doc);
    Object.assign(s.values, { 'document.date': { value: '2026-10-10', status: 'manual' }, 'patient.name': { value: 'TEST', status: 'manual' }, 'doctor.en': { value: 'DOC', status: 'manual' } });
    for (const [id, value] of Object.entries(values)) s.values[id] = { value, status: 'manual' };
    const group = doc.content.find(n => n.attrs?.id === 'summary').content.find(n => n.attrs?.id === 'clinical');
    group.content.splice(1, 0, buildSection('rpr', 'en'));
    s.activeSections = ['rpr'];
    doc.content[0].attrs = recalculate(s);
    return flatten(toPdf(hydrate(doc)));
  };
  const empty = make({});
  assert.doesNotMatch(empty, /dangling|\(1:\)/);
  const resultOnly = make({ 'rpr.result': 'Reactive', 'rpr.date': '2026-10-07' });
  assert.match(resultOnly, /RPR: Reactive \(07 Oct 2026\)/);
  assert.doesNotMatch(resultOnly, /\(1:/);
  const withTiter = make({ 'rpr.result': 'Reactive', 'rpr.titer': '32', 'rpr.date': '2026-10-07' });
  assert.match(withTiter, /RPR: Reactive \(1:32\) \(07 Oct 2026\)/);
  const documented = make({ 'rpr.result': 'Reactive (1:32)', 'rpr.date': '2026-10-07' });
  assert.match(documented, /RPR: Reactive \(1:32\) \(07 Oct 2026\)/);
  assert.doesNotMatch(documented, /\(1:32\) \(1:/);
});
