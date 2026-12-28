import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSnapshot, fetchPrintout, cumulativeInvestigations, cumulativeTable } from '../public/editor/patient-data.mjs';

function snapshot(overrides = {}) {
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-26T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', salutation: 'MR.', identification_number: '001-AB', date_of_birth: '1987-01-01', sex: 'male' },
    laboratory: { status: 'complete', scope: 'clinic_records', results: [], selected: {}, groups: [], review_required: [] },
    medications: { status: 'complete', history: [] },
    ...overrides,
  };
}

function cumulative() {
  return {
    dates: ['2026-02-01', '2026-01-01'],
    rows: [
      {
        id: 'cd4_absolute', label: 'CD4', unit: 'cells/mm3', reference: '500–1500', group: 'Immunology',
        group_order: 0, report_order: 100, review: false,
        observations: [
          { id: 'cd4-2', date: '2026-02-01', value: '400' },
          { id: 'cd4-1', date: '2026-01-01', value: '300' },
        ],
      },
      {
        id: 'cd4_absolute', label: 'CD4', unit: 'cells/mm3', reference: '400–1500', group: 'Immunology',
        group_order: 0, report_order: 100, review: true,
        observations: [{ id: 'cd4-3', date: '2026-02-01', value: '410' }],
      },
      {
        id: 'viral_load', label: 'HIV Viral Load', unit: 'copies/mL', reference: '<40', group: 'Immunology',
        group_order: 0, report_order: 110, review: false,
        observations: [
          { id: 'vl-2', date: '2026-02-01', value: '<40' },
          { id: 'vl-1', date: '2026-01-01', value: '<20' },
        ],
      },
      {
        id: 'alt', label: 'ALT', unit: 'U/L', reference: '0–40', group: 'Chemistry',
        group_order: 1, report_order: 300, review: false,
        observations: [
          { id: 'alt-3', date: '2026-02-01', value: '28' },
          { id: 'alt-1', date: '2026-01-01', value: '23' },
          { id: 'alt-2', date: '2026-01-01', value: '24' },
        ],
      },
      {
        id: 'test:unknown', label: 'Unknown assay', unit: '', reference: '', group: '',
        observations: [{ id: 'u-1', date: '2026-01-01', value: 'Negative' }],
      },
    ],
  };
}

test('snapshot validation accepts additive cumulative laboratory data and defaults it when absent', () => {
  const absent = validateSnapshot(snapshot(), '1234/65-28');
  assert.deepEqual(absent.laboratory.cumulative, { dates: [], rows: [] });

  const raw = snapshot();
  raw.laboratory.cumulative = cumulative();
  const cleaned = validateSnapshot(raw, '1234/65-28');
  assert.deepEqual(cleaned.laboratory.cumulative.dates, ['2026-02-01', '2026-01-01']);
  assert.equal(cleaned.laboratory.cumulative.rows.length, 5);
  assert.deepEqual(cleaned.laboratory.cumulative.rows[1], {
    id: 'cd4_absolute', label: 'CD4', unit: 'cells/mm3', reference: '400–1500', group: 'Immunology',
    review: true, observations: [{ id: 'cd4-3', date: '2026-02-01', value: '410' }],
  });
  assert.equal(cleaned.laboratory.cumulative.rows[0].group_order, undefined);
});

test('snapshot validation isolates malformed cumulative laboratory data with a warning', () => {
  const isolate = (mutate, expectedStatus, check) => {
    const raw = snapshot();
    raw.laboratory.cumulative = cumulative();
    mutate(raw.laboratory.cumulative);
    const cleaned = validateSnapshot(raw, '1234/65-28');
    assert.ok(cleaned.warnings.includes('Some cumulative laboratory data could not be validated.'));
    assert.equal(cleaned.laboratory.status, expectedStatus);
    check(cleaned.laboratory.cumulative);
  };
  isolate(data => { data.dates = ['01/02/2026']; }, 'unavailable', data => assert.deepEqual(data, { dates: [], rows: [] }));
  isolate(data => { data.rows = {}; }, 'unavailable', data => assert.deepEqual(data, { dates: [], rows: [] }));
  isolate(data => { data.rows[0].id = ''; }, 'partial', data => assert.equal(data.rows.length, 4));
  isolate(data => { data.rows[0].observations = []; }, 'partial', data => assert.equal(data.rows.length, 4));
  isolate(data => { data.rows[0].observations[0].date = '2025-12-31'; }, 'partial', data => {
    assert.deepEqual(data.rows[0].observations, [{ id: 'cd4-1', date: '2026-01-01', value: '300' }]);
  });
  isolate(data => { data.rows[0].observations[0].value = ''; }, 'partial', data => {
    assert.deepEqual(data.rows[0].observations, [{ id: 'cd4-1', date: '2026-01-01', value: '300' }]);
  });
  isolate(data => { data.rows[0].review = 'yes'; }, 'partial', data => assert.equal(data.rows.length, 4));
});

test('cumulative investigations keep authoritative order, identity and review flags', () => {
  const data = validateSnapshot(snapshot({ laboratory: { ...snapshot().laboratory, cumulative: cumulative() } }), '1234/65-28').laboratory.cumulative;
  assert.deepEqual(cumulativeInvestigations(data), [
    { id: 'cd4_absolute', label: 'CD4', group: 'Immunology', review: true },
    { id: 'viral_load', label: 'HIV Viral Load', group: 'Immunology', review: false },
    { id: 'alt', label: 'ALT', group: 'Chemistry', review: false },
    { id: 'test:unknown', label: 'Unknown assay', group: '', review: false },
  ]);
});

