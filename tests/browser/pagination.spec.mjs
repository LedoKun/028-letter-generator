import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PAGE={width:210*96/25.4,height:297*96/25.4,top:34*96/25.4,bottom:30*96/25.4,gap:24};
const filler=n=>Array.from({length:n},(_,i)=>`Fictional history line ${i+1} for pagination measurement.`).join('\n');
const baseData={'document.date':'01/02/2026','patient.name':'FICTIONAL PATIENT','patient.identificationNumber':'TEST-ID-001','doctor.en':'TEST DOCTOR','doctor.th':'นพ. ทดสอบ','doctor.license':'12345'};

async function open(page,language='en'){
 await page.clock.install({time:new Date('2026-02-01T03:00:00Z')});
 await page.addInitScript(lang=>localStorage.setItem('documentLanguage',lang),language);
 await page.goto('/referral/');
 await expect(page.locator('.tiptap')).toBeFocused();
 await page.evaluate(()=>document.fonts.ready);
}
async function configure(page,sections,values){
 await page.evaluate(({sections,values})=>{
  if(sections.length)clinical.addSections(sections);
  for(const[id,value]of Object.entries(values))clinical.setValue(id,value);
 },{sections,values});
}
async function settle(page){
 await page.evaluate(()=>new Promise(resolve=>{let frames=0;const step=()=>{if(++frames>=8)resolve();else requestAnimationFrame(step);};requestAnimationFrame(step);}));
 await page.waitForFunction(()=>clinical.layout.stable===true);
 await page.waitForFunction(()=>clinical.layout.pages===0||document.querySelectorAll('.paper-layer > .paper').length===clinical.layout.pages);
}
async function sectionMetrics(page,id){
 return page.evaluate(id=>{
  const PAGE={width:210*96/25.4,height:297*96/25.4,top:34*96/25.4,bottom:30*96/25.4,gap:24};
  const root=document.querySelector('.tiptap'),origin=root.getBoundingClientRect().top,scale=Number(root.closest('.document-surface')?.dataset.zoom)||1;
  const measure=container=>{
   if(!container)return null;
   const rects=[],walker=document.createTreeWalker(container,NodeFilter.SHOW_TEXT),range=document.createRange();
   let node;
   while((node=walker.nextNode())){
    if(node.parentElement.closest('.page-spacer,.inline-choice,.field-remove,.editor-dropdown'))continue;
    if(!node.data.trim())continue;
    range.selectNodeContents(node);
    for(const rect of range.getClientRects())if(rect.width&&rect.height)rects.push(rect);
   }
   if(!rects.length)return null;
   const tops=rects.map(rect=>(rect.top-origin)/scale),bottoms=rects.map(rect=>(rect.bottom-origin)/scale);
   const top=Math.min(...tops),bottom=Math.max(...bottoms);
   const pages=[...new Set(rects.map(rect=>Math.floor(((rect.top-origin)/scale)/(PAGE.height+PAGE.gap))+1))].sort((a,b)=>a-b);
   const inside=rects.every(rect=>{
    const t=(rect.top-origin)/scale,b=(rect.bottom-origin)/scale,page=Math.floor(t/(PAGE.height+PAGE.gap)),start=page*(PAGE.height+PAGE.gap)+PAGE.top,end=page*(PAGE.height+PAGE.gap)+PAGE.height-PAGE.bottom;
    return t>=start-1.5&&b<=end+1.5;
   });
   const page=pages[0],base=(page-1)*(PAGE.height+PAGE.gap);
   return {page,pages,topInPage:top-base,bottomInPage:bottom-base,height:bottom-top,inside};
  };
  const section=root.querySelector(`[data-section-id="${id}"]`);
  if(!section)return null;
  const heading=measure(section.querySelector(':scope > p, :scope > h2'));
  const details=[...section.querySelectorAll(':scope > ul > li')].map(measure);
  return {heading,details,all:measure(section),pages:clinical.layout.pages,text:section.textContent.replace(/\u200B/g,'')};
 },id);
}
async function pdfMetrics(page){
 const bytes=await page.evaluate(async()=>[...new Uint8Array(await(await PdfGenerator.generateBlob(clinical.payload().payload)).arrayBuffer())]);
 const dir=mkdtempSync(path.join(os.tmpdir(),'028-pagination-')),file=path.join(dir,'sample.pdf');
 writeFileSync(file,Buffer.from(bytes));
 try{
  const info=execFileSync('pdfinfo',[file],{encoding:'utf8'}),pages=Number(info.match(/Pages:\s+(\d+)/)[1]);
  const xml=execFileSync('pdftotext',['-bbox-layout',file,'-'],{encoding:'utf8'});
  const decode=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&amp;/g,'&');
  const norm=s=>s.replace(/\s+/g,' ').trim();
  const text=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8'}),normalized=norm(text);
  const byPage=[];let pageIndex=0;const pageSplit=xml.split(/<page /).slice(1);for(const part of pageSplit){pageIndex++;let lm;const lre=/<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/line>/g;while((lm=lre.exec(part))){const words=[...lm[5].matchAll(/<word[^>]*>([\s\S]*?)<\/word>/g)].map(word=>decode(word[1]));byPage.push({page:pageIndex,text:norm(words.join(' '))});}}
  const find=needle=>byPage.find(line=>line.text.includes(norm(needle)))||null;
  const count=needle=>normalized.split(norm(needle)).length-1;
  return {pages,text:normalized,find,count};
 }finally{rmSync(dir,{recursive:true,force:true});}
}

