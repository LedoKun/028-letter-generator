import { definition, TEMPLATE_NAMES } from './fields.mjs';
import { readPicture, PICTURE_LIMITS } from './pictures.mjs';

const STORE = 'definitions';
export const TEMPLATE_LIMIT = 16 * 1024 * 1024;
const CONDITION_OPERATORS = new Set([
  'equals','notEquals','contains','notContains','fieldEmpty','referralChoices','customReferral',
  'empty','notEmpty','percentOnly','cd4SameDate','cd4SeparatePercentDate','latestCd4SameDate',
  'latestCd4SeparatePercentDate','hasClinical','treatmentHistory','documentedExamination','oneOfSections','noneOfSections','manualWithoutUnit',
]);

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('clinical-document-templates', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Template storage is busy'));
    request.onsuccess = () => resolve(request.result);
  });
}

export async function templateStorage(mode, operation) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export function templateDocumentType(input) {
  if (Object.hasOwn(TEMPLATE_NAMES, input?.documentType)) return input.documentType;
  if (Object.hasOwn(TEMPLATE_NAMES, input?.baseTemplate)) return input.baseTemplate;
  return null;
}

export const isLegacyBuiltinTemplate = (record) => typeof record?.id === 'string' && record.id.startsWith('builtin-');

export function migratedTemplateId(record) {
  if (!isLegacyBuiltinTemplate(record)) return record.id;
  return `custom-${record.id.slice('builtin-'.length)}`.slice(0, 80);
}

export async function validateTemplate(input, schema, sessionNode) {
  const invalid = () => new Error('The template format or contents is invalid.');
  const documentType = templateDocumentType(input);
  if (input?.schemaVersion !== 1 || !documentType
    || !['th','en'].includes(input.language) || typeof input.name !== 'string'
    || !input.name.trim() || input.name.length > 100
    || typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(input.id)
    || input.document?.type !== 'doc' || !Array.isArray(input.document.content)
    || JSON.stringify(input).length > TEMPLATE_LIMIT) throw invalid();

  let nodeCount = 0;
  const clean = async (node, depth = 0) => {
    if (!node || !Object.hasOwn(schema.nodes,node.type) || ['sessionData','doc'].includes(node.type)
      || depth > 40 || ++nodeCount > 30000) throw invalid();
    const attrs = { ...node.attrs };
    const rules = schema.nodes[node.type].spec.attrs ?? {};
    for (const [key, value] of Object.entries(attrs)) {
      if (!Object.hasOwn(rules,key)) throw invalid();
      if (value == null) continue;
      if (key === 'guard' && (!Array.isArray(value) || !value.every(id=>typeof id==='string'&&definition(id)))) throw invalid();
      if (['condition','printCondition'].includes(key) && (!Array.isArray(value)
        || !CONDITION_OPERATORS.has(value[0]) || value.length>3
        || (['oneOfSections','noneOfSections'].includes(value[0])?!Array.isArray(value[1])||!value[1].every(item=>typeof item==='string')
          : !value.slice(1).every(item=>typeof item==='string'||typeof item==='number')))) throw invalid();
      if (key==='allowed'&&(!Array.isArray(value)||!value.every(item=>typeof item==='string')))throw invalid();
      if (['id','kind','hint','section','role','th','en','value'].includes(key)&&typeof value!=='string')throw invalid();
      if (key === 'textAlign' && !['left','center','right','justify'].includes(value)) throw invalid();
      if (['indent','spacingBefore','spacingAfter','level','start'].includes(key)
        && (!Number.isFinite(value)||value<0||value>10000)) throw invalid();
      if (['colspan','rowspan'].includes(key)&&(!Number.isInteger(value)||value<1||value>100))throw invalid();
      if (key==='colwidth'&&(!Array.isArray(value)||value.length>100||!value.every(width=>Number.isFinite(width)&&width>=0&&width<=2000)))throw invalid();
      if (['hidden','diagnosis','languageBound','required','writingSpace','prosePlaceholder'].includes(key)&&typeof value!=='boolean')throw invalid();
      if (key === 'style' && value !== '') throw invalid();
    }
    if (node.type === 'field'){
      if (typeof attrs.id !== 'string' || !definition(attrs.id) || (node.content?.length && attrs.id !== 'oi.details')) throw invalid();
      for(const key of ['occurrence','hidden','required','status','error'])delete attrs[key];
    }
    if (node.type === 'picture'){
      const match = typeof attrs.src === 'string' && /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(attrs.src);
      if (!match) throw invalid();
      const bytes = Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0));
      const image = await readPicture(new Blob([bytes]));
      const label = value => typeof value==='string'?value.slice(0,PICTURE_LIMITS.caption):'';
      const width = Number.isFinite(node.attrs.width) ? Math.max(10, Math.min(100, node.attrs.width)) : 100;
      Object.assign(attrs,image,{alt:label(attrs.alt),caption:label(node.attrs.caption),width});
    }
    if (node.type === 'text' && typeof node.text !== 'string') throw invalid();
    if (node.marks !== undefined && !Array.isArray(node.marks)) throw invalid();
    const marks = node.marks?.map(mark=>{
      if (!mark || !Object.hasOwn(schema.marks,mark.type)) throw invalid();
      for (const [key, value] of Object.entries(mark.attrs||{})){
        if (!Object.hasOwn(schema.marks[mark.type].spec.attrs||{},key)) throw invalid();
        if(mark.type==='textStyle'&&value!=null&&(typeof value!=='string'||!/^\d{1,2}(?:\.\d)?pt$/.test(value)))throw invalid();
        if(mark.type==='templateText'&&value!=null&&typeof value!=='string')throw invalid();
      }
      return mark;
    });
    return {type:node.type,attrs,...(marks?{marks}:{}),...(node.type==='text'?{text:node.text}:{}),
      ...(node.content&&(node.type!=='field'||attrs.id==='oi.details')?{content:await Promise.all(node.content.map(child=>clean(child,depth+1)))}:{})};
  };
  const content = await Promise.all(input.document.content.map(node=>clean(node)));
  schema.nodeFromJSON({type:'doc',content:[sessionNode,...content]}).check();
  const {id,name,language} = input;
  const isoTimestamp = value => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : undefined;
  const createdAt = isoTimestamp(input.createdAt);
  const updatedAt = isoTimestamp(input.updatedAt);
  return {schemaVersion:1,id,name:name.trim(),documentType,language,document:{type:'doc',content},
    ...(createdAt?{createdAt}:{}),...(updatedAt?{updatedAt}:{})};
}
