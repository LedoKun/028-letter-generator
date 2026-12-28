import { label } from './fields.mjs';
import { today, parseClinicalDate } from './dates.mjs';

export const FINANCIAL = [
  'ทั้งนี้ ขอความอนุเคราะห์พิจารณาให้ความช่วยเหลือผู้ป่วยด้านค่าใช้จ่ายในการรักษาหรือด้านสังคมสงเคราะห์ตามความเหมาะสม',
  'Where appropriate, we also kindly request that your team consider any available financial assistance or social welfare support for this patient.',
];

export const CONTACT = [
  'หากท่านต้องการข้อมูลเพิ่มเติม กรุณาติดต่อศูนย์บริการสาธารณสุข 28 กรุงธนบุรี',
  'Please contact Public Health Center 28 Krung Thon Buri should you require any further information.',
];

export const OI_DEFAULT = 'TMP/SMX 80/400 mg';

export const TEMPLATE_PRESETS = {
  hcv: { id: 'hcv', name: 'HCV Referral Letter', template: 'referral', purposes: ['hcvCareTreatment'], sections: ['hcvActive', 'financial'] },
};

export const REFERRAL_POINTS = {
  clinical: ['hiv', 'syphilis', 'mpox', 'hbv', 'hcvActive', 'syphilisHistory', 'hcvHistory', 'tbHistory', 'tptCompleted', 'tptOngoing', 'tpt', 'otherHistory', 'tbActive', 'crag', 'cmvr', 'rpr', 'labResults'],
  medications: ['otherMedications'],
  closing: ['admission', 'financial', 'physician'],
  enclosures: ['lab', 'attachments'],
};

export const referralPoint = (id) => Object.entries(REFERRAL_POINTS).find(([, ids]) => ids.includes(id))?.[0] || 'details';

export function sectionDefaults(id, language = 'th') {
  const date = parseClinicalDate(today()).iso;
  return id === 'hiv' || id === 'pickup'
    ? { 'pickup.date': date, 'pickup.days': '60' }
    : id === 'syphilis'
      ? { 'syphilis.start': date, 'syphilis.regimen': 'Benzathine' }
      : id === 'examination'
        ? { 'examination.date': date }
        : id === 'lab'
          ? { 'attachments.lab': label(['ผลตรวจทางห้องปฏิบัติการล่าสุด', 'Latest laboratory results'], language) }
          : {};
}

export function writer(language) {
  const T = (th, en, extra = {}) => {
    const text = label([th, en], language);
    if (!text) return null;
    return { type: 'text', text, marks: [{ type: 'templateText', attrs: { th, en, ...extra } }] };
  };
  const R = (th, en, summaryTh, summaryEn) => {
    const text = label([th, en], language);
    return { type: 'text', text, marks: [{ type: 'templateText', attrs: { th, en, summaryTh, summaryEn } }] };
  };
  const M = (th, en, historyTh, historyEn, examTh = null) => {
    const text = label([th, en], language);
    return { type: 'text', text, marks: [{ type: 'templateText', attrs: { th, en, historyTh, historyEn, examTh } }] };
  };
  const D = (id, th, en, partialTh, partialEn) => {
    const text = label([th, en], language);
    return { type: 'text', text, marks: [{ type: 'templateText', attrs: { th, en, dateId: id, partialTh, partialEn } }] };
  };
  const Q = (id, th, singularEn, en) => {
    const text = label([th, en], language);
    return { type: 'text', text, marks: [{ type: 'templateText', attrs: { th, en, countId: id, singularEn } }] };
  };
  const B = (th, en, extra = {}) => {
    const node = T(th, en, extra);
    if (node) node.marks.push({ type: 'bold' });
    return node;
  };
  const F = (id) => ({ type: 'field', attrs: { id }, content: [] });
  const P = (content, attrs = {}) => ({ type: 'paragraph', attrs, content: content.filter(Boolean) });
  const G = (id, content, condition = null, printCondition = null, suffix = null) => {
    const items = content.filter(Boolean);
    const attrs = { guard: Array.isArray(id) ? id : [id], condition, printCondition };
    if (suffix && (suffix.th || suffix.en)) items.push({
      type: 'localizedSuffix', attrs: { ...suffix, value: suffix[language] || '' },
    });
    return { type: 'phrase', attrs, content: items };
  };
  const line = (id, th, en, suffixTh = '', suffixEn = '', condition = null, printCondition = null) =>
    P([G(id, [B(th, en), F(id)], condition, printCondition, suffixTh || suffixEn ? { th: suffixTh, en: suffixEn } : null)]);
  const dateLine = (id, th, en, partialTh, partialEn) => {
    const prefix = D(id, th, en, partialTh, partialEn);
    prefix.marks.push({ type: 'bold' });
    return P([G(id, [prefix, F(id)], null, null, { th: '', en: '.' })]);
  };
  const H = (th, en) => ({ type: 'heading', attrs: { level: 2, spacingBefore: 8 }, content: [T(th, en)].filter(Boolean) });
  return { T, R, M, D, Q, B, F, P, G, line, dateLine, H };
}

export const insertionPoint = (id, hint, kind = 'blocks', section = null, allowed = null) => ({
  type: 'insertionPoint',
  attrs: { id, hint, kind, section, allowed },
});

const emptyParagraph = () => ({ type: 'paragraph', content: [] });

function bullets(content, type = 'bulletList') {
  const output = [];
  let list;
  for (const node of content) {
    if (node.type === 'paragraph') {
      if (!list) { list = { type, content: [] }; output.push(list); }
      const phrase = node.content?.length === 1 && node.content[0].type === 'phrase' ? node.content[0] : null;
      list.content.push({
        type: 'listItem',
        attrs: { condition: node.attrs?.condition || phrase?.attrs.condition || null, guard: node.attrs?.guard || phrase?.attrs.guard || [] },
        content: [node],
      });
    } else {
      output.push(node);
      list = null;
    }
  }
  return output;
}

