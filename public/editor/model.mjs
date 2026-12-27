import { definition, canonicalFieldId, label } from './fields.mjs';
import { parseClinicalDate, displayDate, calculateAge, addCalendarDays, inclusiveDays, exactDate, formatDateInputValue, formatMonthYearInputValue, formatTimeInputValue, parseTime24 } from './dates.mjs';
import { normaliseIdentificationNumber, validateIdentificationNumber, identificationLabel } from './clinical-rules.mjs';
import { OI_DEFAULT } from './templates.mjs';

export const sessionOf = (doc) => doc.content?.[0]?.attrs || doc.firstChild?.attrs;
export function walk(node, fn) { fn(node); for (const child of node.content || []) walk(child, fn); }
export const valueOf = (session, id) => {
  const canonical = canonicalFieldId(id);
  return session?.values?.[canonical]?.value ?? session?.values?.[id]?.value ?? '';
};

export function newId() {
  const crypto = globalThis.crypto;
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function conditionActive(condition, session) {
  if (!condition) return true;
  const [op, id, expected] = condition;
  const v = valueOf(session, id);
  if (op === 'equals') return v === expected;
  if (op === 'notEquals') return v !== expected;
  if (op === 'oneOf') return expected.includes(v);
  if (op === 'contains') return typeof v === 'string' ? v.includes(expected) : Array.isArray(v) && v.includes(expected);
  if (op === 'notContains') return typeof v === 'string' ? !v.includes(expected) : !Array.isArray(v) || !v.includes(expected);
  if (op === 'fieldEmpty') {
    const cid = canonicalFieldId(id);
    return !v || (Array.isArray(v) && !v.length) || session.omitted.includes(cid) || (session.availableFields && !session.availableFields.includes(cid) && !session.converted?.includes(cid));
  }
  if (op === 'referralChoices') {
    const purposes = valueOf(session, 'referral.purposes');
    return !conditionActive(['fieldEmpty', 'referral.purposes'], session) && (Array.isArray(purposes) ? purposes.some((purpose) => purpose !== 'custom') : !!purposes);
  }
  if (op === 'customReferral') return valueOf(session, 'referral.purposes').includes('custom') || !!valueOf(session, 'referral.customPurpose');
  if (op === 'empty') return !v || (Array.isArray(v) && !v.length);
  if (op === 'notEmpty') return !!(Array.isArray(v) ? v.length : v);
  if (op === 'manualWithoutUnit') return session.values[id]?.status!=='imported'&&!valueOf(session,expected);
  if (op === 'percentOnly') {
    return !session.converted?.includes('hiv.initialCD4')
      && (!valueOf(session, 'hiv.initialCD4') || session.omitted.includes('hiv.initialCD4') || (session.availableFields && !session.availableFields.includes('hiv.initialCD4')))
      && !!valueOf(session, 'hiv.initialCD4Percent');
  }
  if (op === 'cd4SameDate') {
    const cd = parseClinicalDate(valueOf(session, 'hiv.initialCD4Date'))?.iso || '';
    const pd = parseClinicalDate(valueOf(session, 'hiv.initialCD4PercentDate'))?.iso || '';
    return !pd || pd === cd;
  }
  if (op === 'cd4SeparatePercentDate') {
    const cd = parseClinicalDate(valueOf(session, 'hiv.initialCD4Date'))?.iso || '';
    const pd = parseClinicalDate(valueOf(session, 'hiv.initialCD4PercentDate'))?.iso || '';
    return Boolean(pd) && pd !== cd && !conditionActive(['percentOnly'], session);
  }
  if (op === 'latestCd4SameDate') {
    const cd = parseClinicalDate(valueOf(session, 'hiv.latestCD4Date'))?.iso || '';
    const pd = parseClinicalDate(valueOf(session, 'hiv.latestCD4PercentDate'))?.iso || '';
    return !pd || pd === cd;
  }
  if (op === 'latestCd4SeparatePercentDate') {
    const cd = parseClinicalDate(valueOf(session, 'hiv.latestCD4Date'))?.iso || '';
    const pd = parseClinicalDate(valueOf(session, 'hiv.latestCD4PercentDate'))?.iso || '';
    return !valueOf(session, 'hiv.latestCD4') || (Boolean(pd) && pd !== cd);
  }
  if (op === 'hasClinical') {
    return session.activeSections?.some((section) =>
      ['hiv', 'syphilis', 'mpox', 'hbv', 'hcvActive', 'syphilisHistory', 'hcvHistory', 'tbHistory', 'tpt', 'tptCompleted', 'tptOngoing', 'tbActive', 'crag', 'cmvr', 'rpr', 'labResults'].includes(section)
      || (section === 'otherHistory' && !!valueOf(session, 'history.other') && !session.omitted.includes('history.other') && (!session.availableFields || session.availableFields.includes('history.other') || session.converted?.includes('history.other')))
    ) || false;
  }
  if (op === 'treatmentHistory') {
    return session.template === 'medical'
      && session.activeSections?.some((s) => ['syphilisTreatment', 'tbTreatment'].includes(s))
      && !session.activeSections.some((s) => ['examination', 'attendance', 'leave'].includes(s));
  }
  if (op === 'documentedExamination') {
    return session.activeSections?.includes('examination')
      && !session.omitted.includes('examination.date')
      && !!exactDate(valueOf(session, 'examination.date'));
  }
  if (op === 'oneOfSections') return session.activeSections?.some((section) => id.includes(section)) || false;
  if (op === 'noneOfSections') return !session.activeSections?.some((section) => id.includes(section));
  return false;
}

export function normalise(id, value, language, session = null) {
  const cid = canonicalFieldId(id);
  const def = definition(cid);
  const raw = String(value ?? '').replace(/[\u200B\uFEFF\uFFFC]/g, '').trim();
  if (!def) return raw;
  if (!raw) return def.type === 'multi' ? [] : raw;
  if (['date', 'partialDate', 'monthYear'].includes(def.type)) return parseClinicalDate(raw)?.iso || raw;
  if (def.type === 'time') return formatTimeInputValue(raw, true);
  if (def.type === 'percent') return raw.replace(/\s*%$/, '');
  if (def.type === 'identificationNumber') {
    const idType = session ? valueOf(session, 'patient.identificationType') || 'unspecified' : 'unspecified';
    return normaliseIdentificationNumber(raw, idType);
  }
  if (cid === 'rpr.titer') return raw.replace(/^1\s*:\s*/, '');
  if (def.type === 'napId') {
    const digits = raw.replace(/^D4[-\s]*/i, '').replace(/[-\s]/g, '');
    return /^\d{5,20}$/.test(digits) ? `${digits.slice(0, 4)}-${digits.slice(4)}` : raw;
  }
  if (def.options) {
    const values = (Array.isArray(value) ? value : def.allowCustom ? [raw] : raw.split(/\s*;\s*/)).map((part) => {
      const p = String(part).trim();
      return def.options.find((o) =>
        o.value.toLowerCase() === p.toLowerCase()
        || o.labels.some((l) => l.toLowerCase() === (cid === 'syphilis.regimen' ? p.replace(/\s*\(BPG\)/i, '') : p).toLowerCase())
      )?.value || p;
    });
    return def.type === 'multi' ? [...new Set(values.filter(Boolean))] : values[0];
  }
  return def.uppercase ? raw.toUpperCase() : raw;
}

export function displayValue(session, id) {
  const cid = canonicalFieldId(id);
  const def = definition(cid);
  const v = valueOf(session, cid);
  if (!def) return '';
  if (['date', 'partialDate', 'monthYear'].includes(def.type)) return displayDate(v, session.language);
  if (def.type === 'identificationNumber') return normaliseIdentificationNumber(v,valueOf(session,'patient.identificationType'));
  if (def.options) {
    const render = (k) => {
      const text = label(def.options.find((o) => o.value === k)?.labels || [String(k), String(k)], session.language);
      return /^otherMed\.[^.]+\.unit$/.test(cid) && session.language === 'en' && Number(valueOf(session, cid.replace(/unit$/, 'quantity'))) === 1
        ? text.replace(/s$/, '')
        : text;
    };
    if (!Array.isArray(v)) return render(v);
    const choices = v.filter((k) => String(k).trim() && (cid !== 'referral.purposes' || k !== 'custom')).map(render);
    if (cid === 'mpox.symptoms' && session.language === 'th') {
      return choices.length < 2 ? choices.join('') : choices.slice(0, -1).join(' ') + ' และ' + choices.at(-1);
    }
    return choices.length < 2
      ? choices.join('')
      : choices.slice(0, -1).join(', ') + (session.language === 'th' ? ' และ ' : choices.length === 2 ? ' and ' : ', and ') + choices.at(-1);
  }
  return String(v);
}

export function recalculate(session, force = '') {
  const values = { ...session.values };
  const set = (id, value) => {
    if (force === id || (force === 'bpg' && (id.startsWith('syphilis.dose') || id === 'syphilis.duration')) || values[id]?.status !== 'override') {
      values[id] = { value: value === null ? '' : String(value), status: 'calculated' };
    }
  };
  if (session.template === 'referral' && values['document.title']?.status === 'default') {
    values['document.title'] = {
      value: conditionActive(['fieldEmpty', 'referral.purposes'], session) && conditionActive(['fieldEmpty', 'referral.customPurpose'], session)
        ? 'medicalSummary'
        : 'referralLetter',
      status: 'default',
    };
  }
  const age = calculateAge(
    valueOf(session, 'patient.dob'),
    (session.activeSections?.some((s) => ['examination', 'attendance'].includes(s)) ? valueOf(session, 'examination.date') : '') || valueOf(session, 'document.date')
  );
  if (age !== null || values['patient.age']?.status === 'calculated' || force === 'patient.age') set('patient.age', age);
  if (valueOf(session, 'syphilis.regimen') === 'Benzathine') {
    for (const n of [1, 2, 3]) set(`syphilis.dose${n}`, addCalendarDays(valueOf(session, 'syphilis.start'), (n - 1) * 7));
  }
  const regimen = valueOf(session, 'syphilis.regimen');
  if (regimen.startsWith?.('Doxycycline')) set('syphilis.duration', regimen === 'Doxycycline2Weeks' ? 14 : 28);
  set('leave.days', inclusiveDays(valueOf(session, 'leave.start'), valueOf(session, 'leave.end')));
  return { ...session, values };
}

export function fieldError(id, value, session) {
  const cid = canonicalFieldId(id);
  const def = definition(cid);
  if (!def) return 'Unsupported field';
  if (!value || (Array.isArray(value) && !value.length)) return '';
  const raw = String(value);
  if (['date', 'partialDate', 'monthYear'].includes(def.type)) {
    const d = parseClinicalDate(raw);
    if (!d) return 'Invalid date';
    if (def.type === 'date' && d.precision !== 'day' && cid !== 'patient.dob') return 'Enter a complete date (DD/MM/YYYY)';
    if (cid === 'patient.dob' && session.template === 'medication' && d.precision !== 'day') return 'Enter a complete date of birth (DD/MM/YYYY)';
    if (def.type === 'monthYear' && d.precision !== 'month') return 'Enter a month and year (MM/YYYY)';
    const reference = (session.activeSections?.some((s) => ['examination', 'attendance'].includes(s)) ? valueOf(session, 'examination.date') : '') || valueOf(session, 'document.date');
    if (cid === 'patient.dob' && d.precision === 'day' && exactDate(reference) && calculateAge(raw, reference) === null) return 'Date of birth must not be in the future';
  }
  if (cid === 'leave.end' && exactDate(valueOf(session, 'leave.start')) && exactDate(raw) && inclusiveDays(valueOf(session, 'leave.start'), raw) === null) {
    return 'Leave end date must be on or after the start date';
  }
  if (def.type === 'time' && !parseTime24(raw)) return 'Enter a valid 24-hour time';
  if (cid==='rpr.titer'&&!/^[1-9]\d*$/.test(raw))return 'Enter the numeric denominator for the RPR titer';
  if (def.type === 'integer' && !/^\d+$/.test(raw)) return 'Enter a whole number, zero or greater';
  if (!def.legacyText && ['number', 'percent'].includes(def.type) && (!/^\d+(\.\d+)?%?$/.test(raw) || Number(raw.replace('%', '')) < 0)) {
    return 'Enter a non-negative number';
  }
  if (!def.legacyText && def.type === 'percent' && Number(raw.replace('%', '')) > 100) return 'Percentage must not exceed 100';
  if (cid === 'patient.age' && Number(raw) > 150) return 'Review this age';
  if (def.type === 'identificationNumber') {
    const idType = valueOf(session, 'patient.identificationType') || 'unspecified';
    return validateIdentificationNumber(raw, idType);
  }
  if (def.type === 'napId' && !/^\d{5,20}$/.test(raw.replace(/-/g, ''))) return 'NAP-ID must contain 5–20 digits';
  if (def.options && !def.allowCustom) {
    const choices = Array.isArray(value) ? value : [value];
    if (choices.some((v) => !def.options.some((o) => o.value === v || o.labels.includes(v)))) return 'Choose a supported option';
  }
  return '';
}

export function visibleFields(doc, session = sessionOf(doc)) {
  const fields = [];
  const visit = (node, active = true) => {
    active = active && conditionActive(node.attrs?.condition, session) && !(node.attrs?.guard || []).some((id) => session.omitted.includes(canonicalFieldId(id)));
    if (!active) return;
    if (node.type === 'field' && !session.omitted.includes(canonicalFieldId(node.attrs.id))) fields.push(canonicalFieldId(node.attrs.id));
    for (const child of node.content || []) visit(child, active);
  };
  visit(doc);
  return fields;
}

export function fieldRequirements(doc, session = sessionOf(doc)) {
  const active = new Set(visibleFields(doc, session));
  const sections = new Set();
  walk(doc, (n) => { if (n.type === 'clinicalSection') sections.add(n.attrs.id); });
  const required = new Set(['document.date']);
  if (session.template !== 'freeform') {
    for (const id of ['patient.name', session.language === 'th' ? 'doctor.th' : 'doctor.en', ...(session.template !== 'referral' ? ['doctor.license'] : [])]) {
      required.add(id);
    }
  } else {
    required.add('document.title');
  }
  const need = (id) => required.add(id);
  if (sections.has('syphilis')) {
    need('syphilis.start');
    need('syphilis.regimen');
    if (valueOf(session, 'syphilis.regimen') === 'Benzathine') for (const n of [2, 3]) need(`syphilis.dose${n}`);
  }
  if (sections.has('mpox')) {
    for (const id of ['mpox.days', 'mpox.symptoms', 'mpox.risks']) need(id);
    for (const [id, other] of [['mpox.symptoms', 'mpox.symptomOther'], ['mpox.risks', 'mpox.riskOther']]) {
      if (valueOf(session, id).includes('other')) need(other);
    }
  }
  if (sections.has('leave')) { need('leave.start'); need('leave.end'); }
  for (const [section, id] of [['examination', 'examination.date'], ['attendance', 'examination.date'], ['syphilisTreatment', 'treatment.syphilisDate'], ['tbTreatment', 'treatment.tbDate']]) {
    if (sections.has(section)) need(id);
  }
  if (sections.has('hiv') && sections.has('pickup') && active.has('pickup.date')) need('pickup.date');
  if (sections.has('tpt')) need('tpt.status');
  walk(doc, (node) => {
    if (node.type === 'medicationRow') {
      const name = `${node.attrs.kind}.${node.attrs.id}.name`;
      need(name);
      if (node.attrs.kind === 'travel' && valueOf(session, name) === 'OTHER') need(`travel.${node.attrs.id}.other`);
    }
  });
  for (const id of active) {
    if (id.endsWith('.name') && /^(art|otherMed|travel)\./.test(id)) need(id);
    if (id.endsWith('.other') && id.startsWith('travel.') && valueOf(session, id.replace(/other$/, 'name')) === 'OTHER') need(id);
    if (id.endsWith('.other') && id.startsWith('tpt.') && active.has(id)) need(id);
  }
  if (valueOf(session, 'patient.salutation') === 'OTHER' && active.has('patient.salutationOther')) need('patient.salutationOther');
  if (valueOf(session, 'patient.nationality') === 'OTHER' && active.has('patient.nationalityOther')) need('patient.nationalityOther');
  if (valueOf(session, 'referral.purposes').includes('custom') && active.has('referral.purposes')) need('referral.customPurpose');
  for (const id of ['tb.siteOther', 'tbActive.siteOther', 'tbActive.phaseOther']) if (active.has(id)) need(id);
  if (session.template === 'medication') need('patient.dob');
  return { active, sections, required };
}

export function validateDocument(doc) {
  const session = sessionOf(doc);
  const errors = [];
  const { active, sections, required } = fieldRequirements(doc, session);
  const add = (id, message) => errors.push({ id, message, label: label(definition(id)?.labels || [id, id], 'en') });
  if (sections.has('mpox')) {
    if (valueOf(session, 'mpox.days') !== '' && Number(valueOf(session, 'mpox.days')) <= 0) add('mpox.days', 'Enter a symptom duration greater than zero');
    const risks = valueOf(session, 'mpox.risks');
    if (Array.isArray(risks) && risks.includes('noneKnown') && risks.length > 1) add('mpox.risks', 'No known risk cannot be combined with other risk factors');
  }
  if (sections.has('leave') && valueOf(session, 'leave.start') && valueOf(session, 'leave.end') && inclusiveDays(valueOf(session, 'leave.start'), valueOf(session, 'leave.end')) === null) {
    add('leave.end', 'Leave end date must be on or after the start date');
  }
  if (session.template === 'medication' && ![...active].some((id) => /^travel\.[^.]+\.name$/.test(id) && valueOf(session, id))) {
    add('travel.name', 'At least one named medication is required for a travel certificate');
  }
  for (const id of new Set([...active, ...required])) {
    const v = valueOf(session, id);
    if (required.has(id) && (!v || (Array.isArray(v) && !v.length) || session.omitted.includes(id) || (!active.has(id) && !session.converted?.includes(id)))) {
      add(id, 'Required information is missing');
    } else {
      const error = fieldError(id, v, session);
      if (error) add(id, error);
    }
  }
  if (session.template === 'freeform') {
    const meaningful = (node) => {
      if (node.type === 'insertionPoint' || node.attrs?.hidden || !conditionActive(node.attrs?.condition, session) || !conditionActive(node.attrs?.printCondition, session) || (node.attrs?.guard || []).some((id) => session.omitted.includes(canonicalFieldId(id)) || !valueOf(session, id))) return false;
      if (node.type === 'picture' || node.type === 'table') return node.type === 'table' || !!node.attrs.src;
      if (node.type === 'text') return !!node.text.replace(/[\u200B\uFEFF\uFFFC]/g, '').trim();
      if (node.type === 'field') return !!String(displayValue(session, node.attrs.id)).trim();
      return (node.content || []).some(meaningful);
    };
    let body = false;
    walk(doc, (node) => { if (node.type === 'bodyText' && meaningful(node)) body = true; });
    if (!body) add('document.body', 'Enter the letter body');
  }
  return errors;
}

// Hydrates field nodes WITHOUT inserting zero-width spaces (\u200B).
// Empty fields simply have empty content [] and render placeholder labels via CSS ::before.
export function hydrate(doc) {
  const out = structuredClone(doc);
  const session = sessionOf(out);
  const clean = (node) => {
    if (node.type === 'field') {
      if (node.attrs.id === 'oi.details') {
        const existing = (node.content || []).filter((n) => n.type === 'text' || n.type === 'hardBreak').map((n) => n.type === 'hardBreak' ? { type: 'hardBreak' } : { ...n });
        if (existing.some((n) => n.type === 'hardBreak' || n.text?.replace(/[\u200B\uFEFF\uFFFC]/g, '').trim())) return existing;
        const marks = node.content?.[0]?.type === 'text' ? node.content[0].marks : undefined;
        return (displayValue(session, 'oi.details') || OI_DEFAULT).trim().split('\n').flatMap((line, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(line ? [{ type: 'text', text: line, ...(marks ? { marks } : {}) }] : [])]);
      }
      const cid = canonicalFieldId(node.attrs.id);
      node.attrs = { occurrence: newId(), ...node.attrs, id: cid };
      const text = displayValue(session, cid);
      const current = (node.content || []).map((n) => (n.type === 'hardBreak' ? '\n' : n.text || '')).join('').replace(/[\u200B\uFEFF\uFFFC]/g, '');
      if (current !== text || (node.content || []).some((n) => n.type === 'text' && n.text.includes('\u200B'))) {
        const marks = node.content?.[0]?.marks;
        node.content = text
          ? text.split('\n').flatMap((line, i) => [
              ...(i ? [{ type: 'hardBreak' }] : []),
              ...(line ? [{ type: 'text', text: line, ...(marks ? { marks } : {}) }] : []),
            ])
          : [];
      }
    } else if (node.type === 'text') {
      if (node.text === '\u200B' && node.marks?.some(mark=>mark.type==='templateText')) node.text = '';
    } else if (node.content) {
      node.content = node.content.map(clean).flat().filter((n) => n && !(n.type === 'text' && !n.text));
    }
    return node;
  };
  return clean(out);
}

function unchangedTemplateText(text, attrs) {
  if(attrs.idTypeSource&&definition('patient.identificationType').options.some(({value})=>
    text===identificationLabel(value,'th')+' '||text===identificationLabel(value,'en')+': '))return true;
  return !text || text === '\u200B' || [
    attrs.th, attrs.en, attrs.summaryTh, attrs.summaryEn, attrs.historyTh, attrs.historyEn,
    attrs.examTh, attrs.withoutTitleEn, attrs.partialTh, attrs.partialEn, attrs.singularEn,
  ].includes(text);
}

export const emptyProse = (node) => ['paragraph', 'phrase'].includes(node.type) && (node.content || []).every(emptyProse);

export function hasManualContent(node) {
  if (node.type === 'field') return false;
  if (emptyProse(node)) return !node.attrs?.role;
  if (node.type === 'hardBreak' || node.type === 'pageBreak' || node.type === 'table' || (node.type === 'picture' && node.attrs.src)) return true;
  const children = node.type === 'text' ? [node] : node.content || [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.type !== 'text') { if (hasManualContent(child)) return true; continue; }
    const mark = child.marks?.find((m) => m.type === 'templateText');
    let text = child.text;
    while (mark && children[i + 1]?.type === 'text' && JSON.stringify(children[i + 1].marks?.find((m) => m.type === 'templateText')?.attrs) === JSON.stringify(mark.attrs)) {
      text += children[++i].text;
    }
    if (text.replace(/[\u200B\uFEFF\uFFFC]/g, '').trim() && (!mark || !unchangedTemplateText(text, mark.attrs))) return true;
  }
  return false;
}