test('cumulative table filters investigations and dates, groups rows and preserves missing values', () => {
  const data = validateSnapshot(snapshot({ laboratory: { ...snapshot().laboratory, cumulative: cumulative() } }), '1234/65-28').laboratory.cumulative;
  const all = cumulativeTable(data, new Set(['cd4_absolute', 'viral_load', 'alt', 'test:unknown']), new Set(['2026-01-01', '2026-02-01']));
  assert.deepEqual(all.dates, ['2026-02-01', '2026-01-01']);
  assert.equal(all.grouped, true);
  assert.deepEqual(all.rows, [
    { type: 'group', label: 'Immunology' },
    { type: 'data', id: 'cd4_absolute', label: 'CD4', values: ['400', '300'], reference: 'cells/mm3 · 500–1500', review: false },
    { type: 'data', id: 'cd4_absolute', label: 'CD4', values: ['410', '—'], reference: 'cells/mm3 · 400–1500', review: true },
    { type: 'data', id: 'viral_load', label: 'HIV Viral Load', values: ['<40', '<20'], reference: 'copies/mL · <40', review: false },
    { type: 'group', label: 'Chemistry' },
    { type: 'data', id: 'alt', label: 'ALT', values: ['28', '23 · 24'], reference: 'U/L · 0–40', review: false },
    { type: 'group', label: 'Other reported tests' },
    { type: 'data', id: 'test:unknown', label: 'Unknown assay', values: ['—', 'Negative'], reference: '—', review: false },
  ]);
  const selected = cumulativeTable(data, new Set(['viral_load', 'test:unknown']), new Set(['2026-01-01']));
  assert.deepEqual(selected.dates, ['2026-01-01']);
  assert.equal(selected.grouped, true);
  assert.deepEqual(selected.rows, [
    { type: 'group', label: 'Immunology' },
    { type: 'data', id: 'viral_load', label: 'HIV Viral Load', values: ['<20'], reference: 'copies/mL · <40', review: false },
    { type: 'group', label: 'Other reported tests' },
    { type: 'data', id: 'test:unknown', label: 'Unknown assay', values: ['Negative'], reference: '—', review: false },
  ]);
  assert.deepEqual(cumulativeTable(data, new Set(), new Set(['2026-01-01'])), { dates: [], rows: [], grouped: false });
  assert.deepEqual(cumulativeTable(data, new Set(['alt']), new Set(['2025-01-01'])), { dates: [], rows: [], grouped: false });
});

test('cumulative tables without groups omit group header rows', () => {
  const data = { dates: ['2026-01-01'], rows: [{ id: 'x', label: 'X', unit: 'mg/dL', reference: '0–1', group: '', review: false, observations: [{ id: 'obs', date: '2026-01-01', value: '0.5' }] }] };
  const table = cumulativeTable(data, ['x'], ['2026-01-01']);
  assert.equal(table.grouped, false);
  assert.deepEqual(table.rows, [{ type: 'data', id: 'x', label: 'X', values: ['0.5'], reference: 'mg/dL · 0–1', review: false }]);
});

test('fetchPrintout requests the confirmed patient snapshot and validates the response', async () => {
  const confirmed = { patient: { hn: '1234/65-28' }, retrievedAt: '2026-12-26T10:30:00+00:00' };
  const calls = [];
  const original = globalThis.fetch;
  const payload = {
    schema_version: 1, hn: '1234/65-28', retrieved_at: '2026-12-26T10:30:00+00:00', cached: true,
    identity_verified: true, patient: { hn: '1234/65-28', name: 'SYNTHETIC PATIENT' },
    labs: [{ id: 'lab-1', date: '2026-11-20', test_name: 'ALT', result: '28' }],
    visits: [{ date: '2026-11-20', medications: [] }], sections: { labs: { state: 'ready', message: 'ok' } }, complete: true,
  };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => payload };
  };
  try {
    const result = await fetchPrintout(confirmed, new AbortController().signal);
    assert.deepEqual(result, { data: payload });
    assert.equal(calls[0].url, '/api/v1/letter-printout');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.cache, 'no-store');
    assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
    assert.equal(calls[0].options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(calls[0].options.body), { hn: '1234/65-28', retrieved_at: '2026-12-26T10:30:00+00:00' });

    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ...payload, hn: '5678/65-28' }) });
    assert.match((await fetchPrintout(confirmed, new AbortController().signal)).error, /mismatched/i);
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ...payload, retrieved_at: '2026-12-26T11:00:00+00:00' }) });
    assert.match((await fetchPrintout(confirmed, new AbortController().signal)).error, /mismatched/i);
    globalThis.fetch = async () => ({ ok: false, status: 409, json: async () => ({ error: { code: 'SNAPSHOT_CHANGED' } }) });
    assert.match((await fetchPrintout(confirmed, new AbortController().signal)).error, /Refresh/);
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new Error('invalid'); } });
    assert.match((await fetchPrintout(confirmed, new AbortController().signal)).error, /invalid/i);
    assert.match((await fetchPrintout(null, new AbortController().signal)).error, /Confirm a patient/);
  } finally {
    globalThis.fetch = original;
  }
});