const names = {
  hiv: ['Retroviral Infection', 'Retroviral Infection'],
  syphilis: ['Active Syphilis', 'Active Syphilis'],
  mpox: ['Suspected Mpox', 'Suspected Mpox'],
  hbv: ['HBV Co-infection', 'HBV Co-infection'],
  hcvActive: ['HCV Co-infection', 'HCV Co-infection'],
  syphilisHistory: ['Treated Syphilis', 'Treated Syphilis'],
  hcvHistory: ['Treated HCV', 'Treated HCV'],
  tbHistory: ['Treated TB', 'Treated TB'],
  tptCompleted: ['Tuberculosis Preventive Treatment (TPT)', 'Tuberculosis Preventive Treatment (TPT)'],
  tptOngoing: ['Tuberculosis Preventive Treatment (TPT)', 'Tuberculosis Preventive Treatment (TPT)'],
  tpt: ['Tuberculosis Preventive Treatment (TPT)', 'Tuberculosis Preventive Treatment (TPT)'],
  otherHistory: ['Other Medical History', 'Other Medical History'],
  art: ['สูตรยา ART ปัจจุบัน', 'Current ART regimen'],
  oi: ['ยาป้องกันการติดเชื้อฉวยโอกาส (OI prophylaxis)', 'Opportunistic infection prophylaxis'],
  pickup: ['การรับยาครั้งล่าสุดและจำนวนวันที่ยาครอบคลุม', 'Last Medication Pick-up / Supply'],
  otherMedications: ['รายการยาอื่น ๆ', 'Other Medications'],
  admission: ['ขอพิจารณารับไว้รักษาในโรงพยาบาล', 'Hospital Admission Request'],
  lab: ['ผลตรวจทางห้องปฏิบัติการล่าสุด', 'Latest Laboratory Results'],
  attachments: ['เอกสารแนบอื่น', 'Other Attachments'],
  financial: ['ข้อความขอคำแนะนำด้านความช่วยเหลือค่าใช้จ่าย', 'Include Financial Assistance Request'],
  examination: ['การตรวจวินิจฉัย', 'Clinical Examination and Diagnosis'],
  leave: ['ความเห็นแพทย์และการหยุดพักรักษาตัว', 'Fitness for Work / Leave Advised'],
  syphilisTreatment: ['ประวัติการรักษาโรคซิฟิลิส', 'Syphilis Treatment History'],
  tbTreatment: ['ประวัติการรักษาโรควัณโรค', 'Tuberculosis (TB) Treatment History'],
  comments: ['ความเห็นเพิ่มเติมของแพทย์', 'Other Comments'],
  travelMedications: ['รายการยาสำหรับการเดินทาง', 'Travel Medications'],
  attendance: ['รับรองการมารับการตรวจรักษา', 'Attendance Confirmation'],
  tbActive: ['TB — on treatment', 'TB — on treatment'],
  crag: ['Positive serum cryptococcal antigen (CrAg)', 'Positive serum cryptococcal antigen (CrAg)'],
  cmvr: ['Suspected cytomegalovirus retinitis (CMVR)', 'Suspected cytomegalovirus retinitis (CMVR)'],
  rpr: ['ผลตรวจซิฟิลิส (RPR)', 'Syphilis serology (RPR)'],
  labResults: ['ผลตรวจทางห้องปฏิบัติการอื่น ๆ', 'Additional laboratory results'],
};

const originalIdBySection = {
  hiv: ['includeRetroviral'], syphilis: ['includeSyphilisActive'], mpox: ['includeSuspectedMpox'], hbv: ['includeHBV'],
  hcvActive: ['includeHCVActive'], syphilisHistory: ['includeTreatedSyphilis'], hcvHistory: ['includeTreatedHCV'],
  tbHistory: ['includeTreatedTB'], tptCompleted: ['includeCompletedTPT'], tptOngoing: ['includeOngoingTPT'],
  otherHistory: ['includeOtherHistory'], oi: ['includeTmxSmp'], pickup: ['includeLastMedicinePickup'],
  admission: ['includeReferralForAdmission'], lab: ['attachmentLabResults'], attachments: ['attachmentOther'],
  examination: ['includeConsultationDiagnosis'], leave: ['includeAdvisedRest'],
  syphilisTreatment: ['includeSyphilisTreatment'], tbTreatment: ['includeTBTreatment'],
  comments: ['includeDoctorComment'], travelMedications: ['includeMedications'],
};

export const SECTIONS = Object.fromEntries(Object.entries(names).map(([id, labels]) => [id, {
  id,
  labels,
  allowsFreeFormContent: true,
  originalIds: originalIdBySection[id] || [],
  documents: ['examination', 'leave', 'syphilisTreatment', 'tbTreatment', 'comments', 'attendance'].includes(id)
    ? ['medical']
    : id === 'travelMedications'
      ? ['medication']
      : ['financial', 'admission', 'attachments', 'lab', 'tbActive', 'crag', 'cmvr', 'rpr', 'labResults'].includes(id)
        ? ['referral', 'freeform']
        : ['referral'],
  disease: ['hiv', 'syphilis', 'mpox', 'hbv', 'hcvActive', 'syphilisHistory', 'hcvHistory', 'tbHistory', 'tptCompleted', 'tptOngoing', 'otherHistory', 'tbActive', 'crag', 'cmvr', 'tpt'].includes(id),
  legacy: ['tptCompleted', 'tptOngoing', 'pickup'].includes(id),
  closing: ['admission', 'financial', 'attachments', 'lab'].includes(id),
}]));