export function printableField(id,session) {
  const value=valueOf(session,id);
  return !session.omitted.includes(id)&&(!session.availableFields||session.availableFields.includes(id)||session.converted?.includes(id))
    &&Boolean(Array.isArray(value)?value.length:String(value).trim());
}

export function printableNode(node,session) {
  const guards=node.attrs?.guard||[];
  return !node.attrs?.hidden&&conditionActive(node.attrs?.condition,session)&&conditionActive(node.attrs?.printCondition,session)
    &&guards.every(id=>!session.omitted.includes(id))&&(guards.every(id=>printableField(id,session))||hasManualContent(node));
}

export function templateProse(text, attrs, session) {
  if (!unchangedTemplateText(text, attrs)) return text;
  if (attrs.idTypeSource) {
    return identificationLabel(valueOf(session, 'patient.identificationType') || 'unspecified', session.language)
      + (session.language === 'en' ? ': ' : ' ');
  }
  if (attrs.doctorId && session.language === 'en' && /^(dr\.?|doctor|prof\.?|professor)\s/i.test(valueOf(session, attrs.doctorId))) return attrs.withoutTitleEn;
  if (attrs.examTh && session.language === 'th' && conditionActive(['documentedExamination'], session)) return attrs.examTh;
  if (attrs.historyEn && conditionActive(['treatmentHistory'], session)) return attrs[session.language === 'th' ? 'historyTh' : 'historyEn'];
  if (attrs.countId && session.language === 'en' && Number(valueOf(session, attrs.countId)) === 1) return attrs.singularEn;
  const date = attrs.dateId && parseClinicalDate(valueOf(session, attrs.dateId));
  if (date && date.precision !== 'day') return attrs[session.language === 'th' ? 'partialTh' : 'partialEn'] || attrs[session.language];
  const summary = typeof attrs.summaryEn === 'string' && conditionActive(['fieldEmpty', 'referral.purposes'], session) && conditionActive(['fieldEmpty', 'referral.customPurpose'], session);
  return attrs[summary ? (session.language === 'th' ? 'summaryTh' : 'summaryEn') : session.language] || '';
}

