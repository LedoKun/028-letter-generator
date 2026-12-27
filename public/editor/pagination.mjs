import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { clinicalSectionParts, shouldMoveShortModule, shouldMoveClinicalHeading } from './layout-policy.mjs';
export const PAGE={width:210*96/25.4,height:297*96/25.4,top:34*96/25.4,bottom:30*96/25.4,side:15*96/25.4,gap:24};
const key=new PluginKey('clinicalPagination');
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const TOLERANCE=0.5;
const BODY=PAGE.height-PAGE.top-PAGE.bottom;
function moduleRanges(doc) {
 const positions=new Map(),modules=[];
 doc.descendants((node,pos)=>positions.set(node,pos));
 doc.descendants((node,pos)=>{
  if(node.type.name!=='clinicalSection')return;
  const $pos=doc.resolve(pos);
  for(let d=$pos.depth;d>0;d--)if($pos.node(d).type.name==='clinicalSection')return;
  const parts=clinicalSectionParts(node);
  const range=target=>{
   if(!target)return null;
   const start=positions.get(target);
   return start===undefined?null:{start,end:start+target.nodeSize};
  };
  modules.push({key:modules.length,start:pos,end:pos+node.nodeSize,heading:range(parts.heading),detail:range(parts.detail),explicitBreakBetween:parts.explicitBreakBetween,containsManualPageBreak:parts.containsManualPageBreak,records:[],headingRecords:[],detailRecords:[]});
 });
 return modules;
}
function annotate(records,view) {
 const modules=moduleRanges(view.state.doc);
 for(const record of records) {
  const module=modules.find(module=>record.pos>=module.start&&record.pos<module.end);
  if(!module)continue;
  record.module=module;
  if(record.manual){module.containsManualPageBreak=true;continue;}
  module.records.push(record);
  if(module.heading&&record.pos>=module.heading.start&&record.pos<module.heading.end)module.headingRecords.push(record);
  if(module.detail&&record.pos>=module.detail.start&&record.pos<module.detail.end)module.detailRecords.push(record);
 }
 for(const module of modules) {
  const moduleRecords=module.records;if(!moduleRecords.length)continue;
  module.first=moduleRecords[0];module.first.moduleFirst=true;
  module.height=Math.max(...moduleRecords.map(record=>record.bottom))-Math.min(...moduleRecords.map(record=>record.top));
  const heading=module.headingRecords,detail=module.detailRecords;
  if(heading.length){
   module.headingFirst=heading[0];heading[0].headingFirst=true;
   module.headingTop=Math.min(...heading.map(record=>record.top));
   module.headingBottom=Math.max(...heading.map(record=>record.bottom));
   module.headingHeight=module.headingBottom-module.headingTop;
  }
  if(detail.length){
   module.detailFirst=detail[0];
   module.detailTop=Math.min(...detail.map(record=>record.top));
   module.detailBottom=Math.max(...detail.map(record=>record.bottom));
   module.detailHeight=module.detailBottom-module.detailTop;
   module.firstDetailLineHeight=detail[0].bottom-detail[0].top;
  }
 }
 return records;
}
function tableHeaderFor(view,doc,pos,rowHeight,scale) {
 const $pos=doc.resolve(pos);
 let tableDepth=0;
 for(let depth=$pos.depth;depth>0;depth--)if($pos.node(depth).type.name==='table'){tableDepth=depth;break;}
 if(!tableDepth)return null;
 const table=$pos.node(tableDepth),tablePos=$pos.before(tableDepth),header=table.firstChild;
 const headerPos=tablePos+1;
 if(!header||header.type.name!=='tableRow'||!header.childCount||pos===headerPos)return null;
 for(let index=0;index<header.childCount;index++)if(header.child(index).type.name!=='tableHeader')return null;
 const rect=view.nodeDOM(headerPos)?.getBoundingClientRect(),height=rect?rect.height/scale:0;
 if(!height||rowHeight+height>BODY+0.5)return null;
 return {pos:headerPos,height};
}
function lines(view) {
 const origin=view.dom.getBoundingClientRect().top,scale=Number(view.dom.closest('.document-surface')?.dataset.zoom)||1,records=[];
 view.state.doc.descendants((node,pos)=>{
  if(node.attrs.hidden)return false;
  if(node.type.name==='insertionPoint'||node.attrs.prosePlaceholder&&!node.attrs.writingSpace&&!node.content.size)return false;
  if(node.type.name==='pageBreak'){records.push({pos,top:(view.nodeDOM(pos).getBoundingClientRect().top-origin)/scale,manual:true});return false;}
  if(node.type.name==='clinicalGroup'&&node.attrs.id==='signature'){const r=view.nodeDOM(pos).getBoundingClientRect();let manual=false;node.descendants(child=>{if(child.type.name==='pageBreak')manual=true;});if(!manual&&r.height/scale<=PAGE.height-PAGE.top-PAGE.bottom){records.push({pos,top:(r.top-origin)/scale,bottom:(r.bottom-origin)/scale});return false;}}
  if(node.type.name==='picture'){const r=view.nodeDOM(pos).getBoundingClientRect();records.push({pos,top:(r.top-origin)/scale,bottom:(r.bottom-origin)/scale});return false;}
  if(node.type.name==='tableRow'){
   const r=view.nodeDOM(pos)?.getBoundingClientRect();
   if(r&&r.height/scale<=PAGE.height-PAGE.top-PAGE.bottom){
    const rowHeight=r.height/scale,record={pos,top:(r.top-origin)/scale,bottom:(r.bottom-origin)/scale};
    const tableHeader=tableHeaderFor(view,view.state.doc,pos,rowHeight,scale);
    if(tableHeader)record.tableHeader=tableHeader;
    records.push(record);return false;
   }
  }
  if(!node.isTextblock)return;
  const dom=view.nodeDOM(pos);if(!dom?.getClientRects().length)return false;
  let lastTop=-Infinity;const $pos=view.state.doc.resolve(pos),listStart=['listItem','medicationRow'].includes($pos.parent.type.name)&&$pos.index()===0?$pos.before($pos.depth):null;
  const add=(p,r)=>{const top=(r.top-origin)/scale;if(r.height&&r.width&&Math.abs(top-lastTop)>4){records.push({pos:listStart!==null&&!Number.isFinite(lastTop)?listStart:p,top,bottom:(r.bottom-origin)/scale});lastTop=top;}};
  const walker=document.createTreeWalker(dom,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{acceptNode(n){
   if(n.nodeType===1){if(n.matches('[hidden],.page-spacer,.inline-choice,.field-remove,.editor-dropdown'))return NodeFilter.FILTER_REJECT;if(n.matches('.clinical-field[data-empty="true"]'))return NodeFilter.FILTER_ACCEPT;return NodeFilter.FILTER_SKIP;}
   return NodeFilter.FILTER_ACCEPT;
  }});
  let n;const range=document.createRange();
  while(n=walker.nextNode()) {
   if(n.nodeType===1){add(view.posAtDOM(n,0)-1,n.getBoundingClientRect());continue;}
   const boundaries=Array.from(graphemes.segment(n.data),({index})=>index);
   const length=boundaries.length;
   const measure=index=>{
    range.setStart(n,boundaries[index]);
    range.setEnd(n,boundaries[index+1]??n.length);
    return range.getBoundingClientRect();
   };
   for(let i=0;i<length;){
    const rect=measure(i);
    add(view.posAtDOM(n,boundaries[i]),rect);
    if(!rect.width||!rect.height){i++;continue;}
    if(i===length-1||measure(length-1).top-rect.top<=4*scale)break;
    // Text in a single DOM run advances down the page one line at a time.
    let low=i+1,high=length-1;
    while(low<high){
     const middle=Math.floor((low+high)/2);
     if(measure(middle).top-rect.top>4*scale)high=middle;
     else low=middle+1;
    }
    i=low;
   }
  }
  if(!Number.isFinite(lastTop)) {const r=(dom.querySelector(':scope > br.ProseMirror-trailingBreak')||dom).getBoundingClientRect();records.push({pos:pos+1,top:(r.top-origin)/scale,bottom:(r.bottom-origin)/scale});}
  return false;
 });
 return annotate(records,view);
}
function firstDetailHeight(module) {
 const gap=Math.max(0,module.detailTop-module.headingBottom);
 let detail=module.detailHeight+gap;
 if(module.headingHeight+detail>BODY)detail=module.firstDetailLineHeight+gap;
 return detail;
}
function shortModuleMove(module,top,end) {
 return !!module.first&&shouldMoveShortModule({moduleHeight:module.height,remainingHeight:end-top,pageBodyHeight:BODY,containsManualPageBreak:module.containsManualPageBreak,tolerance:TOLERANCE});
}
function headingMove(module,top,end) {
 if(!module.headingFirst||!module.detailFirst)return false;
 return shouldMoveClinicalHeading({headingHeight:module.headingHeight,firstDetailHeight:firstDetailHeight(module),remainingHeight:end-top,pageBodyHeight:BODY,hasFirstDetail:true,explicitBreakBetween:module.explicitBreakBetween,tolerance:TOLERANCE});
}
function samePage(records) {
 if(!records.length||records.some(record=>!record))return false;
 const page=Math.floor(records[0].top/(PAGE.height+PAGE.gap));
 return records.every(record=>Math.floor(record.top/(PAGE.height+PAGE.gap))===page);
}
function continuationHeaderDom(view,headerPos) {
 const source=view.nodeDOM(headerPos);if(!source||source.nodeType!==1)return null;
 const clone=source.cloneNode(true);
 clone.querySelectorAll('button,.field-tools,.field-remove,.inline-choice').forEach(node=>node.remove());
 clone.querySelectorAll('[contenteditable]').forEach(node=>node.removeAttribute('contenteditable'));
 for(const node of clone.querySelectorAll('[id],[role],[tabindex],[aria-label],[aria-describedby],[aria-controls],[aria-expanded],[data-field-id],[data-occurrence],[data-insertion-point],[data-section-id],[data-medication-row]')){
  for(const attr of ['id','role','tabindex','aria-label','aria-describedby','aria-controls','aria-expanded','data-field-id','data-occurrence','data-insertion-point','data-section-id','data-medication-row'])node.removeAttribute(attr);
 }
 for(const node of clone.querySelectorAll('.clinical-field')){
  node.className='';for(const attr of ['data-status','data-required','data-empty'])node.removeAttribute(attr);
 }
 clone.querySelectorAll('.selectedCell').forEach(node=>node.classList.remove('selectedCell'));
 clone.className='table-continuation-header';clone.setAttribute('contenteditable','false');clone.setAttribute('aria-hidden','true');
 return clone;
}
function decorations(view,breaks,headers=new Map()) {
 const widgets=[];
 for(const [pos,height] of breaks){
  widgets.push(Decoration.widget(pos,()=>{
   const dom=document.createElement('span');dom.className='page-spacer';dom.contentEditable='false';dom.setAttribute('aria-hidden','true');dom.style.height=`${height}px`;return dom;
  },{side:-1,key:`${pos}:${height}`}));
  const header=headers.get(pos);
  if(header)widgets.push(Decoration.widget(pos,()=>{
   const dom=continuationHeaderDom(view,header.pos);
   if(dom)return dom;
   const fallback=document.createElement('span');fallback.className='page-spacer';fallback.contentEditable='false';fallback.setAttribute('aria-hidden','true');fallback.style.height=`${header.height}px`;return fallback;
  },{side:-1,key:`${pos}:${height}:header`}));
 }
 return DecorationSet.create(view.state.doc,widgets);
}
export const Pagination=Extension.create({
 name:'clinicalPagination',addOptions(){return {onLayout:()=>{},continuous:()=>false};},
 addProseMirrorPlugins(){const {onLayout,continuous}=this.options;
 return [new Plugin({key,
  state:{init:()=>DecorationSet.empty,apply:(tr,value)=>tr.getMeta(key)??value.map(tr.mapping,tr.doc)},
  props:{decorations:state=>key.getState(state)},
  view(view){let frame=0,dead=false;
   const apply=(breaks,headers=new Map())=>view.dispatch(view.state.tr.setMeta(key,decorations(view,breaks,headers)).setMeta('addToHistory',false));
   const paginate=()=>{
    if(dead)return;if(view.composing){frame=requestAnimationFrame(paginate);return;}
    apply(new Map(),new Map());
    if(continuous()){onLayout({pages:1,stable:true});return;}
    const breaks=new Map(),headers=new Map();let offset=0,page=0;
    const addBreak=(line,target)=>{
     const top=line.top+offset,height=Math.max(0,target-top);
     breaks.set(line.pos,(breaks.get(line.pos)||0)+height);
     const extra=line.tableHeader?.height||0;
     if(extra)headers.set(line.pos,line.tableHeader);
     offset+=height+extra;
    };
    for(const line of lines(view)) {
     const top=line.top+offset,bottom=(line.bottom??line.top)+offset,end=page*(PAGE.height+PAGE.gap)+PAGE.height-PAGE.bottom;
     if(line.manual||bottom>end+0.5){page++;addBreak(line,page*(PAGE.height+PAGE.gap)+PAGE.top);continue;}
     if(line.moduleFirst&&shortModuleMove(line.module,top,end)){page++;addBreak(line,page*(PAGE.height+PAGE.gap)+PAGE.top);continue;}
     if(line.headingFirst&&headingMove(line.module,top,end)){page++;addBreak(line,page*(PAGE.height+PAGE.gap)+PAGE.top);}
    }
    apply(breaks,headers);
    let attempts=0;
    const refine=()=>{
     if(dead)return;
     if(view.composing){frame=requestAnimationFrame(refine);return;}
     let changed=false,lastBottom=PAGE.top;
     const adjustBreak=(line,target)=>{
      const hasHeader=headers.has(line.pos),headerHeight=hasHeader?(line.tableHeader?.height||0):0;
      const anchor=line.top-headerHeight,delta=target-anchor;
      if(delta<=0)return false;
      breaks.set(line.pos,(breaks.get(line.pos)||0)+delta);
      if(line.tableHeader&&!hasHeader)headers.set(line.pos,line.tableHeader);
      return true;
     };
     for(const line of lines(view)) {
      if(line.manual){lastBottom=Math.max(lastBottom,line.top);continue;}lastBottom=Math.max(lastBottom,line.bottom);
      const page=Math.floor(line.top/(PAGE.height+PAGE.gap));
      const start=page*(PAGE.height+PAGE.gap)+PAGE.top,end=page*(PAGE.height+PAGE.gap)+PAGE.height-PAGE.bottom;
      const hasHeader=headers.has(line.pos),anchor=hasHeader?line.top-(line.tableHeader?.height||0):line.top;
      if(line.moduleFirst&&line.module&&samePage(line.module.records)&&shortModuleMove(line.module,anchor,end)) {
       if(adjustBreak(line,(page+1)*(PAGE.height+PAGE.gap)+PAGE.top)){changed=true;break;}
      }
      if(line.headingFirst&&line.module&&samePage([line.module.headingFirst,line.module.detailFirst])&&headingMove(line.module,anchor,end)) {
       if(adjustBreak(line,(page+1)*(PAGE.height+PAGE.gap)+PAGE.top)){changed=true;break;}
      }
      if(anchor<start-0.5||line.bottom>end+0.5) {
       const target=anchor<start-0.5?start:(page+1)*(PAGE.height+PAGE.gap)+PAGE.top;
       if(adjustBreak(line,target)){changed=true;break;}
      }
     }
     if(changed&&attempts++<12){apply(breaks,headers);frame=requestAnimationFrame(refine);return;}
     const pages=Math.max(1,Math.ceil((lastBottom+PAGE.bottom)/(PAGE.height+PAGE.gap)));
     onLayout({pages,stable:!changed});
    };
    frame=requestAnimationFrame(refine);
   };
   const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(paginate);};
   view.dom.addEventListener('load',schedule,true);window.addEventListener('resize',schedule);document.addEventListener('clinical-layout',schedule);document.fonts.addEventListener('loadingdone',schedule);schedule();
   return {update(v,old){if(!v.state.doc.eq(old.doc))schedule();},destroy(){dead=true;cancelAnimationFrame(frame);view.dom.removeEventListener('load',schedule,true);window.removeEventListener('resize',schedule);document.removeEventListener('clinical-layout',schedule);document.fonts.removeEventListener('loadingdone',schedule);}};
  }
 })];}
});
