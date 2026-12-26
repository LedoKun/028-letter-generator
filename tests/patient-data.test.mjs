import test from 'node:test';
import assert from 'node:assert/strict';
import { patientImportValues, validateSnapshot, fetchSnapshot } from '../public/editor/patient-data.mjs';
import { validateTemplate, migratedTemplateId, templateDocumentType } from '../public/editor/template-store.mjs';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import { TableKit } from '@tiptap/extension-table';
import { SessionData, TemplateText, LocalizedSuffix, Field, Phrase, ClinicalSection, ClinicalGroup, MedicationRow, BodyText, PageBreak, Picture, InsertionPoint, LayoutAttributes } from '../public/editor/nodes.mjs';
import { createDocument } from '../public/editor/templates.mjs';

function snapshot(overrides = {}) {
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-26T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', salutation: 'MR.', identification_number: '001-AB', date_of_birth: '1987-01-01', sex: 'male' },
    laboratory: {
      status: 'complete', scope: 'clinic_records', results: [],
      selected: {}, groups: [], review_required: [],
    },
    medications: { status: 'complete', history: [] },
    ...overrides,
  };
}

test('authoritative selected laboratory values map into structured document fields', () => {
  const raw = snapshot();
  raw.laboratory.selected = {
    first_cd4: { value: '185', unit: 'cells/mm3', date: '2020-06-15', percentage: '12.5', percentage_date: '2020-06-15' },
    latest_cd4: { value: '450', unit: 'cells/mm3', date: '2026-11-20', percentage: '23' },
    latest_viral_load: { value: '<20', unit: 'copies/mL', date: '2026-11-20' },
    creatinine: { value: '0.9', unit: 'mg/dL', date: '2026-11-20' },
    egfr: { value: '95', date: '2026-11-20' },
    phosphate: { value: '3.5', unit: 'mg/dL', date: '2026-11-20' },
    alt: { value: '25', unit: 'U/L', date: '2026-11-20' },
    hbsag: { value: 'Non-reactive', date: '2026-11-20' },
    anti_hbs: { value: '10.2', date: '2026-11-20' },
    anti_hcv: { value: 'Negative', date: '2026-11-20' },
    hcv_ag: { value: 'Positive', date: '2026-11-20' },
    tpha: { value: 'Reactive', date: '2026-11-20' },
    rpr: { value: 'Reactive', date: '2026-11-20' },
  };
  const values = patientImportValues(validateSnapshot(raw, '1234/65-28'), 'en');
  assert.equal(values['patient.salutation'], 'MR.');
  assert.equal(values['patient.name'], 'SYNTHETIC PATIENT');
  assert.equal(values['hiv.initialCD4'], '185');
  assert.equal(values['hiv.initialCD4Date'], '2020-06-15');
  assert.equal(values['hiv.initialCD4Unit'], 'cells/mm3');
  assert.equal(values['hiv.initialCD4Percent'], '12.5');
  assert.equal(values['hiv.initialCD4PercentDate'], '2020-06-15');
  assert.equal(values['hiv.latestCD4'], '450');
  assert.equal(values['hiv.latestCD4Percent'], '23');
  assert.equal(values['hiv.latestCD4PercentDate'], '2026-11-20');
  assert.equal(values['hiv.latestVL'], '<20');
  assert.equal(values['hiv.latestVLUnit'], 'copies/mL');
  assert.equal(values['hiv.latestVLDate'], '2026-11-20');
  assert.equal(values['lab.creatinine'], '0.9');
  assert.equal(values['lab.creatinineUnit'], 'mg/dL');
  assert.equal(values['lab.altUnit'], 'U/L');
  assert.equal(values['lab.hbsag'], 'Non-reactive');
  assert.equal(values['lab.antiHbs'], '10.2');
  assert.equal(values['lab.antiHcv'], 'Negative');
  assert.equal(values['lab.hcvAg'], 'Positive');
  assert.equal(values['lab.tpha'], 'Reactive');
  assert.equal(values['rpr.result'], 'Reactive');
  assert.equal(values['rpr.date'], '2026-11-20');
  assert.equal(values['rpr.titer'], undefined);
});

test('percent-only CD4 selections populate percentage date without inventing a count', () => {
  const raw = snapshot();
  raw.laboratory.selected = { latest_cd4: { percentage: '24', percentage_date: '2026-11-20' } };
  const values = patientImportValues(validateSnapshot(raw, '1234/65-28'), 'en');
  assert.equal(values['hiv.latestCD4'], undefined);
  assert.equal(values['hiv.latestCD4Percent'], '24');
  assert.equal(values['hiv.latestCD4PercentDate'], '2026-11-20');
});

test('RPR original result with a documented titer is preserved without duplicating the manual titer', () => {
  const raw = snapshot();
  raw.laboratory.selected = { rpr: { value: 'Reactive (1:32)', date: '2026-11-20' } };
  const values = patientImportValues(validateSnapshot(raw, '1234/65-28'), 'en');
  assert.equal(values['rpr.result'], 'Reactive (1:32)');
  assert.equal(values['rpr.date'], '2026-11-20');
  assert.equal(values['rpr.titer'], undefined);
});

