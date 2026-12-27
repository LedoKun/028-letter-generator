import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, buildSection, SECTIONS, sectionDefaults, OI_DEFAULT } from '../public/editor/templates.mjs';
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
function oiParagraph(doc) {
  const outer = section(doc, 'oi').content[0];
  const nested = outer.content[0].content.find(child => child.type === 'bulletList');
  return nested?.content?.[0]?.content?.[0];
}
function nestOi(doc, value) {
  const hiv = section(doc, 'hiv');
  const index = hiv.content.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === 'hiv.optional');
  hiv.content.splice(index, 0, buildSection('oi', sessionOf(doc).language));
  const s = sessionOf(doc);
  if (value !== undefined) {
    const nested = hiv.content.find(node => node.type === 'clinicalSection' && node.attrs.id === 'oi');
    let paragraph;
    walk(nested, node => { if (node.type === 'paragraph' && node.content?.some(child => child.type === 'field')) paragraph = node; });
    const target = paragraph || oiParagraph(doc);
    if (target) target.content = value ? [{ type: 'text', text: value }] : [];
  }
  s.activeSections.push('oi');
}

test('OI prophylaxis default is editable TMP/SMX 80/400 mg with no automatic directions or quantity', () => {
  for (const language of ['th', 'en']) {
    assert.deepEqual(sectionDefaults('oi', language), {});
    const oi = buildSection('oi', language), fields = [];
    walk(oi, node => { if (node.type === 'field') fields.push(node.attrs.id); });
    assert.deepEqual(fields, []);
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
    const medication = nested.content[0].content[0];
    assert.equal(medication.type, 'paragraph');
    assert.deepEqual(medication.content, [{ type: 'text', text: OI_DEFAULT }]);
    assert.equal(OI_DEFAULT, 'TMP/SMX 80/400 mg');
    assert.doesNotMatch(OI_DEFAULT, /tablet|capsule|daily|weekly|\bOD\b|oral|วันละ|เม็ด|แคปซูล/i);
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

test('OI prophylaxis remains optional and is omitted when its medication text is empty or the section is removed', () => {
  const doc = make('referral', 'en', { 'pickup.date': '09/10/2026', 'pickup.days': '30' }, ['hiv']);
  nestOi(doc, '');
  assert.doesNotMatch(output(doc), /Opportunistic infection prophylaxis|TMP\/SMX/);
  const value = make('referral', 'th', { 'pickup.date': '09/10/2026', 'pickup.days': '30' }, ['hiv']);
  nestOi(value, OI_DEFAULT);
  assert.match(output(value), /TMP\/SMX 80\/400 mg/);
  const hiv = section(value, 'hiv');
  hiv.content = hiv.content.filter(node => !(node.type === 'clinicalSection' && node.attrs.id === 'oi'));
  sessionOf(value).activeSections = sessionOf(value).activeSections.filter(id => id !== 'oi');
  assert.doesNotMatch(output(value), /ยาป้องกันการติดเชื้อฉวยโอกาส|TMP\/SMX/);
});

test('legacy custom-template oi.details fields convert to editable plain text while preserving entered wording', () => {
  const doc = make('referral', 'en', { 'pickup.date': '09/10/2026', 'pickup.days': '30' }, ['hiv']);
  const hiv = section(doc, 'hiv');
  const index = hiv.content.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === 'hiv.optional');
  const legacy = {
    type: 'clinicalSection', attrs: { id: 'oi' },
    content: [{
      type: 'bulletList',
      content: [{
        type: 'listItem',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: SECTIONS.oi.labels[1], marks: [{ type: 'bold' }] }] },
          {
            type: 'bulletList',
            content: [{
              type: 'listItem',
              content: [{
                type: 'paragraph',
                content: [{
                  type: 'phrase', attrs: { guard: ['oi.details'], condition: null, printCondition: null },
                  content: [{ type: 'field', attrs: { id: 'oi.details' }, content: [{ type: 'text', text: 'TMP/SMX 80/400 mg 2 tabs oral OD', marks: [{ type: 'bold' }] }] }],
                }],
              }],
            }],
          },
        ],
      }],
    }],
  };
  hiv.content.splice(index, 0, legacy);
  sessionOf(doc).activeSections.push('oi');
  const hydrated = hydrate(doc), fields = []; let text = '';
  walk(hydrated, node => { if (node.type === 'field') fields.push(node.attrs.id); if (node.type === 'text') text += node.text || ''; });
  assert.ok(!fields.includes('oi.details'));
  assert.ok(text.includes('TMP/SMX 80/400 mg 2 tabs oral OD'));
  assert.match(output(hydrated), /TMP\/SMX 80\/400 mg 2 tabs oral OD/);
  const emptyLegacy = structuredClone(legacy);
  walk(emptyLegacy, node => { if (node.type === 'field') node.content = []; });
  const emptyDoc = make('referral', 'en', {}, ['hiv']);
  const emptyHiv = section(emptyDoc, 'hiv');
  emptyHiv.content.splice(emptyHiv.content.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === 'hiv.optional'), 0, emptyLegacy);
  sessionOf(emptyDoc).activeSections.push('oi');
  assert.match(output(hydrate(emptyDoc)), /TMP\/SMX 80\/400 mg/);
});
