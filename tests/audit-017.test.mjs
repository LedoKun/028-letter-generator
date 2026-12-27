import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, buildSection, SECTIONS, sectionDefaults } from '../public/editor/templates.mjs';
import { hydrate, sessionOf, walk, recalculate } from '../public/editor/model.mjs';
import { toPdf } from '../public/editor/pdf.mjs';
globalThis.window = {};
await import('../public/shared/pdf-generator.js');

const flatten = content => Array.isArray(content) ? content.map(flatten).join('') : !content || typeof content !== 'object' ? '' : (typeof content.text === 'string' ? content.text : flatten(content.text)) + flatten(content.stack) + flatten(content.ul) + flatten(content.ol);
const textOf = node => { let out = ''; walk(node, child => { if (child.type === 'text') out += child.text || ''; }); return out; };
const output = doc => flatten(toPdf(doc));
function make(template = 'referral', language = 'en', values = {}, sections = []) {
  const doc = createDocument(template, language, {}), s = sessionOf(doc);
  for (const [id, value] of Object.entries({ 'document.date': '10/10/2026', 'patient.name': 'FICTIONAL PATIENT', 'doctor.en': 'TEST DOCTOR', 'doctor.th': 'นพ. ทดสอบ', 'doctor.license': 'ว.12345', ...values })) s.values[id] = { value, status: 'manual' };
  for (const id of sections) {
    const point = template === 'referral' ? (id === 'hiv' ? 'clinical' : 'details') : 'clinical';
    let inserted = false;
    walk(doc, parent => {
      if (inserted) return;
      const index = parent.content?.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === point);
      if (index >= 0) { parent.content.splice(index, 0, buildSection(id, language)); inserted = true; }
      else if (template === 'referral' && parent.type === 'clinicalGroup' && parent.attrs.id === point) { parent.content.push(buildSection(id, language)); inserted = true; }
    });
    assert.ok(inserted, id);
  }
  s.activeSections = [];
  walk(doc, n => { if (n.type === 'clinicalSection') s.activeSections.push(n.attrs.id); });
  doc.content[0].attrs = recalculate(s);
  return hydrate(doc);
}
function section(doc, id) {
  let found;
  walk(doc, node => { if (node.type === 'clinicalSection' && node.attrs.id === id) found = node; });
  return found;
}
function nestOi(doc, value) {
  const hiv = section(doc, 'hiv');
  const index = hiv.content.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === 'hiv.optional');
  hiv.content.splice(index, 0, buildSection('oi', sessionOf(doc).language));
  const s = sessionOf(doc);
  if (value !== undefined) s.values['oi.details'] = { value, status: 'default' };
  s.activeSections.push('oi');
}

test('OI prophylaxis default is editable TMP/SMX 80/400 mg with no automatic directions or quantity', () => {
  for (const language of ['th', 'en']) {
    assert.deepEqual(sectionDefaults('oi', language), { 'oi.details': 'TMP/SMX 80/400 mg' });
    const oi = buildSection('oi', language), fields = [], nestedLists = [];
    walk(oi, node => {
      if (node.type === 'field') fields.push(node.attrs.id);
      if (node.type === 'bulletList') nestedLists.push(node);
    });
    assert.deepEqual(fields, ['oi.details']);
    assert.ok(!fields.includes('oi.tablets'));
    const outer = oi.content[0];
    assert.equal(outer.type, 'bulletList');
    assert.equal(outer.content.length, 1);
    const item = outer.content[0];
    assert.equal(item.type, 'listItem');
    const label = item.content.find(child => child.type === 'paragraph');
    assert.ok(label?.content?.[0]?.marks?.some(mark => mark.type === 'bold'));
    assert.ok(textOf(label).includes(SECTIONS.oi.labels[language === 'th' ? 0 : 1]));
    const nested = item.content.find(child => child.type === 'bulletList');
    assert.ok(nested, 'OI medication bullet must be nested under the OI prophylaxis bullet');
    assert.equal(nested.content.length, 1);
    assert.equal(nested.content[0].type, 'listItem');
    const defaultValue = sectionDefaults('oi', language)['oi.details'];
    assert.equal(defaultValue, 'TMP/SMX 80/400 mg');
    assert.doesNotMatch(defaultValue, /tablet|capsule|daily|weekly|\bOD\b|oral|วันละ|เม็ด|แคปซูล/i);
    assert.doesNotMatch(JSON.stringify(buildSection('oi', language)), /TMX\/SMP|oi\.tablets/);
  }
});