test('P10-A/P10-B: orphaned heading and short Treated HCV module stay together',async({page})=>{
 await open(page);
 await configure(page,['otherHistory','hcvHistory'],{...baseData,'hcv.regimen':'SOF/VEL','hcv.completed':'07/07/2024','history.other':filler(29)});
 await settle(page);
 const metrics=await sectionMetrics(page,'hcvHistory');
 expect(metrics).not.toBeNull();
 expect(metrics.heading).not.toBeNull();
 expect(metrics.details).toHaveLength(2);
 expect(metrics.details[0]).not.toBeNull();
 expect(metrics.details[1]).not.toBeNull();
 expect(metrics.heading.page).toBe(metrics.details[0].page);
 expect(metrics.details[1].page).toBe(metrics.heading.page);
 expect(metrics.all.pages).toHaveLength(1);
 expect(metrics.heading.inside).toBe(true);
 expect(metrics.details.every(detail=>detail.inside)).toBe(true);
 expect(metrics.pages).toBe(2);
 expect(metrics.text.match(/Treated HCV/g)).toHaveLength(1);
 expect(metrics.text.match(/SOF\/VEL/g)).toHaveLength(1);
 const pdf=await pdfMetrics(page);
 expect(pdf.pages).toBe(2);
 const hcvPage=pdf.find('Treated HCV')?.page;
 expect(hcvPage).toBe(pdf.find('SOF/VEL')?.page);
 expect(hcvPage).toBe(pdf.find('07 Jul 2024')?.page);
 expect(pdf.find('07 Jul 2024')).not.toBeNull();
 expect(pdf.count('Treated HCV')).toBe(1);
 expect(pdf.count('SOF/VEL')).toBe(1);
 expect(pdf.count('07 Jul 2024')).toBe(1);
});

test('P10-C: long active-TB module splits naturally with its heading kept with the first detail',async({page})=>{
 await open(page);
 const long=Array.from({length:12},(_,i)=>`Fictional TB detail line ${i+1} for pagination measurement.`).join('\n');
 const tbMarker='END-OF-TB-DETAIL-MARKER';
 const tb={'tbActive.sites':['Pulmonary'],'tbActive.diagnosisDate':'08/2025','tbActive.specimen':'Sputum','tbActive.afb':long,'tbActive.xpert':long,'tbActive.culture':long,'tbActive.dst':long,'tbActive.lpa':long,'tbActive.resistance':'Fictional resistance profile','tbActive.treatmentStart':'09/2025','tbActive.regimen':long,'tbActive.regimenStart':'09/2025','tbActive.phase':'continuation','tbActive.weight':'60','tbActive.imaging':long,'tbActive.response':long,'tbActive.adherence':long,'tbActive.adverseEffects':long,'tbActive.followUp':long+'\n'+tbMarker,'tbActive.nextReview':'03/2026'};
 await configure(page,['otherHistory','tbActive'],{...baseData,'history.other':filler(24),...tb});
 await settle(page);
 const metrics=await sectionMetrics(page,'tbActive');
 expect(metrics).not.toBeNull();
 expect(metrics.heading).not.toBeNull();
 expect(metrics.details.length).toBeGreaterThan(10);
 expect(metrics.heading.page).toBe(metrics.details[0].page);
 expect(metrics.heading.inside).toBe(true);
 expect(metrics.details[0].inside).toBe(true);
 expect(metrics.all.pages.length).toBeGreaterThan(1);
 expect(metrics.text.match(/TB — on treatment/g)).toHaveLength(1);
 expect(await page.evaluate(()=>clinical.layout.stable)).toBe(true);
 const pdf=await pdfMetrics(page);
 const heading=pdf.find('TB — on treatment');
 expect(heading).not.toBeNull();
 expect(pdf.pages).toBeGreaterThan(1);
 expect(pdf.find('Fictional TB detail line 1 for pagination measurement')?.page).toBe(heading.page);
 expect(pdf.find(tbMarker)).not.toBeNull();
 expect(pdf.find(tbMarker).page).toBeGreaterThan(heading.page);
 expect(pdf.count('TB — on treatment')).toBe(1);
});

