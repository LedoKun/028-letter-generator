import test from 'node:test';
import assert from 'node:assert/strict';
import { MONTHS_EN, MONTHS_TH, displayDate, parseClinicalDate, formatBilingualPrintedDate, formatDateInputValue } from '../public/editor/dates.mjs';
import { createDocument, buildBlock } from '../public/editor/templates.mjs';
import { hydrate, sessionOf, displayValue, normalise, validateDocument } from '../public/editor/model.mjs';
import { definition, DOCUMENT_TITLES, TEMPLATE_NAMES } from '../public/editor/fields.mjs';
import { identificationLabel } from '../public/editor/clinical-rules.mjs';
import { validateSnapshot, patientImportValues } from '../public/editor/patient-data.mjs';

test('all twelve months display with Thai and English abbreviated names and round-trip', () => {
  for (let month = 1; month <= 12; month++) {
    const iso = `2026-${String(month).padStart(2, '0')}-05`;
    const th = `05 ${MONTHS_TH[month - 1]} 2569`;
    const en = `05 ${MONTHS_EN[month - 1]} 2026`;
    assert.equal(displayDate(iso, 'th'), th);
    assert.equal(displayDate(iso, 'en'), en);
    assert.equal(parseClinicalDate(th).iso, iso);
    assert.equal(parseClinicalDate(en).iso, iso);
  }
  assert.equal(displayDate('2026-12', 'th'), 'ธ.ค. 2569');
  assert.equal(displayDate('2026-12', 'en'), 'Dec 2026');
  assert.equal(displayDate('2026-12-26', 'th'), '26 ธ.ค. 2569');
  assert.equal(displayDate('2026-12-26', 'en'), '26 Dec 2026');
  assert.equal(formatBilingualPrintedDate({ year: 2026, month: 12, day: 26 }), '26 ธ.ค. 2569 (26 Dec 2026)');
  for (const invalid of ['29 Feb 2026', '31 Apr 2026', '26 Foo 2026', '29 ก.พ. 2569']) assert.equal(parseClinicalDate(invalid), null);
});

test('numeric date entry remains supported and leading-zero days are preserved', () => {
  assert.equal(formatDateInputValue('26022569'), '26/02/2569');
  assert.equal(normalise('patient.dob', '26022569', 'th'), '2026-02-26');
  assert.equal(displayDate('2026-02-26', 'th'), '26 ก.พ. 2569');
  assert.equal(normalise('patient.dob', '26022026', 'en'), '2026-02-26');
  assert.equal(displayDate('2026-02-26', 'en'), '26 Feb 2026');
  assert.equal(displayDate('2024-02-29', 'th'), '29 ก.พ. 2567');
  assert.equal(displayDate('1957-08-09', 'en'), '09 Aug 1957');
  assert.equal(displayDate('1957-08-09', 'th'), '09 ส.ค. 2500');
  assert.equal(displayDate('2026-02-26', 'en'), '26 Feb 2026');
  assert.equal(displayDate('13/2026', 'th'), '13/2026');
});

