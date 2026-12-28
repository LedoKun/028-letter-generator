import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument, buildSection, buildBlock, SECTIONS, FINANCIAL, CONTACT, OI_DEFAULT, TEMPLATE_PRESETS, referralPoint } from '../public/editor/templates.mjs';
import { hydrate, sessionOf, walk, recalculate, conditionActive } from '../public/editor/model.mjs';
import { toPdf } from '../public/editor/pdf.mjs';
globalThis.window = {};
await import('../public/shared/pdf-generator.js');

const flatten = content => Array.isArray(content) ? content.map(flatten).join('') : !content || typeof content !== 'object' ? '' : (typeof content.text === 'string' ? content.text : flatten(content.text)) + flatten(content.stack) + flatten(content.ul) + flatten(content.ol);
const output = doc => flatten(toPdf(doc));
function section(doc, id) {
  let found;
  walk(doc, node => { if (node.type === 'clinicalSection' && node.attrs.id === id) found = node; });
  return found;
}
function base(template = 'referral', language = 'en') {
  const doc = createDocument(template, language), s = sessionOf(doc);
  for (const [id, value] of Object.entries({ 'document.date': '10/10/2026', 'patient.name': 'FICTIONAL PATIENT', 'doctor.en': 'TEST DOCTOR', 'doctor.th': 'นพ. ทดสอบ', 'doctor.license': '12345' })) s.values[id] = { value, status: 'manual' };
  return doc;
}
function insertSection(doc, id, language = 'en') {
  const point = referralPoint(id);
  let inserted = false;
  walk(doc, parent => {
    if (inserted) return;
    const index = parent.content?.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === point);
    if (index >= 0) { parent.content.splice(index, 0, buildSection(id, language)); inserted = true; }
    else if (parent.type === 'clinicalGroup' && parent.attrs.id === point) { parent.content.push(buildSection(id, language)); inserted = true; }
  });
  assert.ok(inserted, id);
}
function finish(doc) {
  const s = sessionOf(doc);
  s.activeSections = [];
  walk(doc, node => { if (node.type === 'clinicalSection') s.activeSections.push(node.attrs.id); });
  doc.content[0].attrs = recalculate(s);
  return hydrate(doc);
}
function insertedSection(doc, id) {
  let found;
  walk(doc, node => { if (node.type === 'clinicalSection' && node.attrs.id === id) found = node; });
  return found;
}

test('closing contact paragraph has ordinary spacing and combined financial assistance wording in both languages', () => {
  for (const language of ['th', 'en']) {
    const index = language === 'th' ? 0 : 1, combined = `${FINANCIAL[index]} ${CONTACT[index]}`;
    for (const template of ['referral', 'medication', 'freeform']) {
      const doc = finish(base(template, language));
      const contact = doc.content.find(node => node.attrs?.role === 'closing');
      assert.ok(contact, `${template}/${language}: contact paragraph missing`);
      assert.equal(contact.attrs.spacingBefore, undefined);
      assert.deepEqual(contact.attrs.condition, ['noneOfSections', ['financial']]);
      const pdf = toPdf(doc), block = pdf.find(node => flatten(node.text || []).includes(CONTACT[index]));
      assert.ok(block, `${template}/${language}: contact missing from PDF`);
      assert.equal(block.margin[1], 0, `${template}/${language}: contact has extra before-spacing`);
      assert.equal(output(doc).split(CONTACT[index]).length - 1, 1);
    }
    assert.ok(!createDocument('medical', language).content.some(node => node.attrs?.role === 'closing'));

    const referral = finish(base('referral', language));
    insertSection(referral, 'admission', language); insertSection(referral, 'financial', language);
    referral.content[0].attrs = recalculate((() => { const s = sessionOf(referral); s.activeSections = []; walk(referral, node => { if (node.type === 'clinicalSection') s.activeSections.push(node.attrs.id); }); return s; })());
    const hydrated = hydrate(referral), text = output(hydrated);
    assert.ok(text.includes(combined), `${language}: combined financial/contact paragraph missing`);
    assert.equal(text.split(CONTACT[index]).length - 1, 1);
    assert.equal(text.split(FINANCIAL[index]).length - 1, 1);
    assert.ok(text.indexOf('We would be grateful') < text.indexOf(FINANCIAL[index]) || language === 'th');
    const financialSection = insertedSection(hydrated, 'financial');
    assert.equal(financialSection.content.length, 1, 'financial assistance and contact share one paragraph');
    const before = toPdf(hydrated).find(node => flatten(node.text || []).includes(combined));
    assert.equal(before.margin[1], 8);
    assert.ok(!toPdf(hydrated).some(node => flatten(node.text || []) === CONTACT[index]));
    assert.equal(conditionActive(['noneOfSections', ['financial']], sessionOf(hydrated)), false);

    const remaining = section(hydrated, 'financial');
    const parent = (() => { let found; walk(hydrated, node => { if ((node.content || []).includes(remaining)) found = node; }); return found; })();
    parent.content = parent.content.filter(node => node !== remaining);
    const s = sessionOf(hydrated); s.activeSections = s.activeSections.filter(id => id !== 'financial');
    const afterRemoval = output(hydrated);
    assert.equal(afterRemoval.split(CONTACT[index]).length - 1, 1);
    assert.doesNotMatch(afterRemoval, /financial assistance|ขอความอนุเคราะห์/);
    assert.ok(afterRemoval.includes('We would be grateful') || language === 'th');
  }
});