function cd4Lines(writerObj) {
  const { B, F, P, G, T, D } = writerObj;
  const measured = () => D('hiv.initialCD4Date', ' ตรวจเมื่อวันที่ ', ', measured on ', ' ตรวจเมื่อ ', ', measured in ');
  const measuredPct = () => D('hiv.initialCD4PercentDate', ' ตรวจเมื่อวันที่ ', ', measured on ', ' ตรวจเมื่อ ', ', measured in ');
  const latestMeasured = () => D('hiv.latestCD4Date', ' ตรวจเมื่อวันที่ ', ', measured on ', ' ตรวจเมื่อ ', ', measured in ');
  const latestMeasuredPct = () => D('hiv.latestCD4PercentDate', ' ตรวจเมื่อวันที่ ', ', measured on ', ' ตรวจเมื่อ ', ', measured in ');
  return [
    P([
      G('hiv.initialCD4', [
        B('ผลตรวจ CD4 ครั้งแรกที่ศูนย์ฯ ', 'First documented CD4 at our clinic: '),
        F('hiv.initialCD4'),
        G('hiv.initialCD4Unit', [T(' ', ' '), F('hiv.initialCD4Unit')], ['notEmpty','hiv.initialCD4Unit']),
        G([], [T(' cells/mm³', ' cells/mm³')], ['manualWithoutUnit','hiv.initialCD4','hiv.initialCD4Unit']),
        G('hiv.initialCD4Percent', [T(' (', ' ('), F('hiv.initialCD4Percent'), T('%)', '%)')], ['cd4SameDate']),
        G('hiv.initialCD4Date', [measured(), F('hiv.initialCD4Date')]),
      ]),
    ]),
    P([
      G('hiv.initialCD4Percent', [
        B('ร้อยละ CD4 ครั้งแรกที่ศูนย์ฯ ', 'CD4 percentage: '),
        F('hiv.initialCD4Percent'),
        T('%', '%'),
        G('hiv.initialCD4PercentDate', [measuredPct(), F('hiv.initialCD4PercentDate')]),
      ]),
    ], { condition: ['cd4SeparatePercentDate'] }),
    P([
      G('hiv.initialCD4Percent', [
        B('ร้อยละ CD4 ครั้งแรกที่ศูนย์ฯ ', 'First documented CD4 percentage at our clinic: '),
        F('hiv.initialCD4Percent'),
        T('%', '%'),
        G('hiv.initialCD4PercentDate', [measuredPct(), F('hiv.initialCD4PercentDate')]),
      ]),
    ], { condition: ['percentOnly'] }),
    P([
      G('hiv.latestCD4', [
        B('ผล CD4 ล่าสุด ', 'Latest CD4: '),
        F('hiv.latestCD4'),
        G('hiv.latestCD4Unit', [T(' ', ' '), F('hiv.latestCD4Unit')], ['notEmpty','hiv.latestCD4Unit']),
        G([], [T(' cells/mm³', ' cells/mm³')], ['manualWithoutUnit','hiv.latestCD4','hiv.latestCD4Unit']),
        G('hiv.latestCD4Percent', [T(' (', ' ('), F('hiv.latestCD4Percent'), T('%)', '%)')], ['latestCd4SameDate']),
        G('hiv.latestCD4Date', [latestMeasured(), F('hiv.latestCD4Date')]),
      ]),
    ]),
    P([
      G('hiv.latestCD4Percent', [
        B('ร้อยละ CD4 ล่าสุด ', 'Latest CD4 percentage: '),
        F('hiv.latestCD4Percent'),
        T('%', '%'),
        G('hiv.latestCD4PercentDate', [latestMeasuredPct(), F('hiv.latestCD4PercentDate')]),
      ]),
    ], { condition: ['latestCd4SeparatePercentDate'] }),
  ];
}

