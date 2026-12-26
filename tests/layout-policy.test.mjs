import test from 'node:test';
import assert from 'node:assert/strict';
import {SHORT_MODULE_MAX_PAGE_FRACTION,clinicalSectionParts,shouldMoveShortModule,shouldMoveClinicalHeading} from '../public/editor/layout-policy.mjs';
import {toPdf} from '../public/editor/pdf.mjs';
globalThis.window={};await import('../public/shared/pdf-generator.js');

const node=(type,content=[],attrs={})=>({type,attrs,content});
const heading=()=>node('paragraph',[{type:'text',text:'Treated HCV'}],{role:'sectionLabel'});
const detail=()=>node('bulletList',[node('listItem',[node('paragraph',[{type:'text',text:'SOF/VEL'}])])]);
const section=content=>node('clinicalSection',content,{id:'hcvHistory',diagnosis:true});
const doc=content=>node('doc',[node('sessionData',[],{template:'referral',language:'en',values:{},archives:{},fieldArchives:{},omitted:[],activeSections:['hcvHistory'],availableFields:[]}),content]);

test('short-module policy requires a non-break, short module that does not fit the current page',()=>{
 const pageBodyHeight=800;
 assert.equal(SHORT_MODULE_MAX_PAGE_FRACTION,0.35);
 assert.equal(shouldMoveShortModule({moduleHeight:280,remainingHeight:100,pageBodyHeight,containsManualPageBreak:false}),true);
 assert.equal(shouldMoveShortModule({moduleHeight:281,remainingHeight:100,pageBodyHeight,containsManualPageBreak:false}),false);
 assert.equal(shouldMoveShortModule({moduleHeight:0,remainingHeight:100,pageBodyHeight,containsManualPageBreak:false}),false);
 assert.equal(shouldMoveShortModule({moduleHeight:200,remainingHeight:300,pageBodyHeight,containsManualPageBreak:false}),false);
 assert.equal(shouldMoveShortModule({moduleHeight:200,remainingHeight:100,pageBodyHeight,containsManualPageBreak:true}),false);
 assert.equal(shouldMoveShortModule({moduleHeight:900,remainingHeight:10,pageBodyHeight,containsManualPageBreak:false}),false);
});

test('clinical-heading policy respects missing details, explicit breaks and page height',()=>{
 const pageBodyHeight=800;
 assert.equal(shouldMoveClinicalHeading({headingHeight:20,firstDetailHeight:20,remainingHeight:10,pageBodyHeight,hasFirstDetail:true,explicitBreakBetween:false}),true);
 assert.equal(shouldMoveClinicalHeading({headingHeight:20,firstDetailHeight:20,remainingHeight:50,pageBodyHeight,hasFirstDetail:true,explicitBreakBetween:false}),false);
 assert.equal(shouldMoveClinicalHeading({headingHeight:20,firstDetailHeight:20,remainingHeight:10,pageBodyHeight,hasFirstDetail:false,explicitBreakBetween:false}),false);
 assert.equal(shouldMoveClinicalHeading({headingHeight:20,firstDetailHeight:20,remainingHeight:10,pageBodyHeight,hasFirstDetail:true,explicitBreakBetween:true}),false);
 assert.equal(shouldMoveClinicalHeading({headingHeight:400,firstDetailHeight:401,remainingHeight:10,pageBodyHeight,hasFirstDetail:true,explicitBreakBetween:false}),false);
});

test('clinical section semantics distinguish heading, first list item, heading-only and explicit breaks',()=>{
 const normal=clinicalSectionParts(section([heading(),detail()]));
 assert.equal(normal.heading.content[0].text,'Treated HCV');
 assert.equal(normal.detail.type,'listItem');
 assert.equal(normal.explicitBreakBetween,false);
 assert.equal(normal.containsManualPageBreak,false);
 const interrupted=clinicalSectionParts(section([heading(),node('pageBreak'),detail()]));
 assert.equal(interrupted.explicitBreakBetween,true);
 assert.equal(interrupted.containsManualPageBreak,true);
 assert.equal(interrupted.detail.type,'listItem');
 const headingOnly=clinicalSectionParts(section([heading()]));
 assert.ok(headingOnly.heading);
 assert.equal(headingOnly.detail,null);
 assert.equal(clinicalSectionParts(section([detail()])).heading,null);
});

test('PDF conversion tags a heading and its first detail with stable semantic ids only when grouping is possible',()=>{
 const grouped=toPdf(doc(section([heading(),detail()])));
 const headingNode=grouped.find(node=>node.text?.some?.(run=>run.text==='Treated HCV'));
 const list=grouped.find(node=>node.ul);
 assert.ok(headingNode.id?.startsWith('ch-'));
 assert.ok(list.ul[0].stack[0].id?.startsWith('cd-'));
 assert.equal(headingNode.id.slice(3),list.ul[0].stack[0].id.slice(3));
 assert.equal(new Set([headingNode.id,list.ul[0].stack[0].id]).size,2);
 const interrupted=toPdf(doc(section([heading(),node('pageBreak'),detail()])));
 assert.ok(!interrupted.some(node=>node.id?.startsWith('ch-')||node.id?.startsWith('cd-')));
 assert.ok(interrupted.some(node=>node.pageBreak==='before'));
 const headingOnly=toPdf(doc(section([heading()])));
 assert.ok(!headingOnly.some(node=>node.id?.startsWith('ch-')||node.id?.startsWith('cd-')));
});

test('PDF conversion preserves internal clinical module metadata without changing visible output',()=>{
 const meta=Symbol.for('clinicalPdfModule');
 const content=toPdf(doc(section([heading(),detail()])));
 const blocks=content.filter(block=>block[meta]);
 assert.equal(blocks.length,2);
 assert.equal(blocks[0][meta].moduleId,'hcvHistory');
 assert.equal(blocks[0][meta].role,'heading');
 assert.equal(blocks[1][meta].role,'detail');
 assert.equal(blocks[0][meta].moduleKey,blocks[1][meta].moduleKey);
 assert.equal(blocks[0][meta].containsManualPageBreak,false);
 assert.equal(JSON.stringify(content).includes('moduleKey'),false);
 assert.ok(!Object.keys(blocks[0]).some(key=>key.toLowerCase().includes('module')));
 const manual=toPdf(doc(section([heading(),node('pageBreak'),detail()])));
 const manualBlocks=manual.filter(block=>block[meta]);
 assert.ok(manualBlocks.length>0);
 assert.ok(manualBlocks.every(block=>block[meta].containsManualPageBreak));
});