export function formatFieldInput(id, raw, session = null) {
  const cid = canonicalFieldId(id);
  const type = definition(cid)?.type;
  const text = String(raw).replace(/[\u200B\uFEFF\uFFFC]/g, '');
  if ((type === 'date' || type === 'partialDate') && (/^\d{5,8}$/.test(text) || /^\d{0,2}\/\d{0,2}\/\d{0,4}$/.test(text))) {
    return formatDateInputValue(text);
  }
  if (type === 'monthYear' && /^\d{1,2}\/?\d{0,4}$/.test(text) && text.replace(/\D/g, '').length >= 3) {
    return formatMonthYearInputValue(text);
  }
  if (type === 'napId' && /^[\d -]*$/.test(text)) {
    const digits = text.replace(/\D/g, '');
    return digits.length > 4 && digits.length <= 20 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : text;
  }
  if (type === 'identificationNumber' && session && valueOf(session, 'patient.identificationType') === 'thaiNationalId' && /^[\d -]*$/.test(text)) {
    const digits = text.replace(/\D/g, '');
    if (digits.length > 13) return text;
    return [digits.slice(0, 1), digits.slice(1, 5), digits.slice(5, 10), digits.slice(10, 12), digits.slice(12, 13)].filter(Boolean).join('-');
  }
  return text;
}

export function inputFitsField(id, value, session=null) {
  const def = definition(id);
  const text = String(value).replace(/[\u200B\uFEFF\uFFFC]/g, '');
  if(def?.type==='identificationNumber'&&valueOf(session,'patient.identificationType')==='thaiNationalId')return text.length<=17&&text.replace(/\D/g,'').length<=13;
  return !def?.maxLength || (text.length <= def.maxLength && text.replace(/\D/g, '').length <= def.maxDigits);
}