export function buildSection(id, language) {
  const w = writer(language);
  const { T, D, Q, B, F, P, G, line, dateLine, H } = w;
  const content = [];
  const heading = () => content.push(H(...SECTIONS[id].labels));

  if (id === 'hiv') {
    content.push(
      line('hiv.napId', 'NAP-ID D4-', 'NAP-ID: D4-'),
      dateLine('hiv.diagnosed', 'ได้รับการวินิจฉัยครั้งแรกเมื่อวันที่ ', 'The diagnosis was first established on ', 'วินิจฉัยครั้งแรกเมื่อ ', 'Initial diagnosis recorded in '),
      dateLine('hiv.artStart', 'เริ่ม ART เมื่อวันที่ ', 'ART was initiated on ', 'เริ่ม ART เมื่อ ', 'ART commenced in '),
      ...cd4Lines(w),
      line('hiv.adherence', 'ART adherence ', 'The patient reported ART adherence of ', '', '.'),
      P([
        G('hiv.latestVL', [
          T('ผลตรวจ HIV viral load ', 'The latest HIV viral load was '),
          F('hiv.latestVL'),
          G('hiv.latestVLUnit', [T(' ', ' '), F('hiv.latestVLUnit')], ['notEmpty','hiv.latestVLUnit']),
          G([], [T(' copies/mL', ' copies/mL')], ['manualWithoutUnit','hiv.latestVL','hiv.latestVLUnit']),
          G('hiv.latestVLDate', [D('hiv.latestVLDate', ' ตรวจเมื่อวันที่ ', ', measured on ', ' ตรวจเมื่อ ', ', measured in '), F('hiv.latestVLDate')]),
        ], null, null, { th: '', en: '.' }),
      ]),
      buildSection('art', language),
      insertionPoint('hiv.optional', 'Add OI prophylaxis', 'section', 'hiv', ['oi'])
    );
  } else if (id === 'syphilis') {
    const startLine = dateLine('syphilis.start', 'เริ่มการรักษาโรคซิฟิลิสเมื่อวันที่ ', 'Treatment for syphilis commenced on ', 'เริ่มการรักษาเมื่อ ', 'Treatment commenced in ');
    const regimenLine = line('syphilis.regimen', 'ได้รับการรักษาด้วย ', 'The prescribed treatment regimen is ', '', '.');
    content.push(
      P([G('syphilis.regimen', [
        B('ผู้ป่วยมีกำหนดรับการรักษาด้วย ', 'The patient is scheduled to receive '),
        F('syphilis.regimen'),
        T(' ดังนี้', ' on the following dates:'),
      ], ['equals', 'syphilis.regimen', 'Benzathine'])]),
      { ...startLine, attrs: { ...startLine.attrs, condition: ['notEquals', 'syphilis.regimen', 'Benzathine'] } },
      { ...regimenLine, attrs: { ...regimenLine.attrs, condition: ['notEquals', 'syphilis.regimen', 'Benzathine'] } }
    );
    // The first scheduled dose is the treatment start date so schedule recalculation stays editable.
    const schedule = [1, 2, 3].map((n) => line(n === 1 ? 'syphilis.start' : `syphilis.dose${n}`, `เข็มที่ ${n} วันที่ `, `Dose ${n}: `));
    for (const dose of schedule) content.push({ ...dose, attrs: { ...dose.attrs, condition: ['equals', 'syphilis.regimen', 'Benzathine'] } });
    content.push(buildSection('rpr', language));
  } else if (id === 'rpr') {
    content.push(
      P([
        G('rpr.result', [
          B('RPR ', 'RPR: '),
          F('rpr.result'),
          G('rpr.titer', [T(' (1:', ' (1:'), F('rpr.titer'), T(')', ')')], ['notContains', 'rpr.result', '1:']),
          G('rpr.date', [T(' (', ' ('), F('rpr.date'), T(')', ')')]),
        ]),
      ])
    );
  } else if (id === 'labResults') {
    for (const [key, lbl] of [
      ['creatinine', 'Creatinine'], ['egfr', 'eGFR'], ['phosphate', 'Phosphate'],
      ['tpha', 'TPHA'], ['alt', 'ALT'], ['hbsag', 'HBsAg'],
      ['antiHbs', 'Anti-HBs'], ['antiHcv', 'Anti-HCV'], ['hcvAg', 'HCV Ag'],
    ]) {
      const hasUnit = ['creatinine', 'egfr', 'phosphate', 'alt'].includes(key);
      content.push(P([
        G(`lab.${key}`, [
          B(`${lbl} `, `${lbl}: `),
          F(`lab.${key}`),
          ...(hasUnit ? [G(`lab.${key}Unit`, [T(' ', ' '), F(`lab.${key}Unit`)])] : []),
          G(`lab.${key}Date`, [T(' (', ' ('), F(`lab.${key}Date`), T(')', ')')]),
        ]),
      ]));
    }
  } else if (id === 'mpox') {
    content.push(
      P([G('mpox.days', [T('ผู้ป่วยเริ่มมีอาการมาแล้ว ', 'Symptoms began '), F('mpox.days'), Q('mpox.days', ' วัน', ' day ago.', ' days ago.')])]),
      line('mpox.symptoms', 'อาการสำคัญ ได้แก่ ', 'Presenting symptoms include ', '', '.'),
      line('mpox.symptomOther', 'อาการอื่น ๆ ', 'Other symptoms: ', '', '', ['contains', 'mpox.symptoms', 'other']),
      P([G('mpox.risks', [{ type: 'phrase', attrs: { condition: ['notContains', 'mpox.risks', 'noneKnown'] }, content: [T('ผู้ป่วยให้ประวัติว่า ', 'The patient reported ')].filter(Boolean) }, F('mpox.risks')], null, null, { th: '', en: '.' })]),
      line('mpox.riskOther', 'ประวัติความเสี่ยงอื่น ๆ ', 'Other risk factors: ', '', '', ['contains', 'mpox.risks', 'other'])
    );
  } else if (id === 'tbActive') {
    content.push(
      line('tbActive.sites', 'ตำแหน่งของวัณโรค ', 'Disease site(s): '),
      line('tbActive.siteOther', 'ตำแหน่งวัณโรคอื่น ', 'Other disease site(s): ', '', '', ['contains', 'tbActive.sites', 'Other'])
    );
    for (const [name, th, en] of [
      ['diagnosisDate', 'วันที่วินิจฉัยวัณโรค ', 'TB diagnosis date: '],
      ['specimen', 'ชนิดสิ่งส่งตรวจและตำแหน่งที่เก็บ ', 'Specimen and collection site: '],
      ['afb', 'ผลตรวจเสมหะ AFB และวันที่ตรวจ ', 'Sputum AFB smear (date and result): '],
      ['xpert', 'ผลตรวจ Xpert MTB/RIF หรือ Ultra (GeneXpert) และวันที่ตรวจ ', 'Xpert MTB/RIF or Ultra (GeneXpert; date and result): '],
      ['culture', 'ผลเพาะเชื้อวัณโรคและวันที่ตรวจ ', 'Mycobacterial culture (date and result): '],
      ['dst', 'ผลทดสอบความไวต่อยา (C/S, DST) และวันที่ตรวจ ', 'Drug susceptibility (C/S, DST; date and result): '],
      ['lpa', 'ผลตรวจ Line probe assay (LPA) และวันที่ตรวจ ', 'Line probe assay (LPA; date and result): '],
      ['resistance', 'ข้อมูลการดื้อยาวัณโรค ', 'Drug-resistance profile: '],
      ['treatmentStart', 'วันที่เริ่มรักษาวัณโรค ', 'TB treatment started: '],
      ['regimen', 'สูตรยาวัณโรคปัจจุบัน ขนาดยา และความถี่ ', 'Current TB regimen, doses and frequency: '],
      ['regimenStart', 'วันที่เริ่มสูตรยาปัจจุบัน ', 'Current regimen started: '],
      ['phase', 'ระยะการรักษาปัจจุบัน ', 'Current treatment phase: '],
    ]) content.push(line('tbActive.' + name, th, en));
    content.push(line('tbActive.phaseOther', 'ระยะการรักษาอื่น ', 'Other treatment phase or stage: ', '', '', ['equals', 'tbActive.phase', 'other']));
    for (const [name, th, en] of [
      ['weight', 'น้ำหนักปัจจุบัน (กิโลกรัม) ', 'Current weight (kg): '],
      ['imaging', 'ภาพถ่ายรังสีทรวงอกและผลตรวจเพิ่มเติม ', 'Chest imaging and other investigations: '],
      ['response', 'การตอบสนองต่อการรักษาและผลตรวจเสมหะหรือเพาะเชื้อติดตาม ', 'Clinical response and follow-up smear / culture: '],
      ['adherence', 'ความสม่ำเสมอในการรับยาและช่วงที่ขาดยา ', 'Adherence and treatment interruptions: '],
      ['adverseEffects', 'อาการไม่พึงประสงค์และการปรับเปลี่ยนการรักษา ', 'Adverse effects and treatment changes: '],
      ['followUp', 'แผนการติดตามและส่งต่อการดูแลรักษา ', 'Follow-up and transfer-of-care plan: '],
      ['nextReview', 'วันที่นัดติดตามครั้งถัดไป ', 'Next review date: '],
    ]) content.push(line('tbActive.' + name, th, en));
  } else if (id === 'crag') {
    content.push(line('crag.date', 'วันที่ผลตรวจ serum CrAg เป็นบวก ', 'Positive serum CrAg test date: '));
  } else if (id === 'cmvr') {
    content.push(
      line('cmvr.date', 'วันที่ตรวจด้วยกล้องถ่ายภาพจอประสาทตา ', 'Fundus camera examination date: '),
      line('cmvr.fundus', 'ผลตรวจจากภาพถ่ายจอประสาทตา ', 'Fundus camera examination findings: ')
    );
  } else if (['hbv', 'hcvActive', 'syphilisHistory'].includes(id)) {
    // Diagnosis-only entries keep the bold heading without detail bullets.
  } else if (id === 'hcvHistory') {
    content.push(
      line('hcv.regimen', 'เคยได้รับการรักษาด้วยสูตรยา ', 'The patient was treated with ', '', '.'),
      dateLine('hcv.completed', 'รักษา HCV ครบเมื่อวันที่ ', 'HCV treatment was completed on ', 'รักษา HCV ครบเมื่อ ', 'HCV treatment completed in ')
    );
  } else if (id === 'tbHistory') {
    content.push(
      line('tb.sites', 'ตำแหน่งของโรค ', 'Disease site: '),
      line('tb.siteOther', 'ตำแหน่งอื่น ', 'Other site: ', '', '', ['contains', 'tb.sites', 'Other']),
      line('tb.regimen', 'เคยได้รับการรักษาด้วยสูตรยา ', 'The patient was treated with ', '', '.'),
      dateLine('tb.completed', 'รักษาวัณโรคครบตามแผนเมื่อวันที่ ', 'Tuberculosis treatment was completed on ', 'รักษาวัณโรคครบตามแผนเมื่อ ', 'Tuberculosis treatment completed in ')
    );
  } else if (id === 'tpt') {
    content.push(
      P([G('tpt.status', [F('tpt.status')], ['notEquals', 'tpt.status', 'unspecified'])]),
      line('tpt.regimen', 'ผู้ป่วยได้รับ TPT สูตร ', 'The tuberculosis preventive treatment regimen is ', '', '.', null, ['notEquals', 'tpt.regimen', 'Other']),
      line('tpt.other', 'ผู้ป่วยได้รับ TPT สูตร ', 'The tuberculosis preventive treatment regimen is ', '', '.', ['equals', 'tpt.regimen', 'Other']),
      line('tpt.start', 'เริ่ม TPT เมื่อเดือน ', 'Tuberculosis preventive treatment was started in ', '', '.')
    );
  } else if (id === 'tptCompleted' || id === 'tptOngoing') {
    const prefix = id === 'tptCompleted' ? 'completed' : 'ongoing';
    content.push(
      P([T(...(id === 'tptCompleted' ? ['ได้รับยาครบตามแผนการรักษา', 'Treatment completed'] : ['อยู่ระหว่างได้รับ TPT', 'Treatment ongoing']))]),
      line(`tpt.${prefix}.regimen`, 'ผู้ป่วยได้รับ TPT สูตร ', 'The tuberculosis preventive treatment regimen is ', '', '.', null, ['notEquals', `tpt.${prefix}.regimen`, 'Other']),
      line(`tpt.${prefix}.other`, 'ผู้ป่วยได้รับ TPT สูตร ', 'The tuberculosis preventive treatment regimen is ', '', '.', ['equals', `tpt.${prefix}.regimen`, 'Other']),
      line(`tpt.${prefix}.start`, 'เริ่ม TPT เมื่อเดือน ', 'Tuberculosis preventive treatment was started in ', '', '.')
    );
  } else if (id === 'otherHistory') {
    content.push(P([G('history.other', [F('history.other')])]));
  } else if (id === 'oi') {
    content.push({
      type: 'bulletList',
      content: [{
        type: 'listItem',
        attrs: {},
        content: [
          P([B(...SECTIONS.oi.labels)]),
          { type: 'bulletList', content: [{ type: 'listItem', attrs: {}, content: [P([{ type: 'text', text: OI_DEFAULT }])] }] },
        ],
      }],
    });
  } else if (id === 'pickup') {
    content.push(
      P([G('pickup.date', [T('ผู้ป่วยรับยาครั้งล่าสุดเมื่อวันที่ ', 'The patient last collected medication on '), F('pickup.date'), G('pickup.days', [T(' โดยมียาเพียงพอสำหรับ ', ', with a '), F('pickup.days'), T(' วัน', '-day supply')])], null, null, { th: '', en: '.' })]),
      P([G('pickup.days', [T('ผู้ป่วยได้รับยาเพียงพอสำหรับ ', 'A '), F('pickup.days'), T(' วัน', '-day medication supply was provided.')], ['fieldEmpty', 'pickup.date'])])
    );
  } else if (['art', 'otherMedications', 'travelMedications'].includes(id)) {
    if (id === 'art') {
      content.push({
        type: 'bulletList',
        content: [
          { type: 'listItem', attrs: {}, content: [P([B(...SECTIONS[id].labels)], { role: 'sectionLabel' }), insertionPoint('medicine:' + id, 'Add medicine', 'medicine', id)] },
          { type: 'listItem', attrs: { condition: ['notEmpty', 'pickup.date'], guard: ['pickup.date'] }, content: [P([G('pickup.date', [T('ผู้ป่วยรับยาต้านไวรัสครั้งล่าสุดเมื่อวันที่ ', 'The patient last collected antiretroviral medication on '), F('pickup.date'), G('pickup.days', [T(' โดยได้รับยาเพียงพอสำหรับ ', ' and received a '), F('pickup.days'), T(' วัน', '-day supply')])], null, null, { th: '', en: '.' })])] },
          { type: 'listItem', attrs: { condition: ['fieldEmpty', 'pickup.date'] }, content: [P([G('pickup.days', [T('ผู้ป่วยได้รับยาต้านไวรัสเพียงพอสำหรับ ', 'The patient received a '), F('pickup.days'), T(' วัน', '-day antiretroviral medication supply')], ['fieldEmpty', 'pickup.date'], null, { th: '', en: '.' })])] },
        ],
      });
    } else {
      heading();
      content.push(insertionPoint('medicine:' + id, 'Add medicine', 'medicine', id));
    }
  } else if (id === 'admission') {
    content.push(P([T('จึงเรียนมาเพื่อโปรดพิจารณารับผู้ป่วยรายนี้เข้ารับการรักษาในโรงพยาบาลของท่าน', 'We would be grateful if you would consider admitting this patient for further hospital care.')]));
  } else if (id === 'financial') {
    content.push(P([T(...FINANCIAL), T(' ', ' '), T(...CONTACT)]));
  } else if (id === 'lab') {
    content.push(...bullets([P([G('attachments.lab', [F('attachments.lab')])])], language === 'th' ? 'orderedList' : 'bulletList'));
  } else if (id === 'attachments') {
    content.push(...bullets([P([T('เอกสารอื่น ๆ', 'Supplementary documentation'), G('attachments.other', [T(' ได้แก่ ', ': '), F('attachments.other')])])], language === 'th' ? 'orderedList' : 'bulletList'));
  } else if (id === 'examination') {
    content.push(
      P([T('ผู้ป่วยรายนี้ได้รับการตรวจรักษาที่ศูนย์บริการสาธารณสุข 28 กรุงธนบุรี เมื่อวันที่ ', 'The above-named patient was clinically examined at Public Health Center 28 Krung Thon Buri on '), F('examination.date')], { guard: ['examination.date'] }),
      line('examination.findings', 'อาการและผลการตรวจร่างกาย ', 'Symptoms and examination findings: '),
      line('examination.diagnosis', 'การวินิจฉัยโรค ', 'Diagnosis: ')
    );
  } else if (id === 'leave') {
    content.push(P([
      T('เห็นสมควรให้ผู้ป่วยหยุดพักรักษาตัว ตั้งแต่วันที่ ', 'The patient has been advised to take medical leave from '),
      F('leave.start'), T(' ถึง ', ' to '), F('leave.end'),
      T(' รวมเป็นเวลาทั้งสิ้น ', ' inclusive, for a total of '),
      F('leave.days'), Q('leave.days', ' วัน', ' calendar day.', ' calendar days.'),
    ], { guard: ['leave.start', 'leave.end', 'leave.days'] }));
  } else if (id === 'syphilisTreatment') {
    content.push(P([G('treatment.syphilisDate', [T('ผู้ป่วยได้รับการรักษาโรคซิฟิลิส เมื่อวันที่ ', 'The patient was administered treatment for syphilis on '), F('treatment.syphilisDate')], null, null, { th: '', en: '.' })]));
  } else if (id === 'tbTreatment') {
    content.push(P([G('treatment.tbDate', [T('ผู้ป่วยได้รับการรักษาวัณโรคจนครบตามแผนการรักษา เมื่อวันที่ ', 'The patient completed a course of treatment for tuberculosis on '), F('treatment.tbDate')], null, null, { th: '', en: '.' })]));
  } else if (id === 'comments') {
    content.push(line('doctor.comments', 'ความเห็นเพิ่มเติมของแพทย์ ', 'Other comments: '));
  } else if (id === 'attendance') {
    content.push(line('examination.date', 'ขอรับรองว่าผู้ป่วยมารับการตรวจรักษาที่ศูนย์บริการสาธารณสุข 28 กรุงธนบุรี เมื่อวันที่ ', 'I confirm that the patient attended Public Health Center 28 Krung Thon Buri for medical assessment on ', '', '.'));
  }

  if (['admission', 'financial', 'examination', 'leave', 'syphilisTreatment', 'tbTreatment', 'comments', 'attendance'].includes(id) && content[0]?.type === 'paragraph') {
    content[0].attrs = { ...content[0].attrs, spacingBefore: 8 };
  }

  const disease = SECTIONS[id].disease;
  return {
    type: 'clinicalSection',
    attrs: { id, diagnosis: disease && id !== 'otherHistory' },
    content: disease
      ? [
          P([B(...SECTIONS[id].labels)], id === 'otherHistory' ? { role: 'sectionLabel', guard: ['history.other'] } : { role: 'sectionLabel' }),
          ...bullets(content),
        ]
      : ['pickup', 'rpr', 'labResults'].includes(id)
        ? bullets(content)
        : content.length
          ? content
          : [emptyParagraph()],
  };
}