test('P10-D: heading-only module remains visible without an artificial detail or page break',async({page})=>{
 await open(page);
 await configure(page,['otherHistory','hbv'],{...baseData,'history.other':filler(29)});
 await settle(page);
 const metrics=await sectionMetrics(page,'hbv');
 expect(metrics).not.toBeNull();
 expect(metrics.heading).not.toBeNull();
 expect(metrics.details).toHaveLength(0);
 expect(metrics.heading.inside).toBe(true);
 expect(metrics.heading.page).toBe(1);
 expect(metrics.pages).toBe(2);
 expect(metrics.text.match(/HBV Co-infection/g)).toHaveLength(1);
 const pdf=await pdfMetrics(page);
 expect(pdf.pages).toBe(2);
 expect(pdf.find('HBV Co-infection')?.page).toBe(1);
 expect(pdf.count('HBV Co-infection')).toBe(1);
});

test('P10-E: clinician-authored page break remains authoritative between heading and detail',async({page})=>{
 await open(page);
 await configure(page,['otherHistory','hcvHistory'],{...baseData,'hcv.regimen':'SOF/VEL','hcv.completed':'07/07/2024','history.other':filler(29)});
 await settle(page);
 await page.evaluate(()=>{
  const editor=clinical.editor;let sectionPos=-1;
  editor.state.doc.descendants((node,pos)=>{if(node.type.name==='clinicalSection'&&node.attrs.id==='hcvHistory')sectionPos=pos;});
  const section=editor.state.doc.nodeAt(sectionPos);let offset=sectionPos+1,insertPos=-1;
  for(let i=0;i<section.childCount;i++){const child=section.child(i);if(child.type.name==='bulletList'){insertPos=offset;break;}offset+=child.nodeSize;}
  if(insertPos<0)throw new Error('Missing Treated HCV detail list');
  editor.view.dispatch(editor.state.tr.insert(insertPos,editor.schema.nodes.pageBreak.create()));
 });
 await settle(page);
 const metrics=await sectionMetrics(page,'hcvHistory');
 expect(metrics.heading).not.toBeNull();
 expect(metrics.details[0]).not.toBeNull();
 expect(metrics.heading.page).toBeLessThan(metrics.details[0].page);
 expect(metrics.details[0].page).toBe(metrics.heading.page+1);
 await expect(page.locator('.tiptap [data-page-break]')).toHaveCount(1);
 expect(await page.evaluate(()=>clinical.layout.stable)).toBe(true);
 const pdf=await pdfMetrics(page);
 const heading=pdf.find('Treated HCV');
 const detail=pdf.find('SOF/VEL');
 expect(heading).not.toBeNull();
 expect(detail).not.toBeNull();
 expect(heading.page).toBeLessThan(detail.page);
 expect(detail.page).toBe(heading.page+1);
 expect(pdf.find('07 Jul 2024')?.page).toBe(detail.page);
 expect(pdf.count('Treated HCV')).toBe(1);
});

