import test from 'node:test';
import assert from 'node:assert/strict';
import { ambiguousLabNotices, labSuggestions, validateSnapshot } from '../public/editor/patient-data.mjs';
import { validateTemplate } from '../public/editor/template-store.mjs';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import { TableKit } from '@tiptap/extension-table';
import { SessionData, TemplateText, LocalizedSuffix, Field, Phrase, ClinicalSection, ClinicalGroup, MedicationRow, BodyText, PageBreak, Picture, InsertionPoint, LayoutAttributes } from '../public/editor/nodes.mjs';
import { createDocument } from '../public/editor/templates.mjs';

test('CD4 suggestions retain distinct specimen dates and suppress ambiguous pairings',()=>{
 const early={test:'CD4',result:'185',unit:'cells/mm3',date:'2020-06-15'};
 const pct={test:'CD4%',result:'12.5',unit:'%',date:'2020-06-22'};
 const late={test:'CD4',result:'450',unit:'cells/mm3',date:'2026-11-20'};
 const lab={scope:'clinic_records',results:[early,pct,late,{...pct,date:late.date,result:'24.8'}]};
 const suggestions=labSuggestions(lab);
 assert.deepEqual(suggestions[0].values,{
  'hiv.initialCD4':'185','hiv.initialCD4Date':'2020-06-15','hiv.initialCD4Unit':'cells/mm3',
  'hiv.initialCD4Percent':'12.5','hiv.initialCD4PercentDate':'2020-06-22',
 });
 assert.equal(suggestions[1].values['hiv.latestCD4PercentDate'],'2026-11-20');
 assert.equal(labSuggestions({...lab,scope:null}).length,1);
 assert.equal(labSuggestions({...lab,results:[...lab.results,{...early,result:'190'}]}).length,1);
});

test('RPR suggestions preserve qualitative text without assigning a titer',()=>{
 for(const result of ['NR','Non-reactive','Reactive']){
  const suggestions=labSuggestions({results:[{test:'RPR',date:'2026-11-20',result,titer:'1:32'}]});
  assert.deepEqual(suggestions[0].values,{'rpr.result':result,'rpr.date':'2026-11-20'});
 }
 for(const testName of ['TPHA','VDRL','VDRL/RPR']){
  const suggestions=labSuggestions({results:[{test:testName,date:'2026-11-20',result:'Reactive'}]});
  assert.ok(!suggestions.some(suggestion=>Object.hasOwn(suggestion.values,'rpr.result')));
 }
 assert.deepEqual(labSuggestions({results:[{test:'RPR',date:'2026-11-20',result:'Reactive (1:32)'}]}),[]);
});

test('snapshot validation rejects a mismatched identity before exposing fields',()=>{
 assert.throws(()=>validateSnapshot({schema_version:1,status:'complete',identity_verified:true,patient:{hn:'1235/65-28'}},'1234/65-28'));
});

test('ambiguousLabNotices flags conflicting same-date CD4 and latest lab entries',()=>{
 const lab={scope:'clinic_records',results:[
  {test:'CD4',result:'185',unit:'cells/mm3',date:'2020-06-15'},
  {test:'CD4',result:'190',unit:'cells/mm3',date:'2020-06-15'},
  {test:'ALT',result:'25',unit:'U/L',date:'2026-11-20'},
  {test:'ALT',result:'40',unit:'U/L',date:'2026-11-20'},
 ]};
 const notices=ambiguousLabNotices(lab);
 assert.ok(notices.some(n=>n.includes('earliest CD4')));
 assert.ok(notices.some(n=>n.includes('latest CD4')));
 assert.ok(notices.some(n=>n.includes('ALT')));
 assert.equal(ambiguousLabNotices({scope:null,results:[lab.results[0]]}).length,0);
});

test('validateTemplate enforces schema, rejects sessionData/bad fields and preserves timestamps',async()=>{
 const schema=getSchema([
  StarterKit.configure({document:false,blockquote:false,code:false,codeBlock:false,horizontalRule:false,strike:false,link:false,trailingNode:false}),
  SessionData.extend({name:'doc',atom:false,selectable:false,content:'sessionData block+',topNode:true,addAttributes(){return {};},renderHTML(){return ['div',{},0];}}),
  SessionData,TemplateText,LocalizedSuffix,Field,Phrase,ClinicalSection,ClinicalGroup,MedicationRow,BodyText,PageBreak,Picture,InsertionPoint,TextStyle,FontSize,TextAlign.configure({types:['heading','paragraph']}),TableKit.configure({table:{resizable:true}}),LayoutAttributes,
 ]);
 const sessionNode=createDocument('referral').content[0];
 const valid={
  schemaVersion:1,id:'custom-1',name:'Follow-up',baseTemplate:'freeform',language:'en',
  createdAt:'2026-12-26T00:00:00.000Z',updatedAt:'2026-12-26T01:00:00.000Z',
  document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Reusable text'}]}]},
 };
 const cleaned=await validateTemplate(valid,schema,sessionNode);
 assert.equal(cleaned.createdAt,'2026-12-26T00:00:00.000Z');
 assert.equal(cleaned.updatedAt,'2026-12-26T01:00:00.000Z');
 await assert.rejects(()=>validateTemplate({...valid,document:{type:'doc',content:[sessionNode]}},schema,sessionNode));
 await assert.rejects(()=>validateTemplate({...valid,document:{type:'doc',content:[{type:'field',attrs:{id:'unknown.field'}}]}},schema,sessionNode));
 await assert.rejects(()=>validateTemplate({...valid,document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:123}]}]}},schema,sessionNode));
});