export function medicationRow(kind, id, language) {
  const { F, T, Q, P, G } = writer(language);
  const name = `${kind}.${id}.name`;
  const content = [F(name)];
  if (kind === 'art') {
    content.push(
      G(`${kind}.${id}.tablets`, [T(' ', ' '), F(`${kind}.${id}.tablets`), Q(`${kind}.${id}.tablets`, ' เม็ด', ' tablet', ' tablets'), T(' วันละ 1 ครั้ง', ' once daily')]),
      G(`${kind}.${id}.time`, [T(' เวลา ', ' at '), F(`${kind}.${id}.time`)], null, null, { th: ' น.', en: '' })
    );
  }
  if (kind === 'otherMed') {
    for (const [field, th, en] of [['strength', ' ', ' '], ['frequency', ' รับประทาน ', ' ']]) {
      content.push(G(`${kind}.${id}.${field}`, [T(th, en), F(`${kind}.${id}.${field}`)]));
    }
    content.push(G(`${kind}.${id}.quantity`, [T(' จำนวน ', ' (Quantity: '), F(`${kind}.${id}.quantity`), G(`${kind}.${id}.unit`, [T(' ', ' '), F(`${kind}.${id}.unit`)])], null, null, { th: '', en: ')' }));
  }
  if (kind === 'travel') content.push(G(`travel.${id}.other`, [F(`travel.${id}.other`)], ['equals', name, 'OTHER']));
  return { type: 'medicationRow', attrs: { id, kind }, content: [P(content)] };
}