test('P10-F: oversized first detail splits naturally without a repagination loop',async({page})=>{
 await open(page);
 await configure(page,['otherHistory'],{...baseData,'history.other':filler(50)});
 await settle(page);
 const metrics=await sectionMetrics(page,'otherHistory');
 expect(metrics).not.toBeNull();
 expect(metrics.heading).not.toBeNull();
 expect(metrics.details[0]).not.toBeNull();
 expect(metrics.heading.page).toBe(metrics.details[0].page);
 expect(metrics.heading.inside).toBe(true);
 expect(metrics.details[0].inside).toBe(true);
 expect(metrics.all.pages.length).toBeGreaterThan(1);
 expect(metrics.pages).toBeLessThan(15);
 expect(await page.evaluate(()=>clinical.layout.stable)).toBe(true);
 const pdf=await pdfMetrics(page);
 expect(pdf.pages).toBeGreaterThan(1);
 expect(pdf.find('Other Medical History')?.page).toBe(pdf.find('Fictional history line 1')?.page);
 expect(pdf.count('Other Medical History')).toBe(1);
 expect(pdf.find('Fictional history line 50 for pagination measurement')).not.toBeNull();
 expect(pdf.find('Fictional history line 50 for pagination measurement').page).toBeGreaterThan(pdf.find('Other Medical History').page);
});

test('P10-G: removing earlier content reflows moved clinical modules back to earlier pages',async({page})=>{
 await open(page);
 await configure(page,['otherHistory','hcvHistory'],{...baseData,'hcv.regimen':'SOF/VEL','hcv.completed':'07/07/2024','history.other':filler(80)});
 await settle(page);
 const before=await sectionMetrics(page,'hcvHistory');
 expect(before).not.toBeNull();
 const pdfBefore=await pdfMetrics(page);
 await page.evaluate(()=>clinical.setValue('history.other','Fictional history line 1.'));
 await settle(page);
 const after=await sectionMetrics(page,'hcvHistory');
 expect(after).not.toBeNull();
 expect(after.heading.page).toBeLessThan(before.heading.page);
 expect(after.pages).toBeLessThan(before.pages);
 expect(after.heading.page).toBe(after.details[0].page);
 expect(after.details[1].page).toBe(after.heading.page);
 expect(after.heading.inside).toBe(true);
 expect(await page.evaluate(()=>clinical.layout.stable)).toBe(true);
 const pdfAfter=await pdfMetrics(page);
 expect(pdfAfter.pages).toBeLessThan(pdfBefore.pages);
 expect(pdfAfter.find('Treated HCV')?.page).toBe(pdfAfter.find('SOF/VEL')?.page);
 expect(pdfAfter.find('Treated HCV')?.page).toBe(pdfAfter.find('07 Jul 2024')?.page);
});

test('P10-H: Thai IME composition near a page boundary commits without loss or duplication',async({page,browserName})=>{
 test.skip(browserName!=='chromium','Native composition protocol is Chromium-specific.');
 await open(page,'th');
 await configure(page,['otherHistory'],{...baseData,'history.other':filler(28)});
 await settle(page);
 const before=await page.evaluate(()=>clinical.editor.state.doc.firstChild.attrs.values['history.other'].value);
 await page.evaluate(()=>{
  const editor=clinical.editor;let pos=-1;
  editor.state.doc.descendants((node,posInDoc)=>{if(node.type.name==='field'&&node.attrs.id==='history.other')pos=posInDoc+node.nodeSize-1;});
  if(pos<0)throw new Error('Missing history field');
  editor.commands.setTextSelection(pos);editor.view.focus();
 });
 const cdp=await page.context().newCDPSession(page);
 const thai='น้ำหนักสำหรับ';
 await cdp.send('Input.imeSetComposition',{text:'น้ำ',selectionStart:3,selectionEnd:3});
 await cdp.send('Input.imeSetComposition',{text:thai,selectionStart:thai.length,selectionEnd:thai.length});
 await cdp.send('Input.insertText',{text:thai});
 await page.keyboard.press('Tab');
 await settle(page);
 const after=await page.evaluate(()=>clinical.editor.state.doc.firstChild.attrs.values['history.other'].value);
 expect(after.startsWith(before)).toBe(true);
 expect(after.slice(before.length)).toBe(thai);
 expect(after.split(thai)).toHaveLength(2);
 expect(await page.evaluate(()=>clinical.layout.stable)).toBe(true);
 expect(await page.evaluate(()=>clinical.layout.pages)).toBeGreaterThan(1);
});