test('free-form financial assistance combines with contact wording and remains removable', () => {
  for (const language of ['th', 'en']) {
    const index = language === 'th' ? 0 : 1, combined = `${FINANCIAL[index]} ${CONTACT[index]}`;
    const doc = base('freeform', language);
    const body = doc.content.find(node => node.type === 'bodyText');
    body.content[0].content = [{ type: 'text', text: 'Fictional clinical note.' }];
    const closing = doc.content.findIndex(node => node.attrs?.role === 'closing');
    doc.content.splice(closing, 0, buildSection('financial', language));
    const hydrated = finish(doc), text = output(hydrated);
    assert.ok(text.includes(combined));
    assert.equal(text.split(CONTACT[index]).length - 1, 1);
    assert.equal(text.split(FINANCIAL[index]).length - 1, 1);
  }
});

test('HCV Referral Letter uses the existing referral builder with HCV care, HCV Co-infection and combined financial assistance', () => {
  assert.deepEqual(TEMPLATE_PRESETS.hcv, { id: 'hcv', name: 'HCV Referral Letter', template: 'referral', purposes: ['hcvCareTreatment'], sections: ['hcvActive', 'financial'] });
  for (const language of ['th', 'en']) {
    const doc = createDocument('referral', language, {}, 'hcv'), s = sessionOf(doc);
    assert.equal(s.template, 'referral');
    assert.equal(s.preset, 'hcv');
    assert.deepEqual(s.values['referral.purposes'], { value: ['hcvCareTreatment'], status: 'default' });
    assert.deepEqual(sessionOf(createDocument('referral', language)).values['referral.purposes'], { value: ['continuedCare'], status: 'default' });
    assert.deepEqual(s.activeSections, ['hcvActive', 'financial', 'lab']);
    assert.equal(doc.content.filter(node => node.type === 'clinicalSection' && node.attrs.id === 'hcvActive').length, 0);
    let hcvSections = 0, financialSections = 0, hcvFields = [];
    walk(doc, node => {
      if (node.type === 'clinicalSection' && node.attrs.id === 'hcvActive') hcvSections++;
      if (node.type === 'clinicalSection' && node.attrs.id === 'financial') financialSections++;
      if (node.type === 'field' && /hcv/i.test(node.attrs.id)) hcvFields.push(node.attrs.id);
    });
    assert.equal(hcvSections, 1);
    assert.equal(financialSections, 1);
    assert.deepEqual(hcvFields, []);
    assert.deepEqual(buildBlock('hcvActive', language), buildSection('hcvActive', language));
    for (const [id, value] of Object.entries({ 'document.date': '10/10/2026', 'patient.name': 'FICTIONAL PATIENT', 'doctor.en': 'TEST DOCTOR', 'doctor.th': 'นพ. ทดสอบ', 'doctor.license': '12345' })) s.values[id] = { value, status: 'manual' };
    doc.content[0].attrs = recalculate(s);
    const hydrated = hydrate(doc), text = output(hydrated);
    const index = language === 'th' ? 0 : 1;
    assert.ok(text.includes(language === 'th' ? 'การดูแลรักษาการติดเชื้อ HCV' : 'HCV care and treatment'));
    assert.match(text, /HCV Co-infection/);
    assert.equal(text.split('HCV Co-infection').length - 1, 1);
    assert.ok(text.includes(`${FINANCIAL[index]} ${CONTACT[index]}`));
    assert.equal(text.split(CONTACT[index]).length - 1, 1);
    assert.equal(text.split(FINANCIAL[index]).length - 1, 1);
    assert.ok(text.includes(language === 'th' ? 'บันทึกข้อความ' : 'Referral Letter'));
    assert.deepEqual(s.activeSections, ['hcvActive', 'financial', 'lab']);
  }
});