export function createDocument(template, language = 'th', doctor = {}, preset = null) {
  const presetDefinition = preset ? TEMPLATE_PRESETS[preset] : null;
  const { T, R, M, B, F, P, G } = writer(language);
  const H = (th, en) => ({ type: 'heading', attrs: { level: 2, spacingBefore: 8 }, content: [T(th, en)].filter(Boolean) });
  const physician = () => ({ ...F(language === 'th' ? 'doctor.th' : 'doctor.en'), attrs: { id: language === 'th' ? 'doctor.th' : 'doctor.en', languageBound: true } });
  const introduction = () => ({ ...T('ข้าพเจ้า ', 'I, Dr '), marks: [{ type: 'templateText', attrs: { th: 'ข้าพเจ้า ', en: 'I, Dr ', doctorId: 'doctor.en', withoutTitleEn: 'I, ' } }] });
  const group = (id, content) => ({ type: 'clinicalGroup', attrs: { id }, content });
  const groupHeading = (th, en, ids) => ({ ...H(th, en), attrs: { level: 2, spacingBefore: 8, condition: ['oneOfSections', ids] } });
  const values = { 'document.date': { value: parseClinicalDate(today()).iso, status: 'default' } };
  for (const [id, value] of Object.entries(doctor)) if (id.startsWith('doctor.')) values[id] = { value, status: 'preference' };
  const body = [P([T('วันที่ ', 'Date: '), F('document.date')], { textAlign: 'right' })];
  values['document.title'] = { value: { referral: 'referralLetter', medical: 'medicalCertificate', medication: 'medicationCertificate', freeform: 'medicalNotes' }[template], status: 'default' };
  body.push({ type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [F('document.title')] });
  body.push(P([], { spacingAfter: 8, role: 'titleSpace' }));
  values['document.addressee'] = { value: language === 'th' ? 'เจ้าหน้าที่ผู้เกี่ยวข้อง' : 'Whom It May Concern', status: 'default' };
  if (template !== 'medical') {
    body.push(P([G('document.addressee', [B('เรียน ', 'To '), F('document.addressee')], null, null, { th: '', en: ':' })]));
  }
  if (template === 'referral') {
    values['referral.purposes'] = { value: [...(presetDefinition?.purposes ?? ['continuedCare'])], status: 'default' };
    const subject = R('เรื่อง ส่งตัวผู้ป่วยเพื่อรับการตรวจวินิจฉัยและดูแลรักษาต่อ', 'Re: Patient referral for ongoing clinical assessment and management', 'เรื่อง สรุปประวัติการรักษา', 'Re: Medical summary');
    subject.marks.push({ type: 'bold' });
    body.push(
      P([subject], { spacingAfter: 8 }),
      P([
        introduction(), physician(),
        G('doctor.license', [T(' ใบอนุญาตประกอบวิชาชีพเวชกรรมเลขที่ ', ' (Medical Licence Number: '), F('doctor.license')], null, null, { th: '', en: ')' }),
        R(' ขอส่งตัวผู้ป่วยรายนี้เพื่อ', ', would like to refer this patient for ', ' ขอส่งสรุปประวัติการรักษาของผู้ป่วยรายนี้เพื่อประกอบการดูแลรักษาต่อ', ', provide the following medical summary to support continuity of care'),
        ...referralPurpose(language),
        R(' โดยมีรายละเอียดดังต่อไปนี้', '.', ' โดยมีรายละเอียดดังต่อไปนี้', '.'),
      ])
    );
  }
  if (template === 'medical') {
    body.push(P([
      introduction(), physician(),
      G('doctor.license', [T(' ใบอนุญาตประกอบวิชาชีพเวชกรรมเลขที่ ', ', medical licence number '), F('doctor.license')]),
      M(' ขอรับรองข้อมูลทางการแพทย์ของผู้ป่วยดังต่อไปนี้', ', certify the following clinical information for the patient named below.', ' ขอรับรองประวัติการรักษาของผู้ป่วยดังต่อไปนี้', ', certify the following clinical information for the patient named below.'),
    ]));
  }
  if (template === 'freeform') {
    body.push({ type: 'bodyText', content: [emptyParagraph()] });
  } else {
    const identity = buildBlock('identification', language, template).content;
    if (template === 'referral') body.push(group('details', identity));
    else body.push(...identity);
    if (template === 'referral') {
      Object.assign(values, Object.fromEntries(Object.entries(sectionDefaults('lab', language)).map(([id, value]) => [id, { value, status: 'default' }])));
      body.push(
        group('summary', [
          { ...H('สรุปประวัติการเจ็บป่วยและการรักษา', 'Clinical Summary and Treatment History'), attrs: { level: 2, spacingBefore: 8, condition: ['hasClinical'] } },
          group('clinical', [insertionPoint('clinical', 'Add a diagnosis or treatment history', 'blocks', null, REFERRAL_POINTS.clinical), emptyParagraph()]),
        ]),
        group('medications', [])
      );
    }
    if (template === 'medication') {
      body.push(P([T('ขอรับรองว่าผู้ป่วยดังกล่าวอยู่ระหว่างการดูแลรักษาที่ศูนย์บริการสาธารณสุข 28 กรุงธนบุรี และจำเป็นต้องนำยาตามรายการต่อไปนี้ติดตัวเพื่อใช้รักษาระหว่างเดินทาง', 'This is to certify that the patient named above is currently under the care of Public Health Center 28 Krung Thon Buri and is required to carry the medications listed below for personal therapeutic use during travel.')]));
      const medicines = buildSection('travelMedications', language);
      medicines.content.splice(1, 0, medicationRow('travel', '1', language));
      body.push(medicines);
    }
    if (template === 'medical') {
      body.push(insertionPoint('clinical', 'Add examination, treatment or medical leave', 'blocks', null, ['examination', 'leave', 'syphilisTreatment', 'tbTreatment']));
    }
  }
  if (template === 'referral') {
    body.push(group('closing', [insertionPoint('closing', 'Add a closing request', 'closing', null, ['admission', 'financial'])]));
  }
  if (template !== 'medical') {
    body.push(P([T(...CONTACT)], { role: 'closing', condition: ['noneOfSections', ['financial']] }));
  }
  if (template === 'referral') {
    body.push(group('enclosures', [
      groupHeading('เอกสารแนบ', 'Enclosures', REFERRAL_POINTS.enclosures),
      buildSection('lab', language),
      insertionPoint('enclosures', 'Add enclosures', 'closing', null, REFERRAL_POINTS.enclosures),
    ]));
  }
  body.push(group('signature', [
    P([], { spacingAfter: 8, role: 'signatureLead' }),
    P([T('ขอแสดงความนับถือ', 'Yours faithfully,')], { role: 'signature' }),
    P([], { spacingAfter: 44, role: 'signatureSpace' }),
    P([physician()]),
    P([G('doctor.license', [T('เลขที่ใบอนุญาตประกอบวิชาชีพเวชกรรม ', 'Medical licence number: '), F('doctor.license')])]),
  ]));
  if (presetDefinition) {
    for (const sectionId of presetDefinition.sections) {
      const pointId = referralPoint(sectionId), section = buildSection(sectionId, language);
      let inserted = false;
      const insert = parent => {
        if (inserted || !parent.content) return;
        const index = parent.content.findIndex(node => node.type === 'insertionPoint' && node.attrs.id === pointId);
        if (index >= 0) { parent.content.splice(index, 0, section); inserted = true; return; }
        if (parent.type === 'clinicalGroup' && parent.attrs.id === pointId) { parent.content.push(section); inserted = true; return; }
        parent.content.forEach(insert);
      };
      body.forEach(insert);
    }
  }
  const activeSections = [];
  const collectSections = node => { if (node.type === 'clinicalSection') activeSections.push(node.attrs.id); (node.content || []).forEach(collectSections); };
  body.forEach(collectSections);
  return { type: 'doc', content: [{ type: 'sessionData', attrs: { template, language, values, archives: {}, fieldArchives: {}, omitted: [], preset: presetDefinition ? preset : null, activeSections } }, ...body] };
}