test('P10-I: zoom and Page Layout / Continuous View switching preserve canonical content',async({page})=>{
 await open(page);
 await configure(page,['otherHistory','hcvHistory'],{...baseData,'hcv.regimen':'SOF/VEL','hcv.completed':'07/07/2024','history.other':filler(29)});
 await settle(page);
 const before=await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON())),pdf=await page.evaluate(()=>JSON.stringify(clinical.payload().payload)),pages=await page.evaluate(()=>clinical.layout.pages);
 await page.getByLabel('Editor view',{exact:true}).selectOption('continuous');
 await expect(page.locator('.document-surface')).toHaveClass(/continuous-view/);
 await page.waitForFunction(()=>clinical.layout.stable===true);
 expect(await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()))).toBe(before);
 expect(await page.evaluate(()=>JSON.stringify(clinical.payload().payload))).toBe(pdf);
 await page.getByLabel('Editor view',{exact:true}).selectOption('pages');
 await expect(page.locator('.document-surface')).not.toHaveClass(/continuous-view/);
 await settle(page);
 expect(await page.evaluate(()=>clinical.layout.pages)).toBe(pages);
 expect(await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()))).toBe(before);
 const slider=page.getByRole('slider',{name:'Document zoom',exact:true});
 await slider.evaluate(input=>{input.value='150';input.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.waitForFunction(()=>clinical.layout.stable===true);
 expect(await page.evaluate(()=>clinical.layout.pages)).toBe(pages);
 expect(await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()))).toBe(before);
 expect(await page.getByRole('button',{name:'Undo',exact:true}).count()).toBe(1);
 expect(await page.getByRole('button',{name:'Redo',exact:true}).count()).toBe(1);
});

test('P10-J: closing and signature group remain intact on the final page without footer overlap',async({page})=>{
 await open(page);
 await configure(page,['otherHistory','hcvHistory','admission','financial','lab','attachments'],{...baseData,'hcv.regimen':'SOF/VEL','hcv.completed':'07/07/2024','history.other':filler(29),'attachments.other':'Fictional enclosure'});
 await settle(page);
 const metrics=await page.evaluate(()=>{
  const PAGE={height:297*96/25.4,top:34*96/25.4,bottom:30*96/25.4,gap:24};
  const root=document.querySelector('.tiptap'),origin=root.getBoundingClientRect().top,group=root.querySelector('[data-clinical-group="signature"]'),range=document.createRange(),rects=[];
  const walker=document.createTreeWalker(group,NodeFilter.SHOW_TEXT);let node;
  while((node=walker.nextNode())){if(node.parentElement.closest('.page-spacer,.inline-choice,.field-remove'))continue;if(!node.data.trim())continue;range.selectNodeContents(node);for(const rect of range.getClientRects())if(rect.width&&rect.height)rects.push(rect);}
  const pages=[...new Set(rects.map(rect=>Math.floor((rect.top-origin)/(PAGE.height+PAGE.gap))+1))].sort((a,b)=>a-b);
  const inside=rects.every(rect=>{const t=rect.top-origin,b=rect.bottom-origin,page=Math.floor(t/(PAGE.height+PAGE.gap)),start=page*(PAGE.height+PAGE.gap)+PAGE.top,end=page*(PAGE.height+PAGE.gap)+PAGE.height-PAGE.bottom;return t>=start-1.5&&b<=end+1.5;});
  return {pages,inside,text:group.textContent.replace(/\u200B/g,''),layoutPages:clinical.layout.pages};
 });
 expect(metrics.pages).toHaveLength(1);
 expect(metrics.inside).toBe(true);
 expect(metrics.pages[0]).toBe(metrics.layoutPages);
 expect(metrics.text).toContain('Yours faithfully,');
 expect(metrics.text).toContain('Medical licence number: 12345');
 const pdf=await pdfMetrics(page);
 expect(pdf.find('Yours faithfully,')).not.toBeNull();
 expect(pdf.find('Medical licence number: 12345')).not.toBeNull();
 expect(pdf.find('Yours faithfully,')?.page).toBe(pdf.pages);
 expect(pdf.count('Yours faithfully,')).toBe(1);
});