test('HTML-free OI medication bullets are plain editable text and legacy field entries convert without loss', () => {
  for (const language of ['th', 'en']) {
    const doc = base('referral', language);
    insertSection(doc, 'oi', language);
    const hydrated = finish(doc), oi = insertedSection(hydrated, 'oi');
    let fields = [];
    walk(oi, node => { if (node.type === 'field') fields.push(node.attrs.id); });
    assert.deepEqual(fields, []);
    assert.ok(output(hydrated).includes(OI_DEFAULT));

    const legacy = base('referral', language);
    const legacyOi = {
      type: 'clinicalSection', attrs: { id: 'oi' },
      content: [{
        type: 'bulletList', content: [{
          type: 'listItem', content: [
            { type: 'paragraph', content: [{ type: 'text', text: SECTIONS.oi.labels[language === 'th' ? 0 : 1], marks: [{ type: 'bold' }] }] },
            { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'phrase', attrs: { guard: ['oi.details'] }, content: [{ type: 'field', attrs: { id: 'oi.details' }, content: [{ type: 'text', text: 'TMP/SMX 80/400 mg 2 tabs oral OD', marks: [{ type: 'bold' }] }] }] }] }] }] },
          ],
        }],
      }],
    };
    legacy.content.find(node => node.type === 'clinicalGroup' && node.attrs.id === 'details').content.push(legacyOi);
    const converted = finish(legacy);
    let convertedFields = [], boldMedication = false;
    walk(converted, node => {
      if (node.type === 'field') convertedFields.push(node.attrs.id);
      if (node.type === 'text' && node.text === 'TMP/SMX 80/400 mg 2 tabs oral OD' && node.marks?.some(mark => mark.type === 'bold')) boldMedication = true;
    });
    assert.ok(!convertedFields.includes('oi.details'));
    assert.ok(boldMedication, 'legacy OI formatting preserved');
    assert.match(output(converted), /TMP\/SMX 80\/400 mg 2 tabs oral OD/);
  }
});

test('PDF footer clearance matches the existing header clearance and browser page geometry stays consistent', () => {
  const generator = readFileSync(new URL('../public/shared/pdf-generator.js', import.meta.url), 'utf8');
  assert.match(generator, /BODY_FOOTER_CLEARANCE\s*=\s*mm\(7\)/);
  assert.match(generator, /PAGE_MARGIN_BOTTOM\s*=\s*mm\(30\)\s*\+\s*BODY_FOOTER_CLEARANCE/);
  assert.match(generator, /margin:\s*\[mm\(13\),\s*BODY_FOOTER_CLEARANCE,\s*mm\(13\),\s*mm\(7\)\]/);
  assert.match(generator, /pageMargins:\s*\[mm\(15\),\s*PAGE_MARGIN_TOP,\s*mm\(15\),\s*PAGE_MARGIN_BOTTOM\]/);
  const pagination = readFileSync(new URL('../public/editor/pagination.mjs', import.meta.url), 'utf8');
  assert.match(pagination, /bottom:30\*96\/25\.4/);
  const css = readFileSync(new URL('../tailwind.css', import.meta.url), 'utf8');
  assert.match(css, /padding:34mm 15mm 30mm/);
});