function referralPurpose(language) {
  const { T, F, G } = writer(language);
  return [
    G('referral.purposes', [F('referral.purposes')]),
    G('referral.customPurpose', [{ type: 'phrase', attrs: { condition: ['referralChoices'] }, content: [T(' และ ', ' and ')].filter(Boolean) }, F('referral.customPurpose')], ['customReferral']),
  ];
}

export const INSERT_BLOCKS = {
  ...SECTIONS,
  identification: { id: 'identification', labels: ['ข้อมูลผู้ป่วย', 'Patient identification'], documents: ['referral', 'medical', 'medication', 'freeform'], closing: false },
  dobAge: { id: 'dobAge', labels: ['วันเกิดและอายุ', 'Date of birth and Age'], documents: ['referral', 'medical', 'medication', 'freeform'], closing: false },
  physician: { id: 'physician', labels: ['ข้อมูลแพทย์', 'Physician information'], documents: ['referral', 'medical', 'medication', 'freeform'], closing: true },
  documentDate: { id: 'documentDate', labels: ['วันที่ในเอกสาร', 'Document date'], documents: ['referral', 'medical', 'medication', 'freeform'], closing: false },
  documentTitle: { id: 'documentTitle', labels: ['ชื่อเอกสาร', 'Document title'], documents: ['freeform'], closing: false },
  addressee: { id: 'addressee', labels: ['ผู้รับหนังสือ', 'Addressee'], documents: ['referral', 'medical', 'medication', 'freeform'], closing: false },
  referralPurpose: { id: 'referralPurpose', labels: ['วัตถุประสงค์การส่งต่อ', 'Referral purpose'], documents: ['referral'], closing: false },
  cd4: { id: 'cd4', labels: ['ผลตรวจ CD4 ครั้งแรกที่ศูนย์ฯ', 'First documented CD4 at our clinic'], documents: ['referral', 'freeform'], closing: false },
  viralLoad: { id: 'viralLoad', labels: ['ผลตรวจ HIV viral load', 'Latest HIV viral load'], documents: ['referral', 'freeform'], closing: false },
};