test('Thai referral title and identification wording are updated without touching other presets', () => {
  assert.equal(displayValue(sessionOf(createDocument('referral', 'th')), 'document.title'), 'บันทึกข้อความ');
  assert.equal(displayValue(sessionOf(createDocument('referral', 'en')), 'document.title'), 'Referral Letter');
  assert.equal(displayValue(sessionOf(createDocument('medical', 'th')), 'document.title'), 'ใบรับรองแพทย์');
  assert.equal(displayValue(sessionOf(createDocument('medication', 'th')), 'document.title'), 'หนังสือรับรองการพกยา');
  assert.equal(displayValue(sessionOf(createDocument('freeform', 'th')), 'document.title'), 'บันทึกข้อความ');
  assert.equal(definition('patient.identificationNumber').labels[0], 'เลขที่เอกสารแสดงตน');
  assert.equal(identificationLabel('unspecified', 'th'), 'เลขที่เอกสารแสดงตน');
  assert.equal(identificationLabel('other', 'th'), 'เลขที่เอกสารแสดงตน');
  assert.equal(identificationLabel('unspecified', 'en'), 'Identification No.');
  assert.equal(DOCUMENT_TITLES.find((entry) => entry.value === 'referralLetter').labels[0], 'บันทึกข้อความ');
  assert.equal(TEMPLATE_NAMES.referral[0], 'บันทึกข้อความ');
  assert.equal(TEMPLATE_NAMES.referral[1], 'Medical Referral Letter');
  const identification = JSON.stringify(buildBlock('identification', 'th', 'referral'));
  assert.ok(identification.includes('เลขที่เอกสารแสดงตน'));
  assert.ok(!identification.includes('เลขที่เอกสารแสดงตนที่บันทึกไว้ในระบบ'));
  const doc = hydrate(createDocument('referral', 'th'));
  doc.content[0].attrs.values['document.title'] = { value: 'referralLetter', status: 'default' };
  validateDocument(doc);
});

test('salutation options and import mapping preserve identity and automatic laboratory suggestions', () => {
  const options = definition('patient.salutation').options.map((option) => option.value);
  for (const value of ['MR.', 'MS.', 'MRS.', 'MISS', 'MASTER', 'YOUNG_MISS']) assert.ok(options.includes(value), value);
  const raw = {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-26T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'สมชาย ตัวอย่าง', salutation: 'MR.', identification_number: '001-AB', date_of_birth: '1987-01-01', sex: 'male' },
    laboratory: {
      status: 'complete', scope: 'clinic_records',
      results: [
        { id: 'lab-early', test: 'CD4', result: '185', unit: 'cells/mm3', date: '2020-06-15' },
        { id: 'lab-latest', test: 'CD4', result: '450', unit: 'cells/mm3', date: '2026-11-20' },
        { id: 'lab-vl', test: 'HIV Viral Load', result: '<20', unit: 'copies/mL', date: '2026-11-20' },
        { id: 'lab-rpr', test: 'RPR', result: 'Reactive', date: '2026-11-20', titer_reference: '1:32' },
      ],
      selected: {
        first_cd4: { value: '185', unit: 'cells/mm3', date: '2020-06-15' },
        latest_cd4: { value: '450', unit: 'cells/mm3', date: '2026-11-20' },
        latest_viral_load: { value: '<20', unit: 'copies/mL', date: '2026-11-20' },
        rpr: { value: 'Reactive', date: '2026-11-20' },
      },
      groups: [{ name: '', order: 0, ids: ['lab-early', 'lab-latest', 'lab-vl', 'lab-rpr'] }],
      review_required: [],
    },
    medications: { status: 'complete', history: [] },
  };
  const snapshot = validateSnapshot(raw, '1234/65-28');
  assert.equal(snapshot.patient.salutation, 'MR.');
  assert.equal(snapshot.patient.salutation_conflict, false);
  assert.equal(snapshot.laboratory.results[0].id, 'lab-early');
  assert.equal(snapshot.laboratory.results[3].titer, '1:32');
  const values = patientImportValues(snapshot, 'en');
  assert.equal(values['patient.salutation'], 'MR.');
  assert.equal(values['patient.name'], 'สมชาย ตัวอย่าง');
  assert.equal(values['hiv.initialCD4'], '185');
  assert.equal(values['hiv.initialCD4Date'], '2020-06-15');
  assert.equal(values['hiv.latestCD4'], '450');
  assert.equal(values['hiv.latestCD4Date'], '2026-11-20');
  assert.equal(values['hiv.latestVL'], '<20');
  assert.equal(values['hiv.latestVLUnit'], 'copies/mL');
  assert.equal(values['rpr.result'], 'Reactive');
  assert.equal(values['rpr.date'], '2026-11-20');
  assert.equal(values['rpr.titer'], undefined);
  assert.throws(() => validateSnapshot({ ...raw, patient: { ...raw.patient, salutation_conflict: 'yes' } }, '1234/65-28'));
});