test('ART dispensing sentence and fallback are bullets in the ART bullet list within HIV', () => {
  for (const language of ['th', 'en']) {
    const hiv = buildSection('hiv', language), art = buildSection('art', language);
    const childSections = [];
    walk(hiv, node => { if (node !== hiv && node.type === 'clinicalSection') childSections.push(node.attrs.id); });
    assert.deepEqual(childSections, ['art']);
    assert.ok(!childSections.includes('pickup') && !childSections.includes('oi'));
    const point = [];
    walk(hiv, node => { if (node.type === 'insertionPoint' && node.attrs.id === 'hiv.optional') point.push(node); });
    assert.deepEqual(point[0].attrs.allowed, ['oi']);
    assert.equal(art.content.length, 1);
    const list = art.content[0];
    assert.equal(list.type, 'bulletList');
    const items = list.content;
    assert.equal(items.length, 3);
    for (const item of items) assert.equal(item.type, 'listItem');
    const headingFields = [], supplyFields = [], fallbackFields = [];
    walk(items[0], node => { if (node.type === 'field') headingFields.push(node.attrs.id); });
    walk(items[0], node => { if (node.type === 'insertionPoint') headingFields.push(node.attrs.id); });
    walk(items[1], node => { if (node.type === 'field') supplyFields.push(node.attrs.id); });
    walk(items[2], node => { if (node.type === 'field') fallbackFields.push(node.attrs.id); });
    assert.ok(headingFields.includes('medicine:art'));
    assert.ok(supplyFields.includes('pickup.date') && supplyFields.includes('pickup.days'));
    assert.ok(fallbackFields.includes('pickup.days'));
  }
});

test('HIV and OI PDF hierarchy keeps ART supply and OI prophylaxis as bullets with editable default', () => {
  for (const language of ['th', 'en']) {
    const doc = make('referral', language, { 'pickup.date': '09/10/2026', 'pickup.days': '30' }, ['hiv']);
    nestOi(doc, 'TMP/SMX 80/400 mg');
    const blocks = toPdf(doc);
    const art = blocks.find(block => block.ul && flatten(block).includes(language === 'th' ? 'สูตรยา ART ปัจจุบัน' : 'Current ART regimen'));
    assert.ok(art, `${language}: ART bullet list must exist`);
    const artItems = art.ul.map(item => flatten(item.stack));
    assert.ok(artItems.some(text => text.includes(language === 'th' ? 'สูตรยา ART ปัจจุบัน' : 'Current ART regimen')));
    assert.ok(artItems.some(text => text.includes(language === 'th' ? 'ผู้ป่วยรับยาต้านไวรัสครั้งล่าสุดเมื่อวันที่ 09 ต.ค. 2569 โดยได้รับยาเพียงพอสำหรับ 30 วัน' : 'The patient last collected antiretroviral medication on 09 Oct 2026 and received a 30-day supply.')));
    assert.ok(!artItems.some(text => text.includes('The patient received a 30-day antiretroviral')));

    const oiLabel = language === 'th' ? 'ยาป้องกันการติดเชื้อฉวยโอกาส (OI prophylaxis)' : 'Opportunistic infection prophylaxis';
    const oi = blocks.find(block => block.ul && flatten(block).includes(oiLabel));
    assert.ok(oi, `${language}: OI prophylaxis bullet list must exist`);
    const parent = oi.ul.find(item => flatten(item.stack).includes(oiLabel));
    assert.ok(parent, `${language}: OI prophylaxis must be a bullet`);
    assert.ok(parent.stack.some(node => node.ul?.some(item => flatten(item.stack).includes('TMP/SMX 80/400 mg'))), `${language}: TMP/SMX entry must be nested under the OI bullet`);
    const text = flatten(blocks);
    assert.ok(!text.includes(language === 'th' ? 'ผู้ป่วยได้รับยาดังต่อไปนี้' : 'The patient is receiving the following medications:'));
    assert.doesNotMatch(text, /TMX\/SMP/);
  }
});

test('OI prophylaxis remains optional and is omitted when its field is empty or omitted', () => {
  const doc = make('referral', 'en', { 'pickup.date': '09/10/2026', 'pickup.days': '30' }, ['hiv']);
  nestOi(doc, '');
  assert.doesNotMatch(output(doc), /Opportunistic infection prophylaxis|TMP\/SMX/);
  const value = make('referral', 'th', { 'pickup.date': '09/10/2026', 'pickup.days': '30' }, ['hiv']);
  nestOi(value, 'TMP/SMX 80/400 mg');
  sessionOf(value).omitted.push('oi.details');
  assert.doesNotMatch(output(value), /ยาป้องกันการติดเชื้อฉวยโอกาส|TMP\/SMX/);
});