export function availableBlocks(session, context = {}) {
  return Object.values(INSERT_BLOCKS).filter(
    (section) =>
      !section.legacy
      && (section.id !== 'otherHistory' || Boolean(session.archives?.['otherHistory']))
      && section.documents.includes(session.template)
      && !session.activeSections?.includes(section.id)
      && (!context.allowed || context.allowed.includes(section.id))
      && (context.kind !== 'closing' || section.closing)
  );
}

export function buildBlock(id, language, template = 'referral') {
  if (SECTIONS[id]) return buildSection(id, language);
  const w = writer(language);
  const { T, B, F, P, G, line } = w;
  const content = [];
  if (id === 'identification') {
    content.push(
      P([
        G('patient.name', [
          B('ชื่อ-นามสกุล ', 'Full name: '),
          G('patient.salutation', [F('patient.salutation'), T(' ', ' ')], null, ['notEquals', 'patient.salutation', 'OTHER']),
          G('patient.salutationOther', [F('patient.salutationOther'), T(' ', ' ')], ['equals', 'patient.salutation', 'OTHER']),
          F('patient.name'),
        ]),
      ]),
      ...buildBlock('dobAge', language, template).content,
      P([
        G('patient.identificationNumber', [
          B('เลขที่เอกสารแสดงตน ', 'Identification No.: ', { idTypeSource: 'patient.identificationType' }),
          F('patient.identificationNumber'),
          T('  ', '  '),
        ]),
        G('patient.passport', [B('หนังสือเดินทางเลขที่ ', 'Passport no.: '), F('patient.passport')]),
      ])
    );
    if (['medical', 'referral'].includes(template)) content[1].content.push(G('patient.sex', [T('  ', '  '), B('เพศ ', 'Sex: '), F('patient.sex')]));
    if (template === 'medication') {
      content[1].content.push(
        G('patient.nationality', [T('  ', '  '), B('สัญชาติ ', 'Nationality: '), F('patient.nationality')], null, ['notEquals', 'patient.nationality', 'OTHER']),
        G('patient.nationalityOther', [T('  ', '  '), B('สัญชาติอื่น ', 'Other nationality: '), F('patient.nationalityOther')], ['equals', 'patient.nationality', 'OTHER'])
      );
    }
  } else if (id === 'dobAge') {
    content.push(P([
      G('patient.dob', [B('วัน/เดือน/ปีเกิด ', 'Date of birth: '), F('patient.dob'), T('  ', '  ')]),
      G('patient.age', [B('อายุ ', 'Age: '), F('patient.age'), T(' ปี', ' years')]),
    ]));
  } else if (id === 'physician') {
    content.push(
      P([{ ...F(language === 'th' ? 'doctor.th' : 'doctor.en'), attrs: { id: language === 'th' ? 'doctor.th' : 'doctor.en', languageBound: true } }]),
      line('doctor.license', 'เลขที่ใบอนุญาตประกอบวิชาชีพเวชกรรม ', 'Medical licence number: ')
    );
  } else if (id === 'documentDate') {
    content.push(line('document.date', 'วันที่ ', 'Date: '));
  } else if (id === 'documentTitle') {
    content.push({ type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [F('document.title')] });
  } else if (id === 'addressee') {
    content.push(P([G('document.addressee', [B('เรียน ', 'To '), F('document.addressee')], null, null, { th: '', en: ':' })]));
  } else if (id === 'referralPurpose') {
    content.push(P(referralPurpose(language)));
  } else if (id === 'cd4') {
    content.push(...cd4Lines(w));
  } else if (id === 'viralLoad') {
    const prefix = 'hiv.latestVL';
    const visit = (node) => {
      if (node.type === 'paragraph') {
        let match = false;
        const find = (n) => { if (n.type === 'field' && n.attrs.id.startsWith(prefix)) match = true; (n.content || []).forEach(find); };
        find(node);
        if (match) content.push(node);
      } else (node.content || []).forEach(visit);
    };
    visit(buildSection('hiv', language));
  }
  if (!content.length) throw new Error('Unsupported block');
  if (id === 'identification') {
    for (const paragraph of content) paragraph.attrs = { ...paragraph.attrs, spacingAfter: 2 };
    content[0].attrs.spacingBefore = 8;
  }
  return { type: 'clinicalSection', attrs: { id }, content: ['cd4', 'viralLoad'].includes(id) ? bullets(content) : content };
}