test('TB and positive CrAg selections map into existing clinical fields with language-aware dates', () => {
  const raw = snapshot();
  raw.laboratory.selected = {
    tb_afb: { value: '2+', date: '2026-09-01' },
    tb_xpert: { value: 'MTB detected', date: '2026-09-01' },
    tb_culture: { value: 'Positive', date: '2026-09-01' },
    tb_dst: { value: 'Rifampicin susceptible', date: '2026-09-01' },
    tb_lpa: { value: 'MTB detected', date: '2026-09-01' },
    crag: { value: 'Positive', date: '2026-09-02' },
  };
  const english = patientImportValues(validateSnapshot(raw, '1234/65-28'), 'en');
  assert.equal(english['tbActive.afb'], '01 Sep 2026: 2+');
  assert.equal(english['tbActive.xpert'], '01 Sep 2026: MTB detected');
  assert.equal(english['tbActive.culture'], '01 Sep 2026: Positive');
  assert.equal(english['tbActive.dst'], '01 Sep 2026: Rifampicin susceptible');
  assert.equal(english['tbActive.lpa'], '01 Sep 2026: MTB detected');
  assert.equal(english['crag.date'], '2026-09-02');
  const thai = patientImportValues(validateSnapshot(raw, '1234/65-28'), 'th');
  assert.equal(thai['tbActive.afb'], '01 ก.ย. 2569: 2+');
  assert.equal(thai['crag.date'], '2026-09-02');
});

test('snapshot validation requires the authoritative laboratory contract and rejects malformed records', () => {
  assert.throws(() => validateSnapshot(snapshot({ patient: { hn: '1235/65-28' } }), '1234/65-28'));
  const legacy = snapshot();
  delete legacy.laboratory.selected;
  assert.throws(() => validateSnapshot(legacy, '1234/65-28'));
  const badSelected = snapshot();
  badSelected.laboratory.selected = { alt: { value: '25', date: '20/11/2026' } };
  assert.throws(() => validateSnapshot(badSelected, '1234/65-28'));
  const badReview = snapshot();
  badReview.laboratory.review_required = [{ field: 'alt', label: 'ALT' }];
  assert.throws(() => validateSnapshot(badReview, '1234/65-28'));
  const raw = snapshot();
  raw.laboratory.review_required = [{ field: 'alt', label: 'ALT', message: 'Multiple ALT results share the latest date.', ids: ['lab-1', 'lab-2'] }];
  raw.laboratory.groups = [{ name: 'Chemistry', order: 1, ids: ['lab-1'] }];
  const cleaned = validateSnapshot(raw, '1234/65-28');
  assert.equal(cleaned.laboratory.review_required[0].label, 'ALT');
  assert.deepEqual(cleaned.laboratory.groups[0], { name: 'Chemistry', order: 1, ids: ['lab-1'] });
});

test('fetchSnapshot reports an older provider without authoritative selection instead of using local rules', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ schema_version: 1, laboratory: { status: 'complete', results: [] } }),
  });
  try {
    const result = await fetchSnapshot('1234/65-28', false, new AbortController().signal);
    assert.match(result.error, /authoritative laboratory results/i);
  } finally {
    globalThis.fetch = original;
  }
});

test('validateTemplate enforces schema, rejects sessionData/bad fields and preserves timestamps', async () => {
  const schema = getSchema([
    StarterKit.configure({ document: false, blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, link: false, trailingNode: false }),
    SessionData.extend({ name: 'doc', atom: false, selectable: false, content: 'sessionData block+', topNode: true, addAttributes() { return {}; }, renderHTML() { return ['div', {}, 0]; } }),
    SessionData, TemplateText, LocalizedSuffix, Field, Phrase, ClinicalSection, ClinicalGroup, MedicationRow, BodyText, PageBreak, Picture, InsertionPoint, TextStyle, FontSize, TextAlign.configure({ types: ['heading', 'paragraph'] }), TableKit.configure({ table: { resizable: true } }), LayoutAttributes,
  ]);
  const sessionNode = createDocument('referral').content[0];
  const valid = {
    schemaVersion: 1, id: 'custom-1', name: 'Follow-up', documentType: 'freeform', language: 'en',
    createdAt: '2026-12-26T00:00:00.000Z', updatedAt: '2026-12-26T01:00:00.000Z',
    document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Reusable text' }] }] },
  };
  const cleaned = await validateTemplate(valid, schema, sessionNode);
  assert.equal(cleaned.createdAt, '2026-12-26T00:00:00.000Z');
  assert.equal(cleaned.updatedAt, '2026-12-26T01:00:00.000Z');
  assert.equal(cleaned.documentType, 'freeform');
  assert.equal(cleaned.baseTemplate, undefined);
  const legacy = await validateTemplate({ ...valid, baseTemplate: 'freeform', documentType: undefined }, schema, sessionNode);
  assert.equal(legacy.documentType, 'freeform');
  assert.equal(legacy.document.content[0].content[0].text, 'Reusable text');
  assert.equal(templateDocumentType({ baseTemplate: 'medical' }), 'medical');
  assert.equal(migratedTemplateId({ id: 'builtin-referral-th' }), 'custom-referral-th');
  assert.equal(migratedTemplateId({ id: 'custom-1' }), 'custom-1');
  await assert.rejects(() => validateTemplate({ ...valid, document: { type: 'doc', content: [sessionNode] } }, schema, sessionNode));
  await assert.rejects(() => validateTemplate({ ...valid, document: { type: 'doc', content: [{ type: 'field', attrs: { id: 'unknown.field' } }] } }, schema, sessionNode));
  await assert.rejects(() => validateTemplate({ ...valid, document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 123 }] }] } }, schema, sessionNode));
});
