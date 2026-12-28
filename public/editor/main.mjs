import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import { TableKit } from '@tiptap/extension-table';
import { closeHistory } from '@tiptap/pm/history';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { EditorState, Selection, TextSelection } from '@tiptap/pm/state';
import { DOMSerializer } from '@tiptap/pm/model';
import { TEMPLATE_NAMES, definition, label } from './fields.mjs';
import { INSERT_BLOCKS, TEMPLATE_PRESETS, createDocument, buildBlock, medicationRow, referralPoint, sectionDefaults, availableBlocks } from './templates.mjs';
import { hydrate, sessionOf, valueOf, displayValue, normalise, recalculate, validateDocument, walk, newId } from './model.mjs';
import { SessionData, TemplateText, LocalizedSuffix, Field, Phrase, ClinicalSection, ClinicalGroup, MedicationRow, BodyText, PageBreak, Picture, InsertionPoint, LayoutAttributes, FieldBehaviour, activeField, fieldsInOrder, focusField, focusStop, focusInitialField, moveField, updateSession, commitField } from './nodes.mjs';
import { PatientSession, patchSession } from './session.mjs';
import { Pagination, PAGE } from './pagination.mjs';
import { officialHeader, officialFooter } from './official.mjs';
import { toPdf } from './pdf.mjs';
import { readPicture, PICTURE_LIMITS } from './pictures.mjs';
import { clearInlineFormatting, convertSectionToPlainText, findProse, removeListFormatting, resetParagraphFormatting } from './commands.mjs';
import { FormattingMarks, isFormattingMarksVisible, toggleFormattingMarks } from './formatting-marks.mjs';
import { fetchSnapshot, patientImportValues, fetchPrintout, cumulativeInvestigations, cumulativeTable } from './patient-data.mjs';
import { validHn } from './clinical-rules.mjs';
import { clearLegacyPatientStore, displayDate, formatTimestampLocal } from './dates.mjs';
import { templateStorage, validateTemplate, TEMPLATE_LIMIT, templateDocumentType, migratedTemplateId } from './template-store.mjs';
const app=document.querySelector('#app');
const routes={referral:'/referral/index.html',medical:'/medical-certificate/index.html',medication:'/certificate-medication-letter/index.html',freeform:'/free-form-letter/index.html'};
const UI={clear:['ล้างข้อมูลในเอกสาร','Clear Form'],preview:['ดูตัวอย่าง PDF','PDF Preview'],print:['พิมพ์','Print'],download:['ดาวน์โหลด PDF','Download PDF'],undo:['ย้อนกลับ','Undo'],redo:['ทำซ้ำ','Redo'],help:['แป้นพิมพ์ลัด','Keyboard Shortcuts'],close:['ปิด','Close'],remove:['นำออก','Remove'],up:['ขึ้น','Move Up'],down:['ลง','Move Down'],restore:['คืนค่า','Restore'],add:['เพิ่ม','Add']};
let editor,language='th',dirty=false,baseline='',busy=false,zoom=100,continuous=false,layout={pages:1,stable:true},pagesLayer,banner,opening=0,sectionControlHost=null,toastHost=null,initialFocus=false;
const sectionControlButtons=new Map();
const patientMemory=new PatientSession();
let patientLookupEnabled=false,patientSnapshot=null,patientRequest=null,patientDialog=null,patientReference=null,patientHn='',patientStatus='';
let printoutRequest=null,printoutModule=null;
let templateMode=null,templates=[];
try{language=localStorage.getItem('documentLanguage')==='en'?'en':'th';}catch{}
clearLegacyPatientStore();
const tr=(th,en)=>en;
const ui=id=>label(UI[id],'en');
function el(tag,attrs={},children=[]) {
 const node=document.createElement(tag);
 for(const [key,value]of Object.entries(attrs))if(key.startsWith('on'))node.addEventListener(key.slice(2).toLowerCase(),value);else if(value!==null&&value!==undefined&&value!==false){if(key==='class')node.className=value;else if(key==='value')node.value=value;else node.setAttribute(key,value===true?'':String(value));}
 for(const child of (Array.isArray(children)?children:[children]))if(child!==null&&child!==undefined)node.append(child instanceof Node?child:document.createTextNode(String(child)));
 return node;
}
function button(text,fn,attrs={}){return el('button',{type:'button',onclick:fn,...attrs},text);}
function doctorPreferences(){
 try{const raw=JSON.parse(localStorage.getItem('sharedDoctorInfo')||'{}');return {'doctor.th':String(raw.sharedDoctorNameThai||''),'doctor.en':String(raw.sharedDoctorNameEnglish||''),'doctor.license':String(raw.sharedMedicalLicense||'')};}catch{return {};}
}
function saveDoctorPreferences(){const s=sessionOf(editor.state.doc);try{localStorage.setItem('sharedDoctorInfo',JSON.stringify({sharedDoctorNameThai:valueOf(s,'doctor.th'),sharedDoctorNameEnglish:valueOf(s,'doctor.en'),sharedMedicalLicense:valueOf(s,'doctor.license')}));}catch{}}
function setLanguage(next){
 document.querySelector('.editor-dropdown')?.close(false);
 language=next;document.documentElement.lang='en';
 try{localStorage.setItem('documentLanguage',language);}catch{}
 if(editor){commitField(editor);updateSession(editor,s=>{for(const [id,labels]of Object.entries({'document.addressee':{th:'เจ้าหน้าที่ผู้เกี่ยวข้อง',en:'Whom It May Concern'},'attachments.lab':{th:'ผลตรวจทางห้องปฏิบัติการล่าสุด',en:'Latest laboratory results'}}))if(s.values[id]?.status==='default')s.values[id].value=labels[language];return {...s,language};});editor.setOptions({editorProps:{attributes:{...editor.options.editorProps.attributes,lang:language}}});renderToolbar();syncSectionControls();}
}
function defaultTemplateName(template, language = 'th') {
 return `Default ${language === 'th' ? 'Thai' : 'English'} ${label(TEMPLATE_NAMES[template], 'en')}`;
}
function templateSelector(){
 const {template,preset}=sessionOf(editor.state.doc);
 return el('select',{class:'template-selector','aria-label':'Document template',onchange:event=>navigate(event.target.value)},[
  ...Object.entries(TEMPLATE_NAMES).map(([id,names])=>el('option',{value:id,selected:!preset&&template===id},label(names,'en'))),
  el('optgroup',{label:'Referral presets'},Object.values(TEMPLATE_PRESETS).map(item=>el('option',{value:item.id,selected:preset===item.id},item.name))),
 ]);
}
function templateModeBar(){
 const status=el('span',{class:'template-mode-status'},`Editing template: ${templateMode.name}`);
 const save=templateMode.id?[button('Save',()=>saveTemplate(false),{class:'primary','data-template-save':''})]:[];
 return el('div',{class:'template-mode-bar'},[status,button('Cancel',leaveTemplate,{'data-template-cancel':''}),...save,button('Save as new',()=>saveTemplate(true),{'data-template-save-new':'',class:templateMode.id?'':'primary'})]);
}
function letterLanguageSelector(){return el('select',{class:'document-language','aria-label':'Letter language',onchange:e=>setLanguage(e.target.value)},[el('option',{value:'en',selected:language==='en'},'English letter'),el('option',{value:'th',selected:language==='th'},'Thai letter')]);}
function toolbarBrand(){return el('div',{class:'toolbar-brand',title:'Clinical Documents'},[el('img',{src:'/media/favicon/android-chrome-192x192.png',alt:'Clinical Documents'})]);}
function separator(){return el('span',{class:'toolbar-separator','aria-hidden':'true'});}
function templateAtPath(path){return Object.keys(routes).find(id=>[routes[id],routes[id].replace('index.html',''),routes[id].replace('/index.html','')].includes(path))||'referral';}
function focusDocumentTitle(){if(!editor||templateMode)return false;const entry=fieldsInOrder(editor).find(field=>field.node.attrs.id==='document.title');if(!entry)return false;focusField(editor,entry,false);return true;}
function navigate(selection){
 const preset=TEMPLATE_PRESETS[selection],template=preset?.template??selection;
 if(!Object.hasOwn(routes,template))return;
 history.pushState({preset:preset?.id??null},'',routes[template]);
 openTemplate(template,false,null,preset?.id);
}
function openTemplateAtLocation(){
 const template=templateAtPath(location.pathname),preset=history.state?.preset;
 return openTemplate(template,false,null,TEMPLATE_PRESETS[preset]?.template===template?preset:null);
}
function selectControl(name,options,fn){const select=el('select',{'aria-label':name,onchange:e=>fn(e.target.value)},options.map(([value,text])=>el('option',{value},text)));return select;}
function format(text,command,title){return button(text,()=>editor.chain().focus()[command]().run(),{title,onmousedown:e=>e.preventDefault(),'aria-label':title,'data-command':command,'aria-pressed':editor?.isActive(command.replace('toggle','').toLowerCase())||false});}
function icon(paths){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');for(const [key,value]of Object.entries({viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true,focusable:false}))svg.setAttribute(key,value);for(const d of paths){const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',d);svg.append(path);}return svg;}

let tableTrigger=null;
function tableContext(){
 if(!editor)return null;
 const {selection}=editor.state;
 if(selection.node?.type.name==='table')return {pos:selection.from,node:selection.node};
 const $from=selection.$anchorCell||selection.$from;
 for(let depth=$from.depth;depth>0;depth--)if($from.node(depth).type.name==='table')return {pos:$from.before(depth),node:$from.node(depth)};
 return null;
}
function activeTableCell(){
 const context=tableContext();if(!context)return null;
 const {selection}=editor.state,map=TableMap.get(context.node),tableStart=context.pos+1;
 let anchorPos=null,headPos=null;
 if(selection instanceof CellSelection){anchorPos=selection.$anchorCell.pos;headPos=selection.$headCell.pos;}
 else if(selection.node?.type.name==='table'){anchorPos=headPos=tableStart+map.map[0];}
 else for(let depth=selection.$from.depth;depth>0;depth--){const role=selection.$from.node(depth).type.spec.tableRole;if(role==='cell'||role==='header_cell'){anchorPos=headPos=selection.$from.before(depth);break;}}
 if(anchorPos===null)return null;
 const anchorOffset=anchorPos-tableStart,headOffset=headPos-tableStart;
 if(anchorOffset<0||headOffset<0)return null;
 const rect=map.rectBetween(anchorOffset,headOffset),anchorRect=map.findCell(anchorOffset);
 return {...context,map,tableStart,anchorPos,headPos,cellPos:anchorPos,rect,anchorRect,row:rect.top,col:rect.left,isRowSelection:selection instanceof CellSelection&&selection.isRowSelection(),isColSelection:selection instanceof CellSelection&&selection.isColSelection()};
}
function setEditorSelection(selection,close=false){
 let tr=editor.state.tr.setSelection(selection).scrollIntoView();
 if(close)tr=closeHistory(tr);
 editor.view.dispatch(tr);editor.view.focus();return true;
}
function tableSelection(kind){
 const cell=activeTableCell();if(!cell)return false;
 const doc=editor.state.doc,$anchor=doc.resolve(cell.anchorPos);
 let selection;
 if(kind==='row')selection=CellSelection.rowSelection($anchor);
 else if(kind==='column')selection=CellSelection.colSelection($anchor);
 else if(kind==='table'){const first=cell.tableStart+cell.map.map[0],last=cell.tableStart+cell.map.map[cell.map.map.length-1];selection=CellSelection.create(doc,first,last);}
 else selection=CellSelection.create(doc,cell.anchorPos,cell.anchorPos);
 return setEditorSelection(selection,kind==='table');
}
function selectEntireTable(){return tableSelection('table');}
function selectTableCellAt(row,col){
 const context=tableContext();if(!context)return false;
 const map=TableMap.get(context.node),tableStart=context.pos+1;
 const r=Math.max(0,Math.min(row,map.height-1)),c=Math.max(0,Math.min(col,map.width-1));
 const pos=tableStart+map.map[r*map.width+c];
 return setEditorSelection(TextSelection.near(editor.state.doc.resolve(pos+1),1));
}
function insertTableRow(direction){
 const cell=activeTableCell();if(!cell)return false;
 const row=direction==='above'?cell.rect.top:cell.rect.bottom,column=cell.rect.left;
 const ok=editor.chain().focus()[direction==='above'?'addRowBefore':'addRowAfter']().run();
 if(!ok){setTableDialogStatus('The row could not be inserted here.');return false;}
 selectTableCellAt(row,column);return true;
}
function insertTableColumn(direction){
 const cell=activeTableCell();if(!cell)return false;
 const column=direction==='left'?cell.rect.left:cell.rect.right,row=cell.rect.top;
 const ok=editor.chain().focus()[direction==='left'?'addColumnBefore':'addColumnAfter']().run();
 if(!ok){setTableDialogStatus('The column could not be inserted here.');return false;}
 selectTableCellAt(row,column);return true;
}
function deleteEntireTable(){
 const context=tableContext();if(!context)return false;
 editor.view.dispatch(closeHistory(editor.state.tr));
 let ok=editor.can().deleteTable()&&editor.chain().focus().deleteTable().run();
 if(!ok){editor.view.dispatch(editor.state.tr.delete(context.pos,context.pos+context.node.nodeSize).scrollIntoView());ok=true;}
 editor.view.focus();return ok;
}
function deleteTableRow(){
 const cell=activeTableCell();if(!cell)return false;
 if(cell.isColSelection&&!cell.isRowSelection){setTableDialogStatus('Select a row or cell to delete a row.');return false;}
 if(cell.rect.top===0&&cell.rect.bottom===cell.map.height){const ok=deleteEntireTable();if(ok)closeTableDialog();return ok;}
 const ok=editor.chain().focus().deleteRow().run();
 if(!ok){setTableDialogStatus('This row could not be deleted.');return false;}
 selectTableCellAt(cell.rect.top,cell.rect.left);return true;
}
function deleteTableColumn(){
 const cell=activeTableCell();if(!cell)return false;
 if(cell.isRowSelection&&!cell.isColSelection){setTableDialogStatus('Select a column or cell to delete a column.');return false;}
 if(cell.rect.left===0&&cell.rect.right===cell.map.width){const ok=deleteEntireTable();if(ok)closeTableDialog();return ok;}
 const ok=editor.chain().focus().deleteColumn().run();
 if(!ok){setTableDialogStatus('This column could not be deleted.');return false;}
 selectTableCellAt(cell.rect.top,cell.rect.left);return true;
}
function exitTable(direction){
 const context=tableContext();if(!context)return false;
 const doc=editor.state.doc;
 if(direction>0){
  const pos=Math.min(context.pos+context.node.nodeSize,doc.content.size),$pos=doc.resolve(pos);
  let selection=Selection.findFrom($pos,1,true);
  if(!selection&&$pos.parent.canReplaceWith($pos.index(),$pos.index(),editor.schema.nodes.paragraph)){
   const tr=closeHistory(editor.state.tr).insert(pos,editor.schema.nodes.paragraph.create());
   tr.setSelection(TextSelection.create(tr.doc,pos+1));editor.view.dispatch(tr.scrollIntoView());editor.view.focus();return true;
  }
  if(selection){editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView());editor.view.focus();return true;}
  return false;
 }
 const $pos=doc.resolve(context.pos);
 let selection=Selection.findFrom($pos,-1,true);
 if(selection){editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView());editor.view.focus();return true;}
 if($pos.parent.canReplaceWith($pos.index(),$pos.index(),editor.schema.nodes.paragraph)){
  const tr=closeHistory(editor.state.tr).insert(context.pos,editor.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc,context.pos+1));editor.view.dispatch(tr.scrollIntoView());editor.view.focus();return true;
 }
 return false;
}
function navigateTable(direction){
 if(!editor||!tableContext())return false;
 const moved=direction>0?editor.commands.goToNextCell():editor.commands.goToPreviousCell();
 if(moved)return true;
 return exitTable(direction);
}
const TableNavigation=Extension.create({
 name:'tableNavigation',priority:1100,
 addKeyboardShortcuts(){return {Tab:()=>navigateTable(1),'Shift-Tab':()=>navigateTable(-1)};},
});
function currentTableDialog(){return document.querySelector('.editor-dropdown[data-table-dialog]');}
function setTableDialogStatus(message){const status=currentTableDialog()?.querySelector('.table-tool-status');if(status)status.textContent=message||'';}
function closeTableDialog(focus=false){const node=currentTableDialog();if(node)node.close(focus);}
function syncTableTrigger(){
 if(!tableTrigger)return;
 if(!editor||document.querySelector('dialog[open]')){tableTrigger.hidden=true;return;}
 const cell=activeTableCell();
 if(!cell){tableTrigger.hidden=true;const dialog=currentTableDialog();if(dialog?.dataset.hasTable==='true')dialog.close(false);return;}
 const dom=editor.view.nodeDOM(cell.cellPos);
 if(!dom||typeof dom.getBoundingClientRect!=='function'){tableTrigger.hidden=true;return;}
 const rect=dom.getBoundingClientRect();
 if(!rect.width&&!rect.height){tableTrigger.hidden=true;return;}
 const toolbarBottom=document.querySelector('#toolbar').getBoundingClientRect().bottom;
 const width=tableTrigger.offsetWidth||62,height=tableTrigger.offsetHeight||28;
 tableTrigger.hidden=false;
 tableTrigger.style.left=Math.min(window.innerWidth-width-8,Math.max(8,rect.right+6))+'px';
 tableTrigger.style.top=Math.max(toolbarBottom+4,Math.min(window.innerHeight-height-8,rect.top))+'px';
 const dialog=currentTableDialog();if(dialog?.reposition)dialog.reposition();
}
function initTableTrigger(){
 tableTrigger=button('Table',()=>openTableDialog(tableTrigger),{class:'table-context-trigger',hidden:true,'aria-haspopup':'dialog','data-table-context':'',title:'Edit table',onmousedown:event=>event.preventDefault()});
 app.append(tableTrigger);
 editor.on('destroy',()=>{if(tableTrigger){tableTrigger.remove();tableTrigger=null;}});
 syncTableTrigger();
}
function tableToolGroup(label,buttons){return el('div',{class:'table-tool-group'},[el('h3',{class:'table-tool-heading'},label),el('div',{class:'table-tool-buttons'},buttons)]);}
function hasTableClipboardSelection(){const {selection}=editor.state;return selection instanceof CellSelection||!selection.empty;}
async function writeSelectionToClipboard(mode){
 if(!editor||!hasTableClipboardSelection()){setTableDialogStatus('Select cells, a row, a column or the table first.');return false;}
 const selection=editor.state.selection;
 editor.view.focus();
 let copied=false;
 try{copied=document.execCommand('copy');}catch{copied=false;}
 if(!copied){
  try{
   const {dom,text}=editor.view.serializeForClipboard(selection.content());
   if(navigator.clipboard?.write&&typeof ClipboardItem!=='undefined'){
    const items={};items['text/html']=new Blob([dom.innerHTML],{type:'text/html'});items['text/plain']=new Blob([text],{type:'text/plain'});
    await navigator.clipboard.write([new ClipboardItem(items)]);copied=true;
   }else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);copied=true;}
  }catch{copied=false;}
 }
 if(!copied){
  setTableDialogStatus(mode==='cut'?'Cut is unavailable here. Press Ctrl+X (or Cmd+X); nothing was removed.':'Copy is unavailable here. Press Ctrl+C (or Cmd+C).');
  return false;
 }
 if(mode==='cut'){
  if(!editor.state.selection.eq(selection)){setTableDialogStatus('Copied selected table content; selection changed, nothing was removed.');return false;}
  editor.view.dispatch(editor.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent','cut'));
  setTableDialogStatus('Cut selected table content.');
 }else setTableDialogStatus('Copied selected table content.');
 return true;
}
function clipboardReadTimeout(promise,ms=1500){return Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Clipboard request timed out')),ms))]);}
async function pasteTableClipboard(){
 if(!editor||!tableContext())return false;
 editor.view.focus();let html='',text='';
 try{
  if(!navigator.clipboard?.read)throw new Error('Structured clipboard read unavailable');
  const items=await clipboardReadTimeout(navigator.clipboard.read());
  for(const item of items){
   if(!html&&item.types.includes('text/html'))html=await clipboardReadTimeout(item.getType('text/html').then(blob=>blob.text()));
   if(!text&&item.types.includes('text/plain'))text=await clipboardReadTimeout(item.getType('text/plain').then(blob=>blob.text()));
  }
 }catch{
  setTableDialogStatus('Paste is unavailable here. Press Ctrl+V (or Cmd+V) to paste.');return false;
 }
 if(!html&&!text){setTableDialogStatus('Clipboard is empty.');return false;}
 if(html){
  const data=new DataTransfer();data.setData('text/html',html);if(text)data.setData('text/plain',text);
  const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:data});
  editor.view.dom.dispatchEvent(event);
 }else editor.view.pasteText(text);
 setTableDialogStatus('Pasted from clipboard.');return true;
}
function openTableDialog(trigger){
 let node=null;const controls={};
 const statusNode=el('p',{class:'table-tool-status',role:'status','aria-live':'polite'});
 const refresh=()=>{
  if(!node||!node.isConnected||!editor)return;
  const cell=activeTableCell(),inTable=!!cell,selection=editor.state.selection;
  const copyable=inTable&&(selection instanceof CellSelection||!selection.empty);
  controls.insert.disabled=inTable;
  for(const key of ['cell','row','column','table','insert-above','insert-below','insert-left','insert-right','delete-table','paste'])if(controls[key])controls[key].disabled=!inTable;
  const pureColumn=!!cell&&cell.isColSelection&&!cell.isRowSelection,pureRow=!!cell&&cell.isRowSelection&&!cell.isColSelection;
  if(controls['delete-row'])controls['delete-row'].disabled=!inTable||pureColumn;
  if(controls['delete-column'])controls['delete-column'].disabled=!inTable||pureRow;
  if(controls.copy)controls.copy.disabled=!copyable;
  if(controls.cut)controls.cut.disabled=!copyable;
  node.dataset.hasTable=inTable?'true':'false';
 };
 const invoke=fn=>event=>{
  event?.preventDefault?.();statusNode.textContent='';
  const result=fn();
  if(result&&typeof result.then==='function')return result.then(()=>{refresh();if(node?.isConnected)node.reposition?.();return result;});
  refresh();if(node?.isConnected)node.reposition?.();return result;
 };
 const actionButton=(name,label,fn,attrs={})=>{const control=button(label,invoke(fn),{onmousedown:event=>event.preventDefault(),...attrs});controls[name]=control;return control;};
 const content=el('div',{class:'table-tools'},[
  actionButton('insert','Insert table',()=>{closeTableDialog(false);insertTable();editor?.view.focus();return true;},{class:'table-insert'}),
  tableToolGroup('Select',[
   actionButton('cell','Cell',()=>tableSelection('cell')),
   actionButton('row','Row',()=>tableSelection('row')),
   actionButton('column','Column',()=>tableSelection('column')),
   actionButton('table','Table',()=>selectEntireTable()),
  ]),
  tableToolGroup('Rows',[
   actionButton('insert-above','Insert above',()=>insertTableRow('above')),
   actionButton('insert-below','Insert below',()=>insertTableRow('below')),
   actionButton('delete-row','Delete row',()=>deleteTableRow(),{class:'danger'}),
  ]),
  tableToolGroup('Columns',[
   actionButton('insert-left','Insert left',()=>insertTableColumn('left')),
   actionButton('insert-right','Insert right',()=>insertTableColumn('right')),
   actionButton('delete-column','Delete column',()=>deleteTableColumn(),{class:'danger'}),
  ]),
  tableToolGroup('Clipboard',[
   actionButton('copy','Copy',()=>writeSelectionToClipboard('copy')),
   actionButton('cut','Cut',()=>writeSelectionToClipboard('cut')),
   actionButton('paste','Paste',()=>pasteTableClipboard()),
  ]),
 ]);
 const deleteButton=button('Delete entire table',invoke(()=>{const ok=deleteEntireTable();if(ok){node?.close(false);editor?.view.focus();}else setTableDialogStatus('The table could not be deleted.');return ok;}),{class:'danger',onmousedown:event=>event.preventDefault(),'data-table-delete':''});
 controls['delete-table']=deleteButton;
 const anchor=tableTrigger&&!tableTrigger.hidden?tableTrigger:trigger;
 node=dropdown('Table',[content,statusNode],[deleteButton],anchor);
 node.dataset.tableDialog='true';node.trigger=trigger;
 if(trigger){trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls',node.id||(node.id='table-dialog'));}
 const originalClose=node.close;
 node.close=(focus=true)=>{editor?.off('transaction',refresh);originalClose(false);if(focus)editor?.view.focus();syncTableTrigger();};
 editor.on('transaction',refresh);refresh();
 if(!node.contains(document.activeElement)){const first=[...node.querySelectorAll('button')].find(control=>!control.disabled);first?.focus();}
 return node;
}
function tableControl(){
 const trigger=button('Table ▾',()=>openTableDialog(trigger),{'aria-label':'Table actions','aria-haspopup':'dialog',title:'Insert or edit table',onmousedown:event=>event.preventDefault(),'data-table-actions':''});
 return trigger;
}
function renderToolbar(){
 const host=document.querySelector('#toolbar');if(!host)return;
 const activeHn=document.activeElement?.matches?.('.patient-lookup input[aria-label="Patient HN"]')?{start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd}:null;
 const main=el('div',{class:'main-tools'},[
  el('div',{class:'main-left'},[
   toolbarBrand(),
   ...(templateMode?[templateModeBar()]:[templateSelector(),letterLanguageSelector()]),separator(),templateControls(),
   ...(patientLookupEnabled&&!templateMode?[separator(),patientLookupControls()]:[]),
  ])]);
 const history=[button('↶',()=>editor.chain().focus().undo().run(),{title:ui('undo')+' (Ctrl/Cmd+Z)','aria-label':ui('undo')}),button('↷',()=>editor.chain().focus().redo().run(),{title:ui('redo')+' (Ctrl/Cmd+Shift+Z)','aria-label':ui('redo')})];
 const actions=el('div',{class:'main-actions'},[
  ...(templateMode?[]:[button(icon(['M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13']),clearForm,{class:'danger','aria-label':ui('clear'),title:ui('clear')}),button(icon(['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z','M12 9a3 3 0 100 6 3 3 0 000-6']),()=>exportDocument('preview'),{'aria-label':ui('preview'),title:ui('preview'),'data-pdf-preview':'',onkeydown:event=>{if(event.key==='Tab'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();const fields=fieldsInOrder(editor);focusField(editor,fields.find(field=>field.node.attrs.id==='document.date')||fields[0]);}}}),button(icon(['M6 9V3h12v6','M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2','M6 14h12v7H6z']),()=>exportDocument('print'),{'aria-label':ui('print'),title:ui('print')}),button(icon(['M12 3v12m0 0l-4-4m4 4l4-4M4 19h16']),()=>exportDocument('download'),{class:'primary','aria-label':ui('download'),title:ui('download')})]),button('?',shortcutHelp,{'aria-label':ui('help'),title:ui('help'),'data-editor-help':''})]);
 const controls=el('div',{class:'format-tools'},[
 ...history,separator(),
 format('B','toggleBold',tr('ตัวหนา','Bold')+' (Ctrl/Cmd+B)'),format('I','toggleItalic',tr('ตัวเอียง','Italic')+' (Ctrl/Cmd+I)'),format('U','toggleUnderline',tr('ขีดเส้นใต้','Underline')+' (Ctrl/Cmd+U)'),
 el('select',{'aria-label':'Formatting',onchange:event=>{
  const command={clear:clearInlineFormatting,reset:resetParagraphFormatting,list:removeListFormatting}[event.target.value];
  event.target.value='';command?.(editor);
 }},[el('option',{value:''},'Format'),el('option',{value:'clear'},'Clear Formatting'),el('option',{value:'reset'},'Reset Paragraph'),el('option',{value:'list'},'Remove List Formatting')]),
 button('Find',event=>findAndReplace(event.currentTarget),{'aria-label':'Find and replace'}),
 button('¶',event=>event.currentTarget.setAttribute('aria-pressed',String(toggleFormattingMarks(editor))),{
  'aria-label':'Show formatting marks',title:'Show paragraph endings, spaces, tabs, line breaks and field boundaries',
  'aria-pressed':String(isFormattingMarksVisible(editor)),onmousedown:event=>event.preventDefault(),
 }),
 selectControl(tr('ขนาดตัวอักษร','Font size'),[['','pt'],...['8.5','9','10','11','12','14','16','18'].map(n=>[n,n])],n=>{if(n)editor.chain().focus().setFontSize(n+'pt').run();}),
 selectControl(tr('รูปแบบย่อหน้า','Paragraph style'),[['paragraph',tr('ข้อความปกติ','Normal')],['1',tr('ชื่อเอกสาร','Title')],['2',tr('หัวข้อ','Heading')]],v=>v==='paragraph'?editor.chain().focus().setParagraph().run():editor.chain().focus().setHeading({level:Number(v)}).run()),
 ...['left','center','right','justify'].map(alignment=>button(icon([{'left':'M4 5h16M4 10h10M4 15h16M4 20h10',center:'M4 5h16M7 10h10M4 15h16M7 20h10',right:'M4 5h16M10 10h10M4 15h16M10 20h10',justify:'M4 5h16M4 10h16M4 15h16M4 20h16'}[alignment]]),()=>editor.chain().focus().setTextAlign(alignment).run(),{title:`Align ${alignment}`,'aria-label':`Align ${alignment}`,'data-alignment':alignment,'aria-pressed':editor.isActive({textAlign:alignment}),onmousedown:e=>e.preventDefault()})),
 format(icon(['M9 6h12M9 12h12M9 18h12','M3 6h.01M3 12h.01M3 18h.01']),'toggleBulletList',tr('รายการหัวข้อย่อย','Bulleted list')),format(icon(['M10 6h11M10 12h11M10 18h11','M3 4h1v4M3 8h2M2 12c0-2 4-2 4 0 0 1-4 2-4 4h4']),'toggleOrderedList',tr('รายการลำดับเลข','Numbered list')),
 button(icon(['M10 5h11M10 10h11M10 15h11M10 20h11','M2 9l4 3-4 3']),()=>indent(1),{'aria-label':'Increase indent',title:'Increase indent',onmousedown:e=>e.preventDefault()}),button(icon(['M10 5h11M10 10h11M10 15h11M10 20h11','M6 9l-4 3 4 3']),()=>indent(-1),{'aria-label':'Decrease indent',title:'Decrease indent',onmousedown:e=>e.preventDefault()}),
 selectControl(tr('ระยะห่างย่อหน้า','Paragraph spacing'),[['5',tr('5 pt','5 pt')],['8','8 pt'],['12','12 pt']],v=>editor.chain().focus().updateAttributes(editor.isActive('heading')?'heading':'paragraph',{spacingAfter:Number(v)}).run()),
 separator(),button('＋ Insert',()=>insertMenu(),{'aria-label':'Insert','aria-haspopup':'dialog',title:'Insert content (/ in an empty paragraph)','data-insert-toolbar':''}),
 tableControl(),
 separator(),el('select',{'aria-label':'Editor view',onchange:event=>{
  continuous=event.target.value==='continuous';
  document.dispatchEvent(new Event('clinical-layout'));
 }},[el('option',{value:'pages',selected:!continuous},'Page Layout'),el('option',{value:'continuous',selected:continuous},'Continuous View')]),
 el('div',{class:'zoom-controls',role:'group','aria-label':'Document zoom'},[
  button('−',()=>setZoom(zoom-10),{'aria-label':'Zoom out',title:'Zoom out (Ctrl/Cmd −)','data-zoom-out':'',disabled:zoom===50,onmousedown:event=>event.preventDefault()}),
  el('input',{type:'range',min:50,max:200,step:1,value:zoom,'aria-label':'Document zoom','aria-valuetext':zoom+'%',oninput:event=>setZoom(event.target.value)}),
  button('+',()=>setZoom(zoom+10),{'aria-label':'Zoom in',title:'Zoom in (Ctrl/Cmd +)','data-zoom-in':'',disabled:zoom===200,onmousedown:event=>event.preventDefault()}),
  el('output',{'aria-label':'Zoom percentage','aria-live':'polite'},zoom+'%')]),actions]);
 host.replaceChildren(main,controls);
 if(activeHn){const input=host.querySelector('.patient-lookup input[aria-label="Patient HN"]');if(input){input.focus({preventScroll:true});try{if(activeHn.start!=null)input.setSelectionRange(activeHn.start,activeHn.end);}catch{}}}
}
function templateControls(){
 const {templateKey}=sessionOf(editor.state.doc),active=templates.find(item=>item.id===templateKey);
 const trigger=button('',()=>openTemplatesMenu(trigger),{class:'templates-trigger','aria-label':'Templates','aria-haspopup':'dialog',title:active?.name??'Manage reusable templates','data-templates':'',onmousedown:event=>event.preventDefault()});
 trigger.append(el('span',{class:'templates-trigger-label'},active?.name??'Templates'),' ▾');
 return trigger;
}
function openTemplatesMenu(trigger,renameId=null){
 const {template,templateKey,preset}=sessionOf(editor.state.doc);
 const wrap=fn=>()=>{document.querySelector('.editor-dropdown')?.close(false);fn();};
 if(templateMode){
  const content=[
   el('label',{class:'template-name-field'},['Template name',el('input',{value:templateMode.name,maxlength:100,oninput:event=>{templateMode.name=event.target.value;const status=document.querySelector('.template-mode-status');if(status)status.textContent=`Editing template: ${templateMode.name}`;}})]),
   el('p',{class:'template-menu-hint'},'Built-in defaults stay unchanged. Saving creates an independent custom template in this browser.'),
  ];
  dropdown('Templates',content,[],trigger);
  return;
 }
 const renameRecord=renameId?templates.find(record=>record.id===renameId):null;
 if(renameId&&renameRecord){
  const input=el('input',{value:renameRecord.name,maxlength:100});
  const rename=()=>renameTemplate(renameRecord,input.value);
  input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();rename();}});
  dropdown('Templates',[
   el('p',{class:'template-context'},`${label(TEMPLATE_NAMES[renameRecord.documentType],'en')} · ${renameRecord.language==='th'?'Thai':'English'}`),
   el('label',{class:'template-name-field'},['Template name',input]),
   el('p',{class:'template-menu-hint'},'Renaming keeps the document type, language and content.'),
  ],[button('Rename',rename,{class:'primary'})],trigger);
  return;
 }
 const list=el('div',{class:'template-menu'});
 const builtinActive=!templateKey&&!preset;
 const builtin=el('div',{class:`template-item${builtinActive?' is-active':''}`,'data-template-builtin':template},[
  button(`Default — ${label(TEMPLATE_NAMES[template],'en')}`,wrap(()=>preset?navigate(template):openTemplate(template)),{'aria-current':builtinActive?'true':null,class:'template-select'}),
  ...(builtinActive?[el('span',{class:'template-active',title:'Active template','aria-label':'Active template'},'✓')]:[]),
 ]);
 list.append(builtin);
 if(!templateKey)(preset?list:builtin).append(el('div',{class:'template-actions'},[
  button('Edit Template',wrap(()=>editTemplate(null,template,preset))),
  button('Export Template',wrap(()=>exportBuiltinTemplate(template,language,preset))),
 ]));
 const custom=[...templates].sort((a,b)=>a.name.localeCompare(b.name));
 if(custom.length){
  list.append(el('p',{class:'template-heading'},'Custom templates'));
  for(const record of custom){
   const active=templateKey===record.id;
   const item=el('div',{class:`template-item${active?' is-active':''}`,'data-template-id':record.id},[
    button(record.name,wrap(()=>openTemplate(record.documentType,false,record)),{'aria-current':active?'true':null,class:'template-select'}),
    ...(active?[el('span',{class:'template-active',title:'Active template','aria-label':'Active template'},'✓')]:[]),
    el('small',{class:'template-meta'},`${label(TEMPLATE_NAMES[record.documentType],'en')} · ${record.language==='th'?'Thai':'English'}`),
   ]);
   if(active)item.append(el('div',{class:'template-actions'},[
    button('Edit Template',wrap(()=>editTemplate(record,record.documentType))),
    button('Rename Template',()=>{document.querySelector('.editor-dropdown')?.close(false);openTemplatesMenu(trigger,record.id);}),
    button('Export Template',wrap(()=>exportTemplate(record))),
    button('Delete Template',wrap(()=>removeTemplate(record)),{class:'danger'}),
   ]));
   list.append(item);
  }
 }
 list.append(el('div',{class:'template-actions template-menu-actions'},[
  button('New Template',wrap(()=>editTemplate(null,template))),
  button('Import Template',wrap(importTemplate)),
 ]));
 dropdown('Templates',[
  el('p',{class:'template-context'},`Document: ${label(TEMPLATE_NAMES[template],'en')} · ${language==='th'?'Thai':'English'}`),
  list,
  el('p',{class:'template-menu-hint'},'Templates are stored only in this browser. Saving activates the saved template.'),
 ],[],trigger);
}async function loadTemplates(){
 try{
  const stored=await templateStorage('readonly',store=>store.getAll());
  const valid=[];const migrated=[];let rejected=false;
  for(const raw of stored){
   try{
    const id=migratedTemplateId(raw);
    const input=id!==raw.id?{...raw,id}:raw;
    const type=templateDocumentType(input)||'referral';
    const sessionNode=createDocument(type,input.language==='en'?'en':'th').content[0];
    const record=await validateTemplate(input,editor.schema,sessionNode);
    if(raw.baseTemplate!==undefined||raw.id!==record.id)migrated.push({record,oldId:raw.id});
    valid.push(record);
   }catch{rejected=true;}
  }
  if(migrated.length){
   try{
    await templateStorage('readwrite',store=>{
     for(const entry of migrated){store.put(entry.record);if(entry.oldId!==entry.record.id)store.delete(entry.oldId);}
     return store.put(migrated[migrated.length-1].record);
    });
   }catch{showMessage('A stored template could not be migrated.');}
  }
  templates=valid.sort((a,b)=>a.name.localeCompare(b.name));
  if(rejected)showMessage('A stored template could not be read.');
  renderToolbar();
 }catch{showMessage('Browser template storage is unavailable. Document editing is still available.');}
}
function editTemplate(record,base,preset=null){
 const {template,templateKey,preset:currentPreset}=sessionOf(editor.state.doc);
 commitField(editor);
 patientMemory.remember(editor.state,baseline);
 const previousSession=sessionOf(editor.state.doc);
 const sensitive=new Set();
 for(const value of [patientSnapshot?.patient?.hn,patientSnapshot?.patient?.full_name,patientSnapshot?.patient?.identification_number]){
  if(typeof value==='string'&&value.trim().length>=4)sensitive.add(value.trim());
 }
 for(const entry of Object.values(previousSession.values||{})){
  if(!entry||['default','calculated'].includes(entry.status))continue;
  const value=typeof entry.value==='string'?entry.value.trim():'';
  if(value.length>=4)sensitive.add(value);
 }
 for(const result of patientSnapshot?.laboratory?.results||[]){
  if(typeof result.result==='string'&&result.result.trim().length>=4)sensitive.add(result.result.trim());
 }
 for(const day of patientSnapshot?.medications?.history||[])for(const item of day.items||[]){
  if(typeof item.name==='string'&&item.name.trim().length>=6)sensitive.add(item.name.trim());
 }
 cancelPatientRequest();stopPatientPrintout();closePatientPrintout();closePatientReference();
 opening++;
 document.querySelector('.editor-dropdown')?.close(false);
 const targetBase=base||record?.documentType||template;
 const targetPreset=record?null:preset||null;
 const nextLanguage=record?.language==='en'||record?.language==='th'?record.language:language;
 language=nextLanguage;
 templateMode={previous:templates.find(item=>item.id===templateKey),previousPreset:record?null:currentPreset,base:targetBase,id:record?.id||null,name:record?.name||(targetPreset&&TEMPLATE_PRESETS[targetPreset]?TEMPLATE_PRESETS[targetPreset].name:defaultTemplateName(targetBase,language)),language,sensitive};
 const doc=createDocument(targetBase,language,{},targetPreset);
 if(record)doc.content.splice(1,Infinity,...structuredClone(record.document.content));
 doc.content[0].attrs.preset=null;doc.content[0].attrs.templateKey=null;
 editor.view.updateState(EditorState.create({schema:editor.schema,plugins:editor.state.plugins,doc:editor.schema.nodeFromJSON(hydrate(doc))}));
 updateSession(editor,s=>s,{addToHistory:false,force:true});
 baseline=editor.state.doc;
 editor.setOptions({editorProps:{attributes:{...editor.options.editorProps.attributes,lang:language}}});
 renderToolbar();syncSectionControls();showMessage('Use patient-free wording and approved reusable images in Template Mode.');
}
function leaveTemplate(){
 const mode=templateMode;
 if(!mode)return;
 if(!editor.state.doc.eq(baseline)&&!confirm('Discard the unsaved template edits?'))return;
 templateMode=null;
 document.querySelector('.editor-dropdown')?.close(false);
 openTemplate(mode.previous?.documentType||mode.base,true,mode.previous||null,mode.previous?null:mode.previousPreset);
}
function templatePatientContentError(content,sensitive){
 const text=[],tables=[];
 for(const block of content)walk(block,node=>{if(node.type==='text')text.push(node.text||'');if(node.type==='table')tables.push(node);});
 const joined=text.join('\n');
 for(const token of sensitive||[])if(token&&joined.includes(token))return 'The template contains patient-specific information. Remove patient details before saving.';
 for(const table of tables){
  const headers=[];
  walk(table,node=>{if(node.type==='tableHeader')walk(node,child=>{if(child.type==='text')headers.push((child.text||'').trim().toLowerCase());});});
  const headerText=headers.join('|');
  if(/investigation\|result|medication\|directions|การตรวจ\|ผลการตรวจ|ยา\|วิธีใช้|units · reference range|หน่วย · ค่าอ้างอิง/.test(headerText))return 'Inserted patient-specific laboratory or medication tables cannot be saved as templates. Remove the table before saving.';
 }
 return '';
}
async function saveTemplate(asNew){
 const mode=templateMode;if(!mode)return false;
 const doc=editor.getJSON(),state=editor.state.doc,session=sessionOf(doc);
 if(!asNew&&!mode.id){showMessage('Built-in templates cannot be overwritten. Choose Save as new.');return false;}
 const name=mode.name.trim();
 if(!name){showMessage('Enter a template name before saving.');return false;}
 const id=asNew?newId():mode.id;
 const content=structuredClone(doc.content.slice(1));
 for(const block of content)walk(block,node=>{if(node.type==='field')node.content=[];});
 const unsafe=templatePatientContentError(content,mode.sensitive);
 if(unsafe){showMessage(unsafe);return false;}
 try{
  const now=new Date().toISOString();
  const existing=templates.find(item=>item.id===id);
  const record=await validateTemplate({
   schemaVersion:1,id,name,documentType:session.template,language:session.language,
   document:{type:'doc',content},createdAt:asNew?now:(existing?.createdAt||now),updatedAt:now,
  },editor.schema,doc.content[0]);
  await templateStorage('readwrite',store=>store.put(record));
  if(templateMode!==mode)return false;
  mode.id=record.id;baseline=state;
  await loadTemplates();
  templateMode=null;
  document.querySelector('.editor-dropdown')?.close(false);
  patientMemory.documents.delete(record.id);
  await openTemplate(record.documentType,true,record);
  showMessage('Template saved in this browser.');
  return true;
 }catch{showMessage('The template could not be saved. Check its name, contents and browser storage.');return false;}
}
function exportTemplate(record){
 const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
 const link=el('a',{href:url,download:`${record.id}.json`});
 link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function exportBuiltinTemplate(template,language,preset=null){
 try{
  const doc=createDocument(template,language,{},preset);
  const name=preset&&TEMPLATE_PRESETS[preset]?TEMPLATE_PRESETS[preset].name:defaultTemplateName(template,language);
  const id=preset?`preset-${preset}-${language}`:`default-${template}-${language}`;
  const record=await validateTemplate({schemaVersion:1,id,name,documentType:template,language,document:{type:'doc',content:doc.content.slice(1)}},editor.schema,doc.content[0]);
  exportTemplate(record);
 }catch{showMessage('The template could not be exported.');}
}
function importTemplate(){
 const input=el('input',{type:'file',accept:'.json,application/json'});
 input.addEventListener('change',async()=>{
  try{
   const file=input.files[0];
   if(!file)return;
   if(file.size>TEMPLATE_LIMIT)throw new Error('Template is too large');
   const record=await validateTemplate(JSON.parse(await file.text()),editor.schema,createDocument('referral').content[0]);
   await templateStorage('readwrite',store=>store.add({...record,id:newId()}));
   await loadTemplates();
   showMessage('Template imported. Select it from Templates.');
  }catch{showMessage('The template could not be imported. Check the JSON file and browser storage.');}
 },{once:true});
 input.click();
}
async function renameTemplate(record,value){
 const name=String(value??'').trim();
 if(!name){showMessage('Enter a template name before saving.');return false;}
 try{
  const now=new Date().toISOString();
  const updated=await validateTemplate({...record,name,createdAt:record.createdAt||now,updatedAt:now},editor.schema,createDocument(record.documentType,record.language).content[0]);
  await templateStorage('readwrite',store=>store.put(updated));
  document.querySelector('.editor-dropdown')?.close(false);
  await loadTemplates();
  showMessage('Template renamed in this browser.');
  return true;
 }catch{showMessage('The template could not be renamed. Check its name and browser storage.');return false;}
}
async function removeTemplate(record){
 if(!confirm(`Remove the reusable template “${record.name}”?`))return;
 try{
  await templateStorage('readwrite',store=>store.delete(record.id));
  await loadTemplates();
  showMessage('Template removed from this browser. Switch templates or reload to use the default wording.');
 }catch{showMessage('The template could not be removed.');}
}
function updatePatientControls(){
 const status=document.querySelector('[data-patient-status]');
 if(status){status.textContent=patientStatus;status.title=patientStatus;}
 const cancel=document.querySelector('[data-patient-cancel]');if(cancel)cancel.hidden=!patientRequest&&!printoutRequest;
 const fetchBtn=document.querySelector('[data-patient-fetch]');if(fetchBtn)fetchBtn.disabled=!!patientRequest;
 const refresh=document.querySelector('[data-patient-refresh]');if(refresh)refresh.disabled=!patientSnapshot||!!patientRequest;
 const labs=document.querySelector('[data-patient-labs]');if(labs)labs.disabled=!patientSnapshot;
 const meds=document.querySelector('[data-patient-meds]');if(meds)meds.disabled=!patientSnapshot;
 const cumulative=document.querySelector('[data-patient-cumulative]');if(cumulative)cumulative.disabled=!patientSnapshot;
 const printout=document.querySelector('[data-patient-printout]');if(printout)printout.disabled=!patientSnapshot||!!printoutRequest;
 const form=document.querySelector('.patient-lookup');if(form)form.setAttribute('aria-busy',String(!!patientRequest||!!printoutRequest));
}
const PATIENT_ICONS={
 fetch:['M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z','M16 16l4.5 4.5'],
 refresh:['M4 12a8 8 0 0113.66-5.66L20 8','M20 3.5V8h-4.5','M20 12a8 8 0 01-13.66 5.66L4 16','M4 20.5V16h4.5'],
 labs:['M9 3h6','M10 3v5.5L4.6 18.2A1.8 1.8 0 006.2 21h11.6a1.8 1.8 0 001.6-2.8L14 8.5V3','M7.2 15h9.6'],
 medications:['M10.5 20.5L21 10a5 5 0 00-7-7L3.5 13.5a5 5 0 007 7z','M8.5 8.5l7 7'],
 cumulative:['M4 5h16v14H4z','M4 10h16','M4 15h16','M10 5v14'],
 printout:['M6 9V3h12v6','M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2','M6 14h12v7H6z'],
};
function patientIconButton(label,key,attrs={}){
 const {type='button',...rest}=attrs;
 return el('button',{type,class:'patient-action',...rest},[icon(PATIENT_ICONS[key]||[]),el('span',{},label)]);
}
function patientLookupControls(){
 const input=el('input',{type:'text',value:patientHn,maxlength:16,autocomplete:'off','aria-label':'Patient HN',placeholder:'1234/65-28',oninput:event=>{patientHn=event.target.value;}});
 input.addEventListener('keydown',event=>{if(event.key==='Tab'&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&focusDocumentTitle())event.preventDefault();});
 const form=el('form',{class:'patient-lookup',onsubmit:event=>{event.preventDefault();lookupPatient(patientHn,false);}},[
  input,patientIconButton('Fetch','fetch',{type:'submit','data-patient-fetch':''}),
  patientIconButton('Refresh','refresh',{onclick:()=>lookupPatient(patientSnapshot.patient.hn,true),disabled:!patientSnapshot||!!patientRequest,'data-patient-refresh':''}),
  button('Cancel',()=>{if(patientRequest){cancelPatientRequest();setPatientStatus('Patient lookup cancelled.');}if(printoutRequest)cancelPatientPrintout();},{'data-patient-cancel':'',hidden:!patientRequest&&!printoutRequest}),
  separator(),
  patientIconButton('Labs','labs',{onclick:()=>showPatientReference('laboratory'),disabled:!patientSnapshot,title:'Laboratory observations','data-patient-labs':''}),
  patientIconButton('Cumulative labs','cumulative',{onclick:showCumulativeLabs,disabled:!patientSnapshot,title:'Insert a cumulative laboratory table','data-patient-cumulative':''}),
  patientIconButton('Medications','medications',{onclick:()=>showPatientReference('medications'),disabled:!patientSnapshot,title:'Medication history','data-patient-meds':''}),
  patientIconButton('Print patient summary','printout',{onclick:requestPatientPrintout,disabled:!patientSnapshot||!!printoutRequest,title:'Print patient summary from PatientData','data-patient-printout':''}),
 ]);
 const warnings=warningList(patientSnapshot);
 return el('div',{class:'patient-cluster'},[
  form,
  el('output',{role:'status','data-patient-status':'','aria-live':'polite',class:'retrieval-status',title:patientStatus},patientStatus),
  ...(warnings.length?[patientWarningIndicator(warnings)]:[]),
 ]);
}
function patientWarningIndicator(warnings){
 const trigger=button(`Partial data (${warnings.length})`,()=>dropdown('Partial patient data',[
  el('p',{},'Available information has been imported. Some clinical information is unavailable.'),
  el('ul',{},warnings.map(warning=>el('li',{},warning))),
 ],[],trigger),{class:'patient-warning-indicator','data-patient-warnings':'','aria-haspopup':'dialog',title:'Review partial patient data warnings'});
 return trigger;
}
function showToast(title,message){
 if(!toastHost||!toastHost.isConnected){toastHost=el('div',{class:'toast-host','aria-live':'polite','aria-atomic':'false'});app.append(toastHost);}
 const toast=el('div',{class:'toast',role:'status'},[
  el('strong',{},title),
  el('p',{},message),
  button('×',()=>toast.remove(),{'aria-label':'Dismiss notification',class:'toast-dismiss',title:'Dismiss'}),
 ]);
 toastHost.append(toast);
 setTimeout(()=>toast.remove(),7000);
}
function closePatientReference(){const dialog=patientReference;patientReference=null;if(!dialog)return;if(dialog.open)dialog.close();dialog.remove();}
function stopPatientPrintout(){if(!printoutRequest)return;const request=printoutRequest;printoutRequest=null;request.controller.abort();}
let printoutFocusTarget=null;
function closePatientPrintout(){printoutFocusTarget=null;const dialog=document.getElementById('pdf-dialog');if(dialog?.open)dialog.close();}
function ensurePatientPrintoutDialog(){
 if(document.getElementById('pdf-dialog'))return;
 const dialog=el('dialog',{id:'pdf-dialog',class:'patient-printout-dialog','aria-labelledby':'pdf-title'},[
  el('div',{class:'dialog-toolbar'},[
   el('h2',{id:'pdf-title'},'A4 print preview'),
   el('button',{id:'pdf-print',type:'button'},'Print'),
   el('a',{id:'pdf-download',class:'button secondary',download:'patient-summary.pdf'},'Download PDF'),
   el('button',{id:'pdf-close',type:'button',class:'secondary'},'Close'),
  ]),
  el('p',{id:'pdf-status',role:'status'}),
  el('iframe',{id:'pdf-preview',title:'Paginated A4 patient summary'}),
 ]);
 dialog.addEventListener('close',()=>{const target=printoutFocusTarget;printoutFocusTarget=null;if(target?.isConnected&&!target.disabled)target.focus();});
 app.append(dialog);
}
async function loadPatientPrintout(){
 if(!printoutModule){
  ensurePatientPrintoutDialog();
  printoutModule=await import(/* @vite-ignore */ '/patient-printout/static/print.js');
 }
 return printoutModule;
}
function cancelPatientPrintout(){if(!printoutRequest)return;stopPatientPrintout();setPatientStatus('PatientData printout cancelled.');updatePatientControls();}
async function requestPatientPrintout(){
 if(templateMode||!patientSnapshot||printoutRequest)return;
 const trigger=document.querySelector('[data-patient-printout]'),confirmed=patientSnapshot,previousStatus=patientStatus;
 const controller=new AbortController(),request={controller,previousStatus,snapshot:confirmed};
 printoutRequest=request;
 setPatientStatus('Preparing PatientData printout…');
 updatePatientControls();
 try{
  const result=await fetchPrintout(confirmed,controller.signal);
  if(printoutRequest!==request)return;
  if(result.error){printoutRequest=null;setPatientStatus(previousStatus);updatePatientControls();showToast('PatientData printout unavailable',result.error);return;}
  const module=await loadPatientPrintout();
  if(printoutRequest!==request||patientSnapshot!==confirmed||controller.signal.aborted)return;
  printoutRequest=null;setPatientStatus(previousStatus);updatePatientControls();
  printoutFocusTarget=trigger;
  const letterPdfMake=window.pdfMake;
  try{
   if(letterPdfMake)delete window.pdfMake;
   await module.preview(result.data);
  }catch{showToast('PatientData printout unavailable','The printout could not be prepared. Your letter is unchanged.');}
  finally{if(letterPdfMake)window.pdfMake=letterPdfMake;}
 }catch{
  if(printoutRequest!==request)return;
  printoutRequest=null;
  if(controller.signal.aborted)setPatientStatus('PatientData printout cancelled.');
  else{setPatientStatus(previousStatus);showToast('PatientData printout unavailable','The printout could not be prepared. Your letter is unchanged.');}
  updatePatientControls();
 }
}
function setPatientStatus(message){
 patientStatus=message;
 updatePatientControls();
}
function cancelPatientRequest(){
 patientRequest?.abort();patientRequest=null;
 updatePatientControls();
 patientDialog?.close();
}
async function lookupPatient(hn,refresh){
 if(templateMode)return;
 hn=hn.trim();
 if(!validHn(hn)){showToast('Invalid hospital number','Enter the full HN, including its suffix.');return;}
 cancelPatientRequest();stopPatientPrintout();closePatientPrintout();
 const controller=new AbortController(),previousStatus=patientStatus;patientRequest=controller;
 setPatientStatus('Retrieving patient information…');
 try{
  const result=await fetchSnapshot(hn,refresh,controller.signal);
  if(patientRequest!==controller)return;
  if(result.error){patientRequest=null;setPatientStatus(previousStatus);updatePatientControls();showToast('Patient lookup failed',result.error+(patientSnapshot?' Previously imported information remains available.':''));return;}
  confirmPatient(result.snapshot,controller);
  updatePatientControls();
 }catch{
  if(patientRequest!==controller)return;
  patientRequest=null;setPatientStatus(previousStatus);updatePatientControls();
  showToast('Patient lookup unavailable','Patient lookup is unavailable. You can continue editing.');
 }
}
const MEDICATION_LOOKUP_WARNINGS={
 partial:'Some medication records could not be retrieved.',
 unavailable:'Medication history could not be retrieved.',
};
const LABORATORY_LOOKUP_WARNINGS={
 partial:'Laboratory results are incomplete.',
 unavailable:'Laboratory results could not be retrieved.',
};
function warningList(snapshot){
 const warnings=[];
 const add=message=>{const value=typeof message==='string'?message.trim():'';if(value&&value.length<=500&&!warnings.includes(value)&&warnings.length<20)warnings.push(value);};
 for(const warning of snapshot?.warnings||[])add(warning);
 const medication=MEDICATION_LOOKUP_WARNINGS[snapshot?.medications?.status];
 if(medication&&!warnings.some(value=>/medication/i.test(value)))add(medication);
 const laboratory=LABORATORY_LOOKUP_WARNINGS[snapshot?.laboratory?.status];
 if(laboratory&&!warnings.some(value=>/laborator|lab/i.test(value)))add(laboratory);
 if(snapshot?.status==='partial'&&!warnings.length)add('Some patient information could not be retrieved.');
 return warnings;
}
function sectionWarnings(snapshot,medications){
 return warningList(snapshot).filter(value=>medications?/medication/i.test(value):/laborator|lab|cumulative/i.test(value));
}
function confirmPatient(snapshot,controller){
 const {patient}=snapshot, mapped=patientImportValues(snapshot,language);
 const warnings=warningList(snapshot);
 const medicationWarning=MEDICATION_LOOKUP_WARNINGS[snapshot.medications.status];
 const incomplete=snapshot.status==='partial'&&(!medicationWarning||snapshot.laboratory.status!=='complete');
 const same=patientSnapshot?.patient.hn===patient.hn;
 const existing=sessionOf(editor.state.doc);
 const omitted=(session,id)=>session.omitted.includes(id)||(!session.availableFields.includes(id)&&Object.values(session.fieldArchives).some(entry=>entry.id===id));
 const conflicts=same?Object.entries(mapped).filter(([id,value])=>valueOf(existing,id)&&valueOf(existing,id)!==value&&!omitted(existing,id)):[];
 const accept=new Set();
 const review=patient.salutation_conflict?el('p',{class:'choice-hint'},'Review the patient salutation: the HIS title conflicts with the name prefix.'):null;
 let modal;
 const submit=event=>{
  event?.preventDefault();
  if(patientRequest!==controller||templateMode)return;
  patientRequest=null;modal.close();
  stopPatientPrintout();closePatientPrintout();
  if(!same){
   const {template,templateKey,preset}=sessionOf(editor.state.doc);
   patientMemory.clear();closePatientReference();
   openTemplate(template,true,templates.find(record=>record.id===templateKey),preset);
  }
  updateSession(editor,session=>{
   for(const [id,value] of Object.entries(mapped)){
    if(omitted(session,id)||(valueOf(session,id)&&!accept.has(id)))continue;
    session.values[id]={value:normalise(id,value,language),status:'imported'};
   }
   return session;
  },{addToHistory:false});
  if(same)for(const section of ['laboratory','medications']){
   const old=patientSnapshot[section],current=snapshot[section];
   const hasOld=section==='laboratory'
    ? Boolean(old.results?.length||Object.keys(old.selected||{}).length||old.cumulative?.rows?.length)
    : Boolean(old.history?.some(day=>day.items?.length));
   const hasCurrent=section==='laboratory'
    ? Boolean(current.results?.length||Object.keys(current.selected||{}).length||current.cumulative?.rows?.length)
    : Boolean(current.history?.some(day=>day.items?.length));
   if(old.status!=='unrequested'&&hasOld&&current.status!=='complete'
    &&(current.status==='unavailable'||!hasCurrent||(old.status==='complete'&&current.status!=='complete'))){
    snapshot[section]={...old,retainedAt:old.retainedAt||patientSnapshot.retrievedAt};
   }
  }
  closePatientReference();
  document.querySelector('.editor-dropdown')?.close(false);
  patientSnapshot={...snapshot,warnings};patientHn=patient.hn;
  const reviewCount=snapshot.laboratory.review_required?.length||0;
  setPatientStatus(`${incomplete?'Some sections are incomplete. ':''}Retrieved ${formatTimestampLocal(snapshot.retrievedAt,language)}${snapshot.cached?' · Cached':''}${patient.salutation_conflict?' · Review patient salutation':''}${reviewCount?` · ${reviewCount} laboratory result${reviewCount===1?' requires':'s require'} review`:''}`);
  renderToolbar();
  if(snapshot.status==='partial'||warnings.length)showToast('Patient data partially retrieved','Available information has been imported. Some clinical information is unavailable.');
 };
 const form=el('form',{class:'patient-confirm-form',onsubmit:submit},[
  el('p',{},`${patient.full_name} · HN ${patient.hn}`),
  el('p',{},[patient.date_of_birth&&displayDate(patient.date_of_birth,language),patient.sex,mapped['patient.identificationNumber']&&`ID ${mapped['patient.identificationNumber']}`].filter(Boolean).join(' · ')),
  ...(warnings.length?[el('div',{class:'reference-review',role:'alert'},[
   el('strong',{},'Patient data partially retrieved'),
   el('ul',{},warnings.map(warning=>el('li',{},warning))),
  ])]:[]),
  ...(review?[review]:[]),
  ...(!same&&dirty?[el('p',{},'Importing this patient clears the current documents and their undo history.')]:[]),
  ...(conflicts.length?[el('p',{},'Select any updated values you want to accept.')]:[]),
  ...conflicts.map(([id,value])=>el('label',{class:'field-choice'},[
   el('input',{type:'checkbox',onchange:event=>event.target.checked?accept.add(id):accept.delete(id)}),
   `${label(definition(id).labels,'en')}: ${id==='patient.dob'?displayDate(value,language):value}`,
  ])),
  el('div',{class:'dialog-actions'},[
   button('Cancel',()=>modal.close()),
   el('button',{type:'submit',autofocus:true,class:'primary'},same?'Apply patient data':'Import patient'),
  ]),
 ]);
 modal=el('dialog',{class:'confirm-dialog','aria-label':'Confirm patient identity'},[
  el('div',{class:'dialog-header'},[el('h2',{},'Confirm patient identity'),button(ui('close'),()=>modal.close(),{class:'dialog-close'})]),
  form,
 ]);
 patientDialog=modal;
 modal.addEventListener('close',()=>{
  modal.remove();
  if(patientDialog===modal)patientDialog=null;
  if(patientRequest===controller){patientRequest=null;setPatientStatus('Patient import cancelled.');updatePatientControls();}
 },{once:true});
 app.append(modal);modal.showModal();
}
function tableInsertionPosition(pos,selection=null){
 const doc=editor.state.doc,tableType=editor.schema.nodes.table;
 const $pos=doc.resolve(Math.max(0,Math.min(pos,doc.content.size)));
 for(let depth=$pos.depth;depth>0;depth--)if($pos.node(depth).type.name==='table')return $pos.after(depth);
 let depth=$pos.depth;
 while(depth>0&&!$pos.node(depth).isTextblock)depth--;
 while(depth>0){
  const parent=$pos.node(depth-1),index=$pos.index(depth-1)+1;
  if(parent.type.name!=='listItem'&&parent.canReplaceWith(index,index,tableType))return $pos.after(depth);
  depth--;
 }
 if(selection?.node)return selection.to;
 return $pos.depth===0?Math.max(0,Math.min(pos,doc.content.size)):doc.content.size;
}
const TABLE_CONTENT_WIDTH = 180 * 96 / 25.4;
const TABLE_TARGET_WIDTH = Math.floor(TABLE_CONTENT_WIDTH) - 2;
function columnWidths(weights){
 const total=weights.reduce((sum,weight)=>sum+weight,0),target=TABLE_TARGET_WIDTH;
 const widths=weights.map(weight=>Math.round(TABLE_TARGET_WIDTH*weight/total));
 widths[widths.length-1]+=target-widths.reduce((sum,width)=>sum+width,0);
 return widths;
}
function resultWithUnit(result,unit){
 const text=String(result??'').trim(),suffix=String(unit??'').trim();
 if(!suffix)return text;
 const compact=value=>value.replace(/\s+/g,'').toLowerCase();
 if(compact(text).endsWith(compact(suffix)))return text;
 return text?`${text} ${suffix}`:suffix;
}
function observationTable(section,entries){
 const thai=language==='th',medications=section==='medications';
 const headings=medications
  ?(thai?['ยา','วิธีใช้','จำนวน','วันที่จ่ายยา']:['Medication','Directions','Quantity','Dispensing date'])
  :(thai?['การตรวจ','ผลการตรวจ','ค่าอ้างอิง','วันที่']:['Investigation','Result','Reference range','Date']);
 const widths=columnWidths(medications?[34,36,12,18]:[33,28,23,16]);
 const cell=(value,column,type='tableCell')=>({type,attrs:{colspan:1,rowspan:1,colwidth:[widths[column]]},content:[{type:'paragraph',content:value?[{type:'text',text:String(value)}]:[]}]});
 const row=(values,header=false)=>values.map((value,column)=>cell(value,column,header?'tableHeader':'tableCell'));
 const rows=entries.map(entry=>medications
  ?[entry.item.name,entry.item.instructions||'',entry.item.quantity||'',displayDate(entry.date,language)]
  :[entry.item.test,resultWithUnit(entry.item.result,entry.item.unit),entry.item.reference||'',displayDate(entry.date,language)]);
 return {type:'table',content:[{type:'tableRow',content:row(headings,true)},...rows.map(values=>({type:'tableRow',content:row(values)}))]};
}
// Measured against Sarabun bold 10pt PDF text plus 6pt cell padding: the widest date header is 59.8pt ("01 เม.ย. 2569"),
// "Investigation" 60.1pt and "Units · Reference range" 105.3pt. Five dates get 88px date columns (fits 60.2pt),
// a 150px reference column and an 88px investigation column; a sixth date drops to 78px and warns.
const CUMULATIVE_MIN_DATE_WIDTH=88;
const cumulativeWeights=dateCount=>[9,...Array(dateCount).fill(9),15];
function cumulativeTableNode(cumulative,investigationIds,dates){
 const table=cumulativeTable(cumulative,investigationIds,dates);
 if(!table.dates.length||!table.rows.length)return null;
 const thai=language==='th',columns=table.dates.length+2,widths=columnWidths(cumulativeWeights(table.dates.length));
 const cell=(value,column,{type='tableCell',colspan=1,colwidth=null}={})=>({type,attrs:{colspan,rowspan:1,...(colwidth?{colwidth}:{})},content:[{type:'paragraph',content:value?[{type:'text',text:String(value)}]:[]}]});
 const header=[cell(thai?'การตรวจ':'Investigation',0,{type:'tableHeader',colwidth:[widths[0]]}),...table.dates.map((date,index)=>cell(displayDate(date,language),index+1,{type:'tableHeader',colwidth:[widths[index+1]]})),cell(thai?'หน่วย · ค่าอ้างอิง':'Units · Reference range',columns-1,{type:'tableHeader',colwidth:[widths[columns-1]]})];
 const rows=[{type:'tableRow',content:header}];
 for(const entry of table.rows){
  if(entry.type==='group'){rows.push({type:'tableRow',content:[cell(entry.label,0,{type:'tableHeader',colspan:columns})]});continue;}
  rows.push({type:'tableRow',content:[cell(entry.label,0,{colwidth:[widths[0]]}),...entry.values.map((value,index)=>cell(value,index+1,{colwidth:[widths[index+1]]})),cell(entry.reference,columns-1,{colwidth:[widths[columns-1]]})]});
 }
 return {type:'table',content:rows};
}
function cumulativeTableDom(node){
 const container=el('div',{class:'cumulative-preview'});
 if(!node)return container;
 container.append(DOMSerializer.fromSchema(editor.schema).serializeNode(editor.schema.nodeFromJSON(node)));
 const table=container.querySelector('table'),columns=node.content[0]?.content?.length||0;
 if(table&&columns>2)table.style.minWidth=`${Math.max(TABLE_TARGET_WIDTH,CUMULATIVE_MIN_DATE_WIDTH*(columns-1)+150)}px`;
 return container;
}
function showCumulativeLabs(){
 if(templateMode||!patientSnapshot)return;
 const snapshot=patientSnapshot,cumulative=snapshot.laboratory?.cumulative;
 if(!cumulative)return;
 const warnings=sectionWarnings(snapshot,false);
 closePatientReference();
 const investigations=cumulativeInvestigations(cumulative),allDates=cumulative.dates||[];
 const selectedInvestigations=new Set(),selectedDates=new Set(allDates);
 let bookmark=editor.state.selection.getBookmark();
 const track=({transaction})=>{bookmark=bookmark.map(transaction.mapping);};
 editor.on('transaction',track);
 const filter=el('input',{type:'search',class:'catalogue-search',placeholder:'Search investigations or groups','aria-label':'Search cumulative laboratory investigations'});
 const invList=el('div',{class:'patient-reference-results cumulative-list'});
 const dateList=el('div',{class:'patient-reference-results cumulative-list cumulative-date-list'});
 const preview=el('div',{class:'cumulative-preview-host',tabindex:0,'aria-label':'Cumulative table preview'});
 const warning=el('p',{class:'cumulative-warning',role:'alert',hidden:true});
 const count=el('output',{role:'status','aria-live':'polite'});
 let dialog;
 const toggle=(set,id,on)=>{if(on)set.add(id);else set.delete(id);sync();};
 const selectAllInvestigations=button('Select all investigations',()=>{for(const item of investigations)selectedInvestigations.add(item.id);drawInvestigations();sync();});
 const clearInvestigations=button('Clear investigations',()=>{selectedInvestigations.clear();drawInvestigations();sync();});
 const selectAllDates=button('Select all dates',()=>{for(const date of allDates)selectedDates.add(date);drawDates();sync();});
 const clearDates=button('Clear dates',()=>{selectedDates.clear();drawDates();sync();});
 const insert=button('Insert cumulative table',()=>{
  if(snapshot!==patientSnapshot||!selectedInvestigations.size||!selectedDates.size)return;
  if(columnWidths(cumulativeWeights(selectedDates.size))[1]<CUMULATIVE_MIN_DATE_WIDTH)return;
  const node=cumulativeTableNode(cumulative,selectedInvestigations,selectedDates);if(!node)return;
  const selection=bookmark.resolve(editor.state.doc),position=tableInsertionPosition(selection.from,selection);
  const table=editor.schema.nodeFromJSON(node);
  const tr=closeHistory(editor.state.tr);tr.insert(position,table);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size,position+3))));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.dispatch(closeHistory(editor.state.tr));
  dialog.close();editor.view.focus();
 },{class:'primary',disabled:true,'data-insert-cumulative':''});
 const drawInvestigations=()=>{
  const query=filter.value.trim().toLowerCase(),grouped=investigations.some(item=>item.group);let previous=null;
  invList.replaceChildren();
  for(const item of investigations){
   if(query&&!`${item.label} ${item.group}`.toLowerCase().includes(query))continue;
   if(grouped&&item.group!==previous){invList.append(el('h4',{class:'cumulative-group'},item.group||'Other reported tests'));previous=item.group;}
   invList.append(el('label',{class:'field-choice'},[
    el('input',{type:'checkbox','aria-label':item.label,checked:selectedInvestigations.has(item.id),onchange:event=>toggle(selectedInvestigations,item.id,event.target.checked)}),
    el('span',{},item.label),...(item.review?[el('small',{class:'review-badge'},'Requires review')]:[]),
   ]));
  }
  if(!invList.children.length)invList.append(el('p',{class:'empty-choices',role:'status'},investigations.length?'No matching investigations.':'No cumulative laboratory data is available for this patient.'));
 };
 const drawDates=()=>{
  dateList.replaceChildren();
  for(const date of allDates)dateList.append(el('label',{class:'field-choice'},[
   el('input',{type:'checkbox','aria-label':displayDate(date,language),checked:selectedDates.has(date),onchange:event=>toggle(selectedDates,date,event.target.checked)}),
   el('span',{},displayDate(date,language)),
  ]));
  if(!allDates.length)dateList.append(el('p',{class:'empty-choices',role:'status'},'No cumulative laboratory dates.'));
 };
 const sync=()=>{
  const invCount=selectedInvestigations.size,dateCount=selectedDates.size;
  const valid=snapshot===patientSnapshot&&invCount>0&&dateCount>0;
  const tooWide=dateCount>0&&columnWidths(cumulativeWeights(dateCount))[1]<CUMULATIVE_MIN_DATE_WIDTH;
  const node=valid?cumulativeTableNode(cumulative,selectedInvestigations,selectedDates):null;
  preview.replaceChildren(node?cumulativeTableDom(node):el('p',{class:'empty-choices'},'Select investigations and dates to preview the cumulative table.'));
  warning.hidden=!tooWide;
  warning.textContent=tooWide?`${dateCount} dates make the date columns too narrow for a readable A4 portrait table. Select fewer dates.`:'';
  insert.disabled=!node||tooWide;
  insert.textContent=`Insert cumulative table (${invCount} investigation${invCount===1?'':'s'}, ${dateCount} date${dateCount===1?'':'s'})`;
  count.textContent=`${invCount} of ${investigations.length} investigations · ${dateCount} of ${allDates.length} dates${snapshot===patientSnapshot?'':' · Patient session changed'}`;
  selectAllInvestigations.disabled=!investigations.length||invCount===investigations.length;
  clearInvestigations.disabled=!invCount;
  selectAllDates.disabled=!allDates.length||dateCount===allDates.length;
  clearDates.disabled=!dateCount;
 };
 dialog=el('dialog',{class:'reference-dialog cumulative-dialog','aria-label':'Cumulative laboratory table'},[
  el('div',{class:'dialog-header'},[el('h2',{},'Cumulative laboratory table'),button(ui('close'),()=>dialog.close(),{class:'dialog-close'})]),
  ...(warnings.length?[el('p',{class:'reference-review',role:'alert'},warnings.join(' '))]:[]),
  ...(snapshot.laboratory?.retainedAt?[el('p',{},`Previously retrieved ${formatTimestampLocal(snapshot.laboratory.retainedAt,language)}`)]:[]),
  filter,
  el('div',{class:'reference-toolbar'},[
   el('div',{class:'cumulative-actions'},[el('strong',{},'Investigations'),selectAllInvestigations,clearInvestigations]),
   el('div',{class:'cumulative-actions'},[el('strong',{},'Dates'),selectAllDates,clearDates]),
   count,
  ]),
  el('div',{class:'cumulative-selectors'},[
   el('section',{class:'cumulative-panel','aria-label':'Investigations'},[el('h3',{},'Investigations'),invList]),
   el('section',{class:'cumulative-panel','aria-label':'Dates'},[el('h3',{},'Dates'),dateList]),
  ]),
  el('section',{class:'cumulative-panel cumulative-preview-panel','aria-label':'Cumulative table preview'},[el('h3',{},'Preview'),preview]),
  warning,
  el('div',{class:'dialog-actions'},[insert]),
 ]);
 filter.addEventListener('input',drawInvestigations);
 dialog.addEventListener('close',()=>{editor.off('transaction',track);dialog.remove();if(patientReference===dialog)patientReference=null;if(editor&&!editor.isDestroyed)editor.view.focus();});
 patientReference=dialog;app.append(dialog);
 drawInvestigations();drawDates();sync();dialog.showModal();filter.focus();
}
function showPatientReference(section){
 closePatientReference();
 if(!patientSnapshot)return;
 const snapshot=patientSnapshot,medications=section==='medications',title=medications?'Medication History':'Laboratory Observations';
 const data=snapshot[section];if(!data)return;
 const reviewEntries=medications?[]:(data.review_required||[]);
 const reviewIds=new Set(reviewEntries.flatMap(entry=>entry.ids||[]));
 const groupsById=new Map();
 if(!medications)for(const group of (data.groups||[]))for(const id of group.ids||[])groupsById.set(id,group.name||'');
 const entries=[];
 if(medications){
  for(const record of data.history||[])for(const [index,item]of (record.items||[]).entries())entries.push({key:item.id||`med:${record.date}:${index}:${item.name}:${item.quantity||''}:${item.instructions||''}`,date:record.date,item,text:[item.name,item.instructions,item.quantity&&`Quantity ${item.quantity}`].filter(Boolean).join(' · '),reference:'',group:'',review:false});
 }else{
  for(const [index,item]of (data.results||[]).entries())entries.push({key:item.id||`lab:${item.date}:${index}:${item.test}:${item.result}:${item.unit||''}:${item.reference||''}`,date:item.date,item,text:`${item.test}: ${resultWithUnit(item.result,item.unit)}`,reference:item.reference||'',group:item.group||groupsById.get(item.id)||'',review:reviewIds.has(item.id)});
 }
 const dates=new Map();
 for(const entry of entries){if(!dates.has(entry.date))dates.set(entry.date,[]);dates.get(entry.date).push(entry);}
 const dateGroups=[...dates].sort(([left],[right])=>right.localeCompare(left));
 const ordered=()=>dateGroups.flatMap(([,items])=>items);
 const selected=new Set(),rowInputs=new Map(),groupInputs=new Map();
 let shown=[],shownKeys=new Set();
 const filter=el('input',{type:'search',class:'catalogue-search',placeholder:medications?'Search by medication, directions, quantity or date':'Search by test, result, reference, group or date','aria-label':`Search ${title.toLowerCase()}`});
 const warnings=sectionWarnings(snapshot,medications);
 const results=el('div',{class:'patient-reference-results',tabindex:0,'aria-label':title});
 const count=el('output',{role:'status','aria-live':'polite'});
 const selectAllDates=button('Select all dates',()=>{for(const entry of entries)selected.add(entry.key);sync();});
 const selectAllDisplayed=button('Select all displayed',()=>{for(const entry of shown)selected.add(entry.key);sync();});
 const clearSelection=button('Clear selection',()=>{selected.clear();sync();});
 let bookmark=editor.state.selection.getBookmark();
 const track=({transaction})=>{bookmark=bookmark.map(transaction.mapping);};
 editor.on('transaction',track);
 const insert=button('Insert table (0)',()=>{
  if(snapshot!==patientSnapshot||!selected.size)return;
  const chosen=ordered().filter(entry=>selected.has(entry.key));if(!chosen.length)return;
  const selection=bookmark.resolve(editor.state.doc),position=tableInsertionPosition(selection.from,selection);
  const table=editor.schema.nodeFromJSON(observationTable(section,chosen));
  const tr=closeHistory(editor.state.tr);tr.insert(position,table);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size,position+3))));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.dispatch(closeHistory(editor.state.tr));
  dialog.close();editor.view.focus();
 },{class:'primary',disabled:true});
 const reviewPanel=reviewEntries.length?el('details',{class:'reference-review'},[
  el('summary',{},`${reviewEntries.length} laboratory ${reviewEntries.length===1?'result requires review':'results require review'}`),
  el('ul',{},reviewEntries.map(entry=>el('li',{},[el('strong',{},entry.label+': '),entry.message]))),
 ]):null;
 const dialog=el('dialog',{class:'reference-dialog','aria-label':title},[
  el('div',{class:'dialog-header'},[el('h2',{},title),button(ui('close'),()=>dialog.close(),{class:'dialog-close'})]),
  ...(warnings.length?[el('p',{class:'reference-review',role:'alert'},warnings.join(' '))]:[]),
  ...(data.retainedAt?[el('p',{},`Previously retrieved ${formatTimestampLocal(data.retainedAt,language)}`)]:[]),
  ...(reviewPanel?[reviewPanel]:[]),
  filter,
  el('div',{class:'reference-toolbar'},[selectAllDates,selectAllDisplayed,clearSelection,count]),
  results,
  el('div',{class:'dialog-actions'},[insert]),
 ]);
 const sync=()=>{
  const n=selected.size,hidden=[...selected].filter(key=>!shownKeys.has(key)).length;
  insert.textContent=`Insert table (${n})`;insert.disabled=!n;
  count.textContent=`${n} selected${hidden?` (${hidden} hidden by search)`:''} · ${entries.length} ${entries.length===1?'record':'records'}${data.status==='complete'?'':' · '+data.status}`;
  for(const [key,input] of rowInputs)if(input.isConnected)input.checked=selected.has(key);
  for(const group of groupInputs.values()){
   if(!group.input.isConnected)continue;
   const chosen=group.entries.filter(entry=>selected.has(entry.key)).length,all=group.entries.length>0&&chosen===group.entries.length;
   group.input.checked=all;group.input.indeterminate=chosen>0&&!all;
  }
  clearSelection.disabled=!n;
  selectAllDates.disabled=!entries.length;
  const searching=Boolean(filter.value.trim());
  selectAllDisplayed.hidden=!searching;selectAllDisplayed.disabled=!shown.length;
 };
 const draw=()=>{
  const query=filter.value.trim().toLowerCase();
  shown=[];rowInputs.clear();groupInputs.clear();
  const rendered=[];
  for(const [date,items] of dateGroups){
   const formattedDate=displayDate(date,language);
   const rows=items.filter(entry=>`${formattedDate} ${entry.text} ${entry.reference||''} ${entry.group}`.toLowerCase().includes(query));
   if(!rows.length)continue;
   shown.push(...rows);
   const groupInput=el('input',{type:'checkbox','aria-label':`Select all records on ${formattedDate}`,onchange:event=>{for(const entry of rows){if(event.target.checked)selected.add(entry.key);else selected.delete(entry.key);}sync();}});
   groupInputs.set(date,{input:groupInput,entries:rows});
   rendered.push(el('section',{},[
    el('h3',{},el('label',{class:'reference-group-header'},[groupInput,el('span',{},formattedDate)])),
    el('ul',{class:'reference-list'},rows.map(entry=>{
     const checkbox=el('input',{type:'checkbox',onchange:event=>{if(event.target.checked)selected.add(entry.key);else selected.delete(entry.key);sync();}});
     rowInputs.set(entry.key,checkbox);
     return el('li',{'data-review':entry.review?'true':null},el('label',{class:'field-choice'},[checkbox,el('span',{},entry.text),...(entry.reference?[el('small',{},`Reference: ${entry.reference}`)]:[]),...(entry.group?[el('small',{},entry.group)]:[]),...(entry.review?[el('small',{class:'review-badge'},'Requires review')]:[]),...(entry.item.titer?[el('small',{},`Reported titer ${entry.item.titer}`)]:[])]));
    })),
   ]));
  }
  shownKeys=new Set(shown.map(entry=>entry.key));
  results.replaceChildren(...rendered);
  if(!rendered.length)results.append(el('p',{class:'empty-choices',role:'status'},
   medications
    ? (data.status==='unavailable'?'Medication history could not be retrieved.':'No medication history is available for this patient.')
    : (data.status==='unavailable'?'Laboratory results could not be retrieved.':'No laboratory results are available for this patient.')));
  sync();
 };
 filter.addEventListener('input',draw);
 dialog.addEventListener('close',()=>{editor.off('transaction',track);dialog.remove();if(patientReference===dialog)patientReference=null;if(editor&&!editor.isDestroyed)editor.view.focus();});
 patientReference=dialog;app.append(dialog);draw();dialog.showModal();filter.focus();
}
function indent(delta){const type=editor.isActive('heading')?'heading':'paragraph';editor.chain().focus().updateAttributes(type,{indent:Math.max(0,Math.min(8,(editor.getAttributes(type).indent||0)+delta))}).run();}
function syncFormatting(){document.querySelectorAll('[data-command]').forEach(button=>button.setAttribute('aria-pressed',editor.isActive(button.dataset.command.replace('toggle','').toLowerCase())));document.querySelectorAll('[data-alignment]').forEach(button=>button.setAttribute('aria-pressed',editor.isActive({textAlign:button.dataset.alignment})));}
function applyZoom(){
 const surface=document.querySelector('.document-surface');if(!surface)return;const scale=zoom/100;
 surface.dataset.zoom=scale;surface.style.transform=`scale(${scale})`;surface.parentElement.style.width=`${PAGE.width*scale}px`;surface.parentElement.style.height=`${(continuous?surface.offsetHeight:layout.pages*PAGE.height+(layout.pages-1)*PAGE.gap)*scale}px`; positionSectionControls();
}
function setZoom(value,point,anchor){
 const next=Math.round(Math.max(50,Math.min(200,Number(value)))),anchored=!!point;if(next===zoom&&!anchor)return;
 const canvas=document.querySelector('.canvas-scroll'),surface=document.querySelector('.document-surface'),before=surface.getBoundingClientRect(),bounds=canvas.getBoundingClientRect(),style=getComputedStyle(canvas),top=Math.max(bounds.top,document.querySelector('#toolbar').getBoundingClientRect().bottom);
 point||={x:bounds.left+(canvas.clientWidth+parseFloat(style.paddingLeft)-parseFloat(style.paddingRight))/2,y:(top+Math.max(top,Math.min(bounds.bottom,innerHeight)))/2};
 const x=anchor?.x??(point.x-before.left)*100/zoom,y=anchor?.y??(point.y-before.top)*100/zoom;
 // Page breaks stay in A4 coordinates, so view zoom needs no repagination.
 zoom=next;applyZoom();surface.parentElement.style.marginLeft=anchored?Math.max(0,point.x-x*zoom/100-bounds.left-parseFloat(style.paddingLeft)+canvas.scrollLeft)+'px':'';const after=surface.getBoundingClientRect();canvas.scrollLeft=anchored?canvas.scrollLeft+after.left+x*zoom/100-point.x:0;window.scrollBy(0,after.top+y*zoom/100-point.y);
 const controls=document.querySelector('.zoom-controls'),slider=controls.querySelector('input');slider.value=zoom;slider.setAttribute('aria-valuetext',zoom+'%');controls.querySelector('output').textContent=zoom+'%';controls.querySelector('[data-zoom-out]').disabled=zoom===50;controls.querySelector('[data-zoom-in]').disabled=zoom===200;
 document.querySelector('.editor-dropdown')?.reposition();
}
function bindZoom(canvas){
 let wheel=null,pinch=null;
 canvas.parentElement.addEventListener('wheel',event=>{
  if(!event.ctrlKey||document.querySelector('dialog[open]'))return;event.preventDefault();
  const surface=document.querySelector('.document-surface'),rect=surface.getBoundingClientRect();
  if(!wheel||Math.round(wheel.zoom)!==zoom||wheel.x!==event.clientX||wheel.y!==event.clientY||Math.abs(rect.left-wheel.left)>1||Math.abs(rect.top-wheel.top)>1)wheel={zoom,x:event.clientX,y:event.clientY,anchor:{x:(event.clientX-rect.left)*100/zoom,y:(event.clientY-rect.top)*100/zoom}};
  wheel.zoom=Math.max(50,Math.min(200,wheel.zoom*Math.exp(-event.deltaY/100)));setZoom(wheel.zoom,event,wheel.anchor);const after=surface.getBoundingClientRect();wheel.left=after.left;wheel.top=after.top;
 },{passive:false});
 const span=touches=>({x:(touches[0].clientX+touches[1].clientX)/2,y:(touches[0].clientY+touches[1].clientY)/2,distance:Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY)});
 canvas.addEventListener('touchstart',event=>{pinch=null;if(event.touches.length!==2||document.querySelector('dialog[open]'))return;window.dispatchEvent(new Event('pointercancel'));const point=span(event.touches),rect=document.querySelector('.document-surface').getBoundingClientRect();pinch={zoom,distance:point.distance,anchor:{x:(point.x-rect.left)*100/zoom,y:(point.y-rect.top)*100/zoom}};event.preventDefault();},{passive:false});
 canvas.addEventListener('touchmove',event=>{if(!pinch?.distance||event.touches.length!==2||document.querySelector('dialog[open]'))return;event.preventDefault();const point=span(event.touches);setZoom(pinch.zoom*point.distance/pinch.distance,point,pinch.anchor);},{passive:false});
 for(const type of ['touchend','touchcancel'])canvas.addEventListener(type,()=>{pinch=null;});
 window.addEventListener('resize',()=>{wheel=pinch=null;document.querySelector('.document-zoom').style.marginLeft='';});
}
function documentStatus(){return continuous?'Continuous View · Session memory only':`${layout.pages} page${layout.pages===1?'':'s'} · A4 · Session memory only`;}
function renderPages(next){layout=next;if(!pagesLayer)return;
 pagesLayer.replaceChildren(...Array.from({length:continuous?0:next.pages},(_,i)=>el('div',{class:'paper','aria-hidden':'true'},[officialHeader(),officialFooter(i+1,next.pages)])));
 const surface=document.querySelector('.document-surface');
 surface.classList.toggle('continuous-view',continuous);
 surface.style.minHeight=continuous?'':`${next.pages*PAGE.height+(next.pages-1)*PAGE.gap}px`;
 applyZoom();
 const status=document.querySelector('[data-document-status]');if(status)status.textContent=documentStatus();
 if(!next.stable)showMessage(tr('โปรดตรวจสอบการจัดหน้าในตัวอย่าง PDF','Please check the layout in PDF Preview'));
}
function templateContent(template,inherit=true,preset=null){
 const doc=createDocument(template,language,doctorPreferences(),preset),s=patientMemory.merge(doc.content[0].attrs);doc.content[0].attrs=s;
 if(template==='medication'&&inherit&&editor){
  const source=patientMemory.documents.get('referral')?.state.doc||editor.state.doc,sourceSession=sessionOf(source),medicines=[];
  source.descendants(node=>{if(node.type.name==='medicationRow'&&['art','otherMed'].includes(node.attrs.kind)){const name=displayValue(sourceSession,`${node.attrs.kind}.${node.attrs.id}.name`);if(name)medicines.push(name);}});
  if(medicines.length){const section=doc.content.find(n=>n.attrs?.id==='travelMedications');section.content=section.content.filter(n=>n.type!=='medicationRow');
   for(const name of medicines){const id=newId(),choice=definition('travel.name').options.find(option=>option.value===name||option.labels.includes(name));s.values[`travel.${id}.name`]={value:choice?.value||'OTHER',status:'inherited'};if(!choice)s.values[`travel.${id}.other`]={value:name,status:'inherited'};section.content.splice(section.content.length-1,0,medicationRow('travel',id,language));}
  }
 }
 return hydrate(doc);
}
async function openTemplate(template,reset=false,record=null,preset=null){
 if(templateMode){leaveTemplate();return;}
 document.documentElement.lang='en';const version=++opening;
 if(editor){
  if(!reset){commitField(editor);patientMemory.remember(editor.state,baseline);}
  document.querySelector('.editor-dropdown')?.close(false);
  const saved=patientMemory.documents.get(record?.id||(preset?`${template}:${preset}`:template));
  if(saved){language=sessionOf(saved.state.doc).language;editor.view.updateState(saved.state);baseline=saved.baseline;updateSession(editor,s=>patientMemory.merge(s),{addToHistory:false,force:true});}
  else{
   if(record)language=record.language;
   const json=templateContent(template,!reset,record?null:preset);
   if(record){json.content.splice(1,Infinity,...structuredClone(record.document.content));json.content[0].attrs.templateKey=record.id;json.content[0].attrs.preset=null;}
   else json.content[0].attrs.preset=preset||null;
   const doc=editor.schema.nodeFromJSON(hydrate(json));editor.view.updateState(EditorState.create({schema:editor.schema,plugins:editor.state.plugins,doc}));updateSession(editor,s=>s,{addToHistory:false,force:true});baseline=editor.state.doc;
  }
  try{localStorage.setItem('documentLanguage',language);}catch{}
  editor.setOptions({editorProps:{attributes:{...editor.options.editorProps.attributes,lang:language}}});
  patientMemory.capture(sessionOf(editor.state.doc));patientMemory.remember(editor.state,baseline);dirty=patientMemory.dirty(editor.state,baseline);banner.hidden=true;renderToolbar();syncSectionControls();
  if(saved)editor.view.focus();else focusInitialField(editor);return;
 }
 app.replaceChildren(el('p',{class:'editor-loading',role:'status'},tr('กำลังเปิดเอกสาร…','Opening your document…')));
 await document.fonts.ready;if(version!==opening)return;
 pagesLayer=el('div',{class:'paper-layer'});sectionControlHost=null;sectionControlButtons.clear();
 banner=el('div',{class:'validation-banner',role:'status',hidden:true});
 const mount=el('div',{id:'document-editor'}),canvas=el('div',{class:'canvas-scroll'},el('div',{class:'document-zoom'},el('div',{class:'document-surface'},[pagesLayer,mount])));
 app.replaceChildren(el('div',{class:'editor-toolbar',id:'toolbar'}),banner,el('main',{class:'editor-workspace'},[canvas]));bindZoom(canvas);
 editor=new Editor({element:mount,
  extensions:[StarterKit.configure({document:false,blockquote:false,code:false,codeBlock:false,horizontalRule:false,strike:false,link:false,trailingNode:false}),
   SessionData.extend({name:'doc',atom:false,selectable:false,content:'sessionData block+',topNode:true,addAttributes(){return {};},renderHTML(){return ['div',{},0];}}),
   SessionData,TemplateText,LocalizedSuffix,Field,Phrase,ClinicalSection,ClinicalGroup,MedicationRow,BodyText,PageBreak,Picture,InsertionPoint,TextStyle,FontSize,TextAlign.configure({types:['heading','paragraph']}),TableKit.configure({table:{resizable:true}}),TableNavigation,LayoutAttributes,FieldBehaviour.extend({priority:1000}),FormattingMarks,Pagination.configure({onLayout:renderPages,continuous:()=>continuous})],
  content:templateContent(template,true,preset),
  editorProps:{attributes:{role:'textbox','aria-label':tr('เนื้อหาเอกสารที่แก้ไขได้','Editable document body'),'aria-multiline':'true',lang:language,spellcheck:'false'}},
  onCreate:({editor:e})=>{updateSession(e,s=>s,{addToHistory:false,force:true});baseline=e.state.doc;patientMemory.capture(sessionOf(e.state.doc));patientMemory.remember(e.state,baseline);dirty=false;syncSectionControls();loadTemplates();},
  onUpdate:({editor:e,transaction})=>{if(!templateMode){patientMemory.capture(sessionOf(e.state.doc),sessionOf(transaction.before));if(baseline?.type){patientMemory.remember(e.state,baseline);dirty=patientMemory.dirty(e.state,baseline);}if(editor)saveDoctorPreferences();}if(editor)syncSectionControls();},
  onSelectionUpdate:()=>{if(editor){const menu=document.querySelector('.editor-dropdown');if(menu?.dataset.occurrence&&menu.dataset.occurrence!==activeField(editor)?.node.attrs.occurrence)menu.close(false);if(editor.state.selection.node?.type.name==='picture'&&!document.querySelector('.editor-dropdown'))pictureTools(editor.state.selection.node,editor.state.selection.from);positionSectionControls();}},
  onTransaction:()=>{if(editor)syncFormatting();},
 });
 window.clinical.editor=editor;renderToolbar();renderPages({pages:1,stable:true});syncSectionControls();bindSectionControls();bindInsertControl();initTableTrigger();
 const startup=initialFocus;initialFocus=false;
 const hn=startup&&patientLookupEnabled&&!templateMode?document.querySelector('.patient-lookup input[aria-label="Patient HN"]'):null;
 if(hn&&!hn.disabled&&!document.querySelector('dialog[open]'))hn.focus({preventScroll:true});else focusInitialField(editor);
}
function locations(type){const out=[];editor.state.doc.descendants((node,pos)=>{if(node.type.name===type)out.push({node,pos});});return out;}
function insertionPosition(point){if(!point)return;const before=editor.state.doc.resolve(point.pos).nodeBefore;return point.pos-(before?.attrs.prosePlaceholder?before.nodeSize:0);}
function bodyInsertionPosition(body){
 if(!body)return;let position=body.pos+body.node.nodeSize-1;
 if(body.node.childCount===1&&body.node.firstChild.type.name==='paragraph'&&!body.node.firstChild.content.size)return body.pos+1;
 for(let index=body.node.childCount-1;index>=0;index--){const node=body.node.child(index);if(!node.attrs.writingSpace||node.content.size)break;position-=node.nodeSize;}
 return position;
}
function findSection(id){return locations('clinicalSection').find(entry=>entry.node.attrs.id===id);}
function closingPosition(){let pos=editor.state.doc.content.size,signature=pos;editor.state.doc.descendants((node,p)=>{if(node.attrs.role==='closing')pos=Math.min(pos,p);if(node.attrs.role==='signature'||node.type.name==='clinicalGroup'&&node.attrs.id==='signature')signature=Math.min(signature,p);});return Math.min(pos,signature);}
function nodeFromJson(json){return editor.schema.nodeFromJSON(hydrate({type:'doc',content:[{type:'sessionData',attrs:sessionOf(editor.state.doc)},json]}).content[1]);}
function addSections(ids,fresh=false,anchorId=null){
 const current=new Set(locations('clinicalSection').map(s=>s.node.attrs.id)),s=sessionOf(editor.state.doc),nodes=[];const resetIds=[],relocated=[];
 const point=locations('insertionPoint').find(p=>p.node.attrs.id===anchorId);
 for(const id of ids) {
  if(current.has(id)||!INSERT_BLOCKS[id]?.documents.includes(s.template)||point?.node.attrs.allowed&&!point.node.attrs.allowed.includes(id))continue;
  let json=!fresh&&s.archives[id]?structuredClone(s.archives[id]):buildBlock(id,language,s.template);
  const removeDuplicates=n=>{if(n.content)n.content=n.content.flatMap(c=>{if(c.type==='clinicalSection'&&current.has(c.attrs.id)){const existing=(id==='hiv'&&['art','pickup'].includes(c.attrs.id)||id==='syphilis'&&c.attrs.id==='rpr')&&findSection(c.attrs.id);if(existing){relocated.push(existing);return [existing.node.toJSON()];}return [];}return [removeDuplicates(c)];});return n;};json=removeDuplicates(json);
  walk(json,n=>{if(n.type==='clinicalSection')current.add(n.attrs.id);if(fresh&&n.type==='field')resetIds.push(n.attrs.id);});nodes.push(json);
 }
 if(!nodes.length)return;
 if(nodes.some(node=>node.attrs.id==='hiv')){const pickup=locations('clinicalSection').find(entry=>entry.node.attrs.id==='pickup');if(pickup&&!relocated.includes(pickup))relocated.push(pickup);}
 let transaction=closeHistory(editor.state.tr);
 const next=structuredClone(s);for(const id of resetIds)delete next.values[id];
 for(const node of nodes)for(const [id,value]of Object.entries(sectionDefaults(node.attrs.id,language)))if(!next.values[id])next.values[id]={value,status:'default'};
 patchSession(transaction.setMeta('sessionUpdate',true),next);
 for(const entry of relocated.sort((a,b)=>b.pos-a.pos))transaction.delete(entry.pos,entry.pos+entry.node.nodeSize);
 const mainPoint=locations('insertionPoint').find(p=>p.node.attrs.id==='clinical'),closingPoint=locations('insertionPoint').find(p=>p.node.attrs.id==='closing');
 const body=locations('bodyText')[0],position=insertionPosition(closingPoint)??closingPosition(),normalPosition=insertionPosition(point)??insertionPosition(mainPoint)??bodyInsertionPosition(body)??position;
 let normal=nodes.filter(n=>!INSERT_BLOCKS[n.attrs.id].closing);const closing=nodes.filter(n=>INSERT_BLOCKS[n.attrs.id].closing),nested=normal.filter(n=>['art','oi','pickup'].includes(n.attrs.id)),pendingHiv=normal.find(n=>n.attrs.id==='hiv'),hivPoint=locations('insertionPoint').find(p=>p.node.attrs.id==='hiv.optional');
 if(nested.length&&(pendingHiv||hivPoint)){
  if(pendingHiv)walk(pendingHiv,parent=>{const index=parent.content?.findIndex(n=>n.attrs?.id==='hiv.optional');if(index>=0)parent.content.splice(index-(parent.content[index-1]?.attrs?.prosePlaceholder?1:0),0,...nested);});
  else transaction.insert(transaction.mapping.map(insertionPosition(hivPoint)),nested.map(nodeFromJson));
  normal=normal.filter(n=>!nested.includes(n));
 }
 if(s.template==='referral'){
  const grouped=new Map();for(const node of [...normal,...closing]){const id=referralPoint(node.attrs.id);if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push(node);}
  for(const [id,items]of grouped){const group=locations('clinicalGroup').find(p=>p.node.attrs.id===id),destination=insertionPosition(locations('insertionPoint').find(p=>p.node.attrs.id===id))??(group?group.pos+group.node.nodeSize-1:position);transaction.insert(transaction.mapping.map(destination),items.map(nodeFromJson));}
 }else{
  if(normal.length)transaction.insert(transaction.mapping.map(normalPosition),normal.map(nodeFromJson));
  if(closing.length)transaction.insert(transaction.mapping.map(position),closing.map(nodeFromJson));
 }
 editor.view.dispatch(transaction);
 const added=new Set(nodes.map(node=>node.attrs.id));
 const first=fieldsInOrder(editor).find(field=>{const $pos=editor.state.doc.resolve(field.pos+1);for(let depth=$pos.depth;depth>0;depth--)if($pos.node(depth).type.name==='clinicalSection'&&added.has($pos.node(depth).attrs.id))return true;return false;});
 if(first){focusField(editor,first);return true;}
 if(added.has('oi')){
  let position=null;
  editor.state.doc.descendants((node,pos)=>{
   if(position!==null||node.type.name!=='paragraph'||!node.textContent.trim())return;
   const $pos=editor.state.doc.resolve(pos);let inOi=false,listItems=0;
   for(let depth=$pos.depth;depth>0;depth--){const ancestor=$pos.node(depth);if(ancestor.type.name==='clinicalSection'&&ancestor.attrs.id==='oi')inOi=true;if(ancestor.type.name==='listItem')listItems++;}
   if(inOi&&listItems>=2)position=pos+node.nodeSize-1;
  });
  if(position!==null){editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc,position)));editor.view.focus();return true;}
 }
 return false;
}
function removeSection(entry){const s=structuredClone(sessionOf(editor.state.doc));s.archives[entry.node.attrs.id]=entry.node.toJSON();editor.view.dispatch(patchSession(closeHistory(editor.state.tr).setMeta('sessionUpdate',true),s).delete(entry.pos,entry.pos+entry.node.nodeSize));}
function moveEntry(entry,delta,type){
 const $pos=editor.state.doc.resolve(entry.pos),parent=$pos.parent,index=$pos.index();let targetIndex=index+delta;
 while(targetIndex>=0&&targetIndex<parent.childCount&&parent.child(targetIndex).type.name!==type)targetIndex+=delta;
 if(targetIndex<0||targetIndex>=parent.childCount)return;
 const target=parent.child(targetIndex);let targetPos=$pos.start();for(let i=0;i<targetIndex;i++)targetPos+=parent.child(i).nodeSize;
 const tr=closeHistory(editor.state.tr).delete(entry.pos,entry.pos+entry.node.nodeSize);tr.insert(delta<0?targetPos:targetPos+target.nodeSize-entry.node.nodeSize,entry.node);editor.view.dispatch(tr);
}
function addMedication(sectionId,kind){const section=findSection(sectionId);if(!section)return;const row=medicationRow(kind,newId(),language),point=locations('insertionPoint').find(p=>p.node.attrs.id==='medicine:'+sectionId),position=insertionPosition(point)??section.pos+section.node.nodeSize-1;editor.view.dispatch(closeHistory(editor.state.tr).insert(position,nodeFromJson(row)));focusField(editor,fieldsInOrder(editor).find(f=>f.pos>=position));}
function removeRow(entry){const s=structuredClone(sessionOf(editor.state.doc));s.archives[`row:${entry.node.attrs.kind}:${entry.node.attrs.id}`]=entry.node.toJSON();editor.view.dispatch(patchSession(closeHistory(editor.state.tr).setMeta('sessionUpdate',true),s).delete(entry.pos,entry.pos+entry.node.nodeSize));}
function restoreRows(sectionId,kind){const section=findSection(sectionId),s=sessionOf(editor.state.doc);const archived=Object.entries(s.archives).filter(([key])=>key.startsWith(`row:${kind}:`));const existing=new Set(locations('medicationRow').map(x=>x.node.attrs.id));const rows=archived.map(([,row])=>row).filter(row=>!existing.has(row.attrs.id)),point=locations('insertionPoint').find(p=>p.node.attrs.id==='medicine:'+sectionId);if(section&&rows.length)editor.view.dispatch(closeHistory(editor.state.tr).insert(insertionPosition(point)??section.pos+section.node.nodeSize-1,rows.map(nodeFromJson)));}
function sectionAnchors(){
 const out=[];
 if(!editor)return out;
 editor.state.doc.descendants((node,pos)=>{
  if(node.type.name!=='clinicalSection')return true;
  let childPos=pos+1,anchorPos=pos;
  for(let i=0;i<node.childCount;i++){const child=node.child(i);if(['heading','paragraph','bulletList','orderedList'].includes(child.type.name)){anchorPos=childPos;break;}childPos+=child.nodeSize;}
  out.push({id:node.attrs.id,anchorPos});
  return true;
 });
 return out;
}
function bindSectionControls(){
 if(bindSectionControls.bound)return;
 bindSectionControls.bound=true;
 window.addEventListener('resize',positionSectionControls);
 window.addEventListener('scroll',positionSectionControls,true);
}
function syncSectionControls(){
 if(!editor||templateMode){
  if(sectionControlHost)sectionControlHost.replaceChildren();
  sectionControlButtons.clear();
  return;
 }
 if(!sectionControlHost||!sectionControlHost.isConnected){
  sectionControlHost=el('div',{class:'section-controls'});
  sectionControlButtons.clear();
  app.append(sectionControlHost);
 }
 const anchors=sectionAnchors();
 const seen=new Set();
 for(const item of anchors){
  const key=item.id||`section:${item.anchorPos}`;
  seen.add(key);
  let trigger=sectionControlButtons.get(key);
  if(!trigger){
   trigger=button('⋯',()=>openSectionMenu(key,trigger),{class:'section-trigger','data-section-control':item.id,'data-section-key':key,title:'Section actions','aria-label':'Section actions: '+label(INSERT_BLOCKS[item.id]?.labels||[item.id,item.id],'en'),'aria-haspopup':'dialog',onmousedown:event=>event.preventDefault()});
   sectionControlButtons.set(key,trigger);
   sectionControlHost.append(trigger);
  }
  trigger.dataset.anchorPos=String(item.anchorPos);
 }
 for(const [key,trigger] of sectionControlButtons){if(!seen.has(key)){trigger.remove();sectionControlButtons.delete(key);}}
 positionSectionControls();
}
function positionSectionControls(){
 syncTableTrigger();
 if(!sectionControlHost||!editor)return;
 for(const trigger of sectionControlHost.children){
  const pos=Number(trigger.dataset.anchorPos),dom=editor.view.nodeDOM(pos);
  if(!dom||typeof dom.getBoundingClientRect!=='function'){trigger.hidden=true;continue;}
  const rect=dom.getBoundingClientRect();
  trigger.hidden=!rect.width&&!rect.height;
  trigger.style.top=`${Math.max(8,rect.top+2)}px`;
  trigger.style.left=`${Math.max(8,rect.left-32)}px`;
 }
}
function sectionEntryById(id){return locations('clinicalSection').find(entry=>entry.node.attrs.id===id);}
function openSectionMenu(key,trigger){
 const id=sectionControlButtons.get(key)?.dataset.sectionControl;
 const entry=sectionEntryById(id);if(!entry)return;
 const name=label(INSERT_BLOCKS[id]?.labels||[id,id],'en');
 const s=sessionOf(editor.state.doc);
 const content=[];
 const act=fn=>()=>{document.querySelector('.editor-dropdown')?.close(false);fn();};
 const actions=[
  button(ui('up')+': '+name,act(()=>{const current=sectionEntryById(id);if(current)moveEntry(current,-1,'clinicalSection');}),{'aria-label':ui('up')+': '+name}),
  button(ui('down')+': '+name,act(()=>{const current=sectionEntryById(id);if(current)moveEntry(current,1,'clinicalSection');}),{'aria-label':ui('down')+': '+name}),
  button(ui('remove')+': '+name,act(()=>{const current=sectionEntryById(id);if(current)removeSection(current);}),{'aria-label':ui('remove')+': '+name,class:'danger'}),
 ];
 const kind={art:'art',otherMedications:'otherMed',travelMedications:'travel'}[id];
 if(kind){
  const rows=locations('medicationRow').filter(r=>r.node.attrs.kind===kind&&r.pos>entry.pos&&r.pos<entry.pos+entry.node.nodeSize);
  for(const row of rows)content.push(el('div',{class:'row-controls'},[
   el('span',{},displayValue(s,`${kind}.${row.node.attrs.id}.name`)||tr('ยังไม่ได้ระบุยา','Unnamed medication')),
   button('↑',act(()=>moveEntry(row,-1,'medicationRow')),{'aria-label':tr('เลื่อนยาขึ้น','Move medicine up')}),
   button('↓',act(()=>moveEntry(row,1,'medicationRow')),{'aria-label':tr('เลื่อนยาลง','Move medicine down')}),
   button('×',act(()=>removeRow(row)),{'aria-label':tr('นำยาออก','Remove medicine')}),
  ]));
  if(Object.keys(s.archives).some(k=>k.startsWith('row:'+kind+':')))actions.push(button(ui('restore'),act(()=>restoreRows(id,kind)),{title:'Restore removed medication rows'}));
 }
 actions.push(button('Convert to text',act(()=>{const current=sectionEntryById(id);if(current)convertSectionToPlainText(editor,current);}),{'aria-label':'Convert to text: '+name,title:'Keep the wording and detach field synchronisation, calculation and validation'}));
 dropdown('Section: '+name,content,actions,trigger);
}
function fieldScope(entry){
 const $pos=editor.state.doc.resolve(entry.pos+1);let depth=$pos.depth;
 for(let d=$pos.depth-1;d>0;d--)if($pos.node(d).type.name==='phrase'&&$pos.node(d).attrs.guard.includes(entry.node.attrs.id)){depth=d;break;}
 if(depth===$pos.depth)for(let d=$pos.depth-1;d>0;d--)if($pos.node(d).isTextblock&&(($pos.node(d).attrs.guard||[]).includes(entry.node.attrs.id)||$pos.node(d).content.content.some(n=>n.marks.some(m=>m.type.name==='templateText'))||$pos.node(d).childCount===1)){depth=d;break;}
 while(depth>1&&['paragraph','heading','listItem'].includes($pos.node(depth-1).type.name)&&$pos.node(depth-1).childCount===1)depth--;
 let sectionDepth=0;for(let d=depth-1;d>0;d--)if($pos.node(d).type.name==='clinicalSection'){sectionDepth=d;break;}
 const path=[];if(sectionDepth)for(let d=sectionDepth;d<depth-1;d++)path.push($pos.index(d));
 return {pos:$pos.before(depth),size:$pos.node(depth).nodeSize,node:$pos.node(depth).toJSON(),section:sectionDepth?$pos.node(sectionDepth).attrs.id:null,path,index:$pos.index(depth-1)};
}
function removeFields(id,one){
 const entries=locations('field').filter(f=>f.node.attrs.id===id&&(!one||f.node.attrs.occurrence===one.node.attrs.occurrence)),ranges=[];
 for(const entry of entries){const scope=fieldScope(entry);if(!ranges.some(r=>r.pos===scope.pos))ranges.push({...scope,occurrence:entry.node.attrs.occurrence,id});}
 const next=structuredClone(sessionOf(editor.state.doc));for(const range of ranges)next.fieldArchives[range.occurrence]=range;
 const tr=patchSession(closeHistory(editor.state.tr).setMeta('sessionUpdate',true),next);for(const range of ranges.sort((a,b)=>b.pos-a.pos))tr.delete(range.pos,range.pos+range.size);editor.view.dispatch(tr);
}
function restoreField(occurrence){
 let record=sessionOf(editor.state.doc).fieldArchives[occurrence];if(!record)return;
 if(record.section&&!findSection(record.section)){addSections([record.section]);record=sessionOf(editor.state.doc).fieldArchives[occurrence];}
 const pos=Math.max(1,Math.min(record.pos,editor.state.doc.content.size)),next=structuredClone(sessionOf(editor.state.doc));delete next.fieldArchives[occurrence];
 const tr=closeHistory(editor.state.tr).insert(pos,nodeFromJson(record.node));patchSession(tr.setMeta('sessionUpdate',true),next);editor.view.dispatch(tr);
 focusField(editor,fieldsInOrder(editor).find(f=>f.node.attrs.occurrence===occurrence));
}
function openFieldTools(entry){
 if(!editor||!entry)return;
 const s=sessionOf(editor.state.doc),id=entry.node.attrs.id,def=definition(id);
 const close=()=>document.querySelector('.editor-dropdown')?.close(false);
 const act=fn=>()=>{fn();close();};
 const content=el('div',{class:'field-tools-content'});
 if(entry.node.attrs.error||entry.node.attrs.status==='override')content.append(el('p',{},entry.node.attrs.error||'Manual override; automatic recalculation is paused.'));
 if(def.inputHint)content.append(el('p',{},def.inputHint));
 if(/^hiv\.(initialCD4Percent|latestCD4Percent|initialCD4|latestCD4|latestVL)$/.test(id)){
  const related=id.endsWith('Percent')?id+'Date':id+'Unit',relatedField=definition(related);
  const current=id.endsWith('Percent')?displayDate(valueOf(s,related),s.language):valueOf(s,related);
  content.append(el('label',{},[
   label(relatedField.labels,'en'),
   el('input',{value:current,maxlength:id.endsWith('Percent')?10:50,onchange:event=>setValue(related,event.target.value)}),
  ]));
 }
 if(id==='patient.identificationNumber'){
  const types=definition('patient.identificationType').options;
  const hint=el('p',{hidden:valueOf(s,'patient.identificationType')!=='thaiNationalId'},'Thai National ID uses 13 digits. The editor adds the standard hyphens.');
  const select=selectControl('Identification type',types.map(option=>[option.value,label(option.labels,'en')]),value=>{setValue('patient.identificationType',value);hint.hidden=value!=='thaiNationalId';});
  select.value=valueOf(s,'patient.identificationType')||'unspecified';
  content.append(select,hint);
 }
 const actions=el('div',{class:'panel-actions'},[
  button(tr('ละเว้นทุกตำแหน่ง','Omit all occurrences'),act(()=>updateSession(editor,next=>({...next,omitted:[...new Set([...next.omitted,id])]}))),{disabled:entry.node.attrs.required}),
  button(tr('นำตำแหน่งนี้ออก','Remove this occurrence'),act(()=>removeFields(id,entry)),{disabled:entry.node.attrs.required}),
  button(tr('นำทุกตำแหน่งออก','Remove all occurrences'),act(()=>removeFields(id)),{disabled:entry.node.attrs.required}),
  button(tr('แปลงเป็นข้อความ','Convert to text'),act(()=>{const text=displayValue(sessionOf(editor.state.doc),id);if(!text)return;const current=structuredClone(sessionOf(editor.state.doc));current.converted=[...new Set([...(current.converted||[]),id])];const tr=patchSession(closeHistory(editor.state.tr).setMeta('sessionUpdate',true),current),$pos=editor.state.doc.resolve(entry.pos+1);for(let d=$pos.depth-1;d>0;d--)if(($pos.node(d).attrs.guard||[]).includes(id))tr.setNodeMarkup($pos.before(d),undefined,{...$pos.node(d).attrs,guard:$pos.node(d).attrs.guard.filter(key=>key!==id)});editor.view.dispatch(tr.replaceWith(entry.pos,entry.pos+entry.node.nodeSize,editor.schema.text(text,entry.node.firstChild?.marks)));}),{disabled:['OTHER','Other'].includes(valueOf(s,id))}),
  button('Clear value',act(()=>setValue(id,''))),
  ...(id==='patient.age'?[button('Recalculate Age',act(()=>updateSession(editor,next=>recalculate(next,'patient.age'),{recalculate:'patient.age'})))]:[]),
  ...((id.startsWith('syphilis.dose')||id==='syphilis.start'||id==='syphilis.regimen'||id==='syphilis.duration')?[button('Recalculate Schedule',act(()=>updateSession(editor,next=>recalculate(next,'bpg'),{recalculate:'bpg'})))]:[]),
  ...(!valueOf(s,id)&&(/^art\.[^.]+\.tablets$/.test(id)||id==='pickup.days')?[button(id==='pickup.days'?'Use legacy preset: 60 days':'Use legacy preset: 1 tablet',act(()=>setValue(id,id==='pickup.days'?'60':'1')))]:[]),
 ]);
 const restores=[];
 for(const omittedId of s.omitted||[])restores.push(button(ui('restore')+': '+label(definition(omittedId)?.labels||[omittedId,omittedId],'en'),act(()=>updateSession(editor,next=>({...next,omitted:next.omitted.filter(k=>k!==omittedId)})))));
 for(const [occurrence,record] of Object.entries(s.fieldArchives||{}))if(occurrence!==entry.node.attrs.occurrence)restores.push(button('Restore occurrence: '+label(definition(record.id)?.labels||[record.id,record.id],'en'),act(()=>restoreField(occurrence))));
 if(restores.length)content.append(el('div',{class:'panel-actions',role:'group','aria-label':'Restore fields'},restores));
 content.append(actions);
 dropdown(label(def.labels,'en'),[content],[],editor.view.nodeDOM(entry.pos));
}
function setValue(id,value){updateSession(editor,s=>{s.values[id]={value:normalise(id,value,s.language,s),status:definition(id)?.calculated?'override':'manual'};return s;});}
function findAndReplace(anchor){
 const query=el('input',{type:'search','aria-label':'Find text'});
 const replacement=el('input',{'aria-label':'Replacement text'});
 const status=el('output',{role:'status'});
 const find=()=>{
  const matches=findProse(editor.state.doc,query.value);
  const next=matches.find(match=>match.from>=editor.state.selection.to)||matches[0];
  if(next){
   editor.chain().setTextSelection(next).focus().scrollIntoView().run();
   status.textContent=`${matches.indexOf(next)+1} of ${matches.length} matches`;
  }else status.textContent='No matches in ordinary text.';
 };
 const replaceAll=()=>{
  const matches=findProse(editor.state.doc,query.value);
  if(!matches.length){status.textContent='No matches in ordinary text.';return;}
  const tr=closeHistory(editor.state.tr);
  for(const {from,to} of matches.reverse())tr.insertText(replacement.value,from,to);
  editor.view.dispatch(tr);
  status.textContent=`Replaced ${matches.length} ${matches.length===1?'match':'matches'}.`;
 };
 query.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();find();}});
 dropdown('Find and replace',[query,replacement,el('p',{},'Matches ordinary text with the same capitalisation.'),status],
  [button('Find next',find),button('Replace all',replaceAll)],anchor);
}
function dropdown(title,content,actions=[],anchor=null){
 document.querySelector('.editor-dropdown')?.close(false);
 let bookmark=editor.state.selection.getBookmark();const track=({transaction})=>{bookmark=bookmark.map(transaction.mapping);};editor.on('transaction',track);
 const entry=activeField(editor),{$from}=editor.state.selection;let depth=$from.depth;while(depth&&!$from.node(depth).isTextblock)depth--;anchor=anchor||(entry&&editor.view.nodeDOM(entry.pos))||(depth&&editor.view.nodeDOM($from.before(depth)))||editor.view.dom;
 const node=el('section',{class:'editor-dropdown',role:'region','aria-label':title},[el('h2',{},title),...content,el('div',{class:'dialog-actions'},[button(ui('close'),()=>node.close()),...actions])]);
 node.contentEditable='false';const occurrence=anchor.dataset.occurrence;
 const position=()=>{const rect=anchor.getBoundingClientRect(),width=Math.min(420,window.innerWidth-24),top=document.querySelector('#toolbar').getBoundingClientRect().bottom+8;node.style.width=width+'px';node.style.maxHeight=Math.max(100,window.innerHeight-top-12)+'px';const height=node.offsetHeight,below=window.innerHeight-rect.bottom-12;node.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-width-12))+'px';node.style.top=Math.max(top,Math.min(below>=height?rect.bottom+6:rect.top-height-6,window.innerHeight-height-12))+'px';};
 node.reposition=position;
 const outside=event=>{if(!node.contains(event.target)&&!anchor.contains(event.target))node.close(false);};
 const outsideFocus=event=>{if(!node.contains(event.target)&&!editor.view.dom.contains(event.target))node.close(false);};
 const observer=new ResizeObserver(position);
 node.close=(focus=true)=>{editor.off('transaction',track);observer.disconnect();window.removeEventListener('scroll',position,true);window.removeEventListener('resize',position);document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outsideFocus);for(const trigger of [anchor,node.trigger]){trigger?.removeAttribute('aria-controls');trigger?.removeAttribute('aria-expanded');}node.remove();if(focus){const point=anchor.dataset.insertionPoint&&locations('insertionPoint').find(p=>p.node.attrs.id===anchor.dataset.insertionPoint),field=fieldsInOrder(editor).find(f=>f.node.attrs.occurrence===occurrence);if(point&&!point.node.attrs.hidden||field)focusStop(editor,point&&!point.node.attrs.hidden?point:field,false);else{editor.view.dispatch(editor.state.tr.setSelection(bookmark.resolve(editor.state.doc)));editor.view.focus();}}};
 app.append(node);position();observer.observe(node);window.addEventListener('scroll',position,true);window.addEventListener('resize',position);document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outsideFocus);node.querySelector('input,button')?.focus();return node;
}
function keyboardChoices(modal,list,search,choose,finish,multi=true,anchor=null){
 let index=-1,toggled=false,navigated=false;
 const rows=()=>[...list.querySelectorAll('.field-choice')];
 const highlight=()=>{rows().forEach((row,i)=>{row.classList.toggle('is-current-choice',i===index);row.setAttribute('aria-current',String(i===index));row.id||=`${modal.id}-choice-${i}`;});const host=document.activeElement===editor.view.dom?editor.view.dom:search;if(index>=0){const row=rows()[index];row?.scrollIntoView({block:'nearest'});if(row)host.setAttribute('aria-activedescendant',row.id);}else host.removeAttribute('aria-activedescendant');};
 search.addEventListener('input',()=>{index=modal.classList.contains('insert-menu')&&search.value.trim()&&rows().length?0:-1;toggled=false;navigated=false;highlight();});
 list.addEventListener('change',event=>{index=rows().findIndex(row=>row.contains(event.target));toggled=true;highlight();});
 modal.handleKey=event=>{
  if((event.target.closest?.('button')&&event.target!==anchor||event.target.matches?.('input')&&!list.contains(event.target)&&event.target!==search)&&['Enter',' '].includes(event.key))return false;
  if(['ArrowDown','ArrowUp'].includes(event.key)){const count=rows().length;if(count){index=index<0?(event.key==='ArrowDown'?0:count-1):(index+(event.key==='ArrowDown'?1:-1)+count)%count;toggled=false;navigated=true;highlight();}return true;}
  const row=rows()[index],input=row?.querySelector('input');
  if((event.key==='Enter'||event.key==='Tab'&&!event.shiftKey||event.key===' '&&event.target!==search)&&row?.matches('button')){row.click();return true;}
  if(event.key===' '&&multi&&input&&(event.target!==search||navigated)){choose(input,!input.checked);toggled=true;return true;}
  if(event.key==='Enter'||event.key==='Tab'){if(input&&!event.shiftKey&&!toggled&&choose(input,true)===false)return true;return finish(event.key==='Tab',event.shiftKey);}
  return false;
 };
}
function choiceDialog(entry,automatic=false){
 const existing=document.querySelector('.editor-dropdown');if(existing?.dataset.occurrence===entry.node.attrs.occurrence){if(!automatic)existing.querySelector('input')?.focus();return;}
 const id=entry.node.attrs.id,def=definition(id),value=valueOf(sessionOf(editor.state.doc),id),multi=def.type==='multi',selected=new Set((Array.isArray(value)?value:[value]).filter(value=>!multi||String(value).trim())),list=el('div',{class:'catalogue-list'}),search=el('input',{class:'catalogue-search',placeholder:tr('ค้นหา','Search'),'aria-label':tr('ค้นหาตัวเลือก','Search options')});
 if(!def.options)return;
 focusField(editor,entry,false);
 const customValue='__custom__',custom=def.allowCustom?el('input',{class:'catalogue-search','aria-label':'Custom document title',placeholder:'Type your document title',value:def.options.some(option=>option.value===value)?'':value,hidden:!value||def.options.some(option=>option.value===value)}):null;
 if(custom&&!custom.hidden){selected.clear();selected.add(customValue);}
 const options=[...def.options,...(custom?[{value:customValue,labels:['อื่น ๆ (ระบุเอง)','Other (custom title)']}]:[]),...(!multi?[{value:'',labels:['เว้นว่าง','Leave blank']}]:[])];let changed=false;
 const choose=(value,checked=true)=>{if(!multi)selected.clear();if(checked)selected.add(value);else selected.delete(value);if(custom){custom.hidden=value!==customValue;if(!custom.hidden)custom.focus();}if(id==='mpox.risks'&&checked){if(value==='noneKnown'){selected.clear();selected.add(value);}else selected.delete('noneKnown');}changed=true;};
 const checks=()=>list.querySelectorAll('[data-choice-value]').forEach(input=>{input.checked=selected.has(input.dataset.choiceValue);});
 const draw=()=>{list.replaceChildren(...options.filter(o=>o.labels.join(' ').toLowerCase().includes(search.value.toLowerCase())||o.value.toLowerCase().includes(search.value.toLowerCase())).map(o=>el('label',{class:'field-choice'},[el('input',{type:multi?'checkbox':'radio',name:'choice','data-choice-value':o.value,checked:selected.has(o.value),onchange:e=>{choose(o.value,e.target.checked);checks();}}),label(o.labels,language)])));};
 search.addEventListener('input',draw);draw();let modal;
 const finish=(advance=false,back=false)=>{if(changed)setValue(id,multi?[...selected]:selected.has(customValue)?custom.value:[...selected][0]||'');else commitField(editor);modal.close(false);const current=fieldsInOrder(editor).find(f=>f.node.attrs.occurrence===entry.node.attrs.occurrence);focusField(editor,current,false);return advance?moveField(editor,back):true;};
 custom?.addEventListener('input',()=>{changed=true;});custom?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();finish();}});
 const actions=[button('Clear value',()=>{setValue(id,'');modal.close();}),button('Remove this occurrence',()=>{modal.close(false);removeFields(id,entry);})];
 actions.unshift(button('Apply selection',()=>{changed=true;finish();},{class:'primary'}));
 modal=dropdown(label(def.labels,'en'),[search,el('p',{class:'choice-hint'},'↑/↓ Choose · Enter Apply · Tab Apply and next'+(multi?' · Space Toggle multiple choices':'')),list,...(custom?[custom]:[])],actions,editor.view.nodeDOM(entry.pos));
 modal.dataset.occurrence=entry.node.attrs.occurrence;modal.id='field-options-'+entry.node.attrs.occurrence;const field=editor.view.nodeDOM(entry.pos);field.setAttribute('aria-expanded','true');field.setAttribute('aria-controls',modal.id);
 keyboardChoices(modal,list,search,(input,checked)=>{choose(input.dataset.choiceValue,checked);checks();if(input.dataset.choiceValue===customValue)return false;},finish,multi);
 if(automatic)editor.view.focus();
}
function insertionContext(pos=editor.state.selection.from){
 const $pos=editor.state.doc.resolve(pos),points=locations('insertionPoint');
 for(let depth=$pos.depth;depth>=0;depth--){const parent=$pos.node(depth);let point;if(parent.type.name==='clinicalSection')point=points.find(p=>p.node.attrs.section===parent.attrs.id);else point=points.find(p=>p.pos>=$pos.start(depth)&&p.pos<$pos.end(depth)&&$pos.doc.resolve(p.pos).parent===parent);if(point)return {...point.node.attrs,pos:point.pos};}
 return {};
}
function bindInsertControl(){
 let position=0,paragraph=null,opening=false;const control=button('＋',()=>{opening=true;try{commitField(editor);editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(position))));insertMenu({...insertionContext(position),atCaret:true},control);}finally{opening=false;}},{class:'context-insert',hidden:true,'aria-label':'Insert here','aria-haspopup':'dialog',title:'Insert content (/ in an empty paragraph)',onmousedown:event=>event.preventDefault()});app.append(control);
 const place=()=>{if(control.hidden)return;const rect=editor.view.coordsAtPos(position),top=document.querySelector('#toolbar').getBoundingClientRect().bottom;control.style.left=Math.max(8,Math.min(rect.left+8,innerWidth-40))+'px';control.style.top=Math.max(top+8,Math.min(rect.bottom+3,innerHeight-40))+'px';};
 const show=(event,force=false)=>{if(event.buttons||editor.view.composing||document.querySelector('.editor-dropdown')||document.activeElement?.closest?.('[data-insertion-point]'))return;const target=event.target.closest?.('.tiptap p,.tiptap h1,.tiptap h2');if(!target)return;const rect=control.getBoundingClientRect(),near=!control.hidden&&event.clientX>=rect.left-20&&event.clientX<=rect.right+20&&event.clientY>=rect.top-20&&event.clientY<=rect.bottom+20;if(!force&&!control.hidden&&(target===paragraph||near))return;const found=editor.view.posAtCoords({left:event.clientX,top:event.clientY});if(!found)return;position=found.pos;paragraph=target;control.hidden=false;place();};
 const hide=()=>{if(!opening){control.hidden=true;paragraph=null;}};editor.view.dom.addEventListener('pointermove',show);editor.view.dom.addEventListener('pointerup',event=>show(event,true));editor.view.dom.addEventListener('pointerleave',event=>{if(!control.contains(event.relatedTarget)&&!document.querySelector('.editor-dropdown'))hide();});control.addEventListener('pointerleave',event=>{if(!editor.view.dom.contains(event.relatedTarget)&&!document.querySelector('.editor-dropdown'))hide();});editor.on('transaction',({transaction})=>{position=transaction.mapping.map(position);if(transaction.docChanged||transaction.selectionSet)hide();});window.addEventListener('scroll',place,true);window.addEventListener('resize',place);editor.on('destroy',()=>{window.removeEventListener('scroll',place,true);window.removeEventListener('resize',place);control.remove();});
}
function insertMenu(context={},anchor=null){
 commitField(editor);const point=locations('insertionPoint').find(p=>p.node.attrs.id===context.id),s=sessionOf(editor.state.doc),selected=new Set(),list=el('div',{class:'catalogue-list'}),search=el('input',{class:'catalogue-search',placeholder:'Search or browse: HIV, medicine, paragraph…','aria-label':'Search insert options'}),fresh=el('input',{type:'checkbox'});let modal;
 const execute=fn=>{modal.close();fn(context.atCaret?undefined:point?.pos);};
 const commands=[{id:'paragraph',name:'Text paragraph',description:'Write your own text after this paragraph',run:()=>execute(insertParagraph)},{id:'table',name:'Table',description:'Insert a table with three columns',run:()=>execute(insertTable)},{id:'picture',name:'Picture',description:'Insert an image from your computer',run:()=>execute(choosePicture)},{id:'pageBreak',name:'Page break',description:'Start the following content on a new page',run:()=>execute(insertPageBreak)}];
 const medicine=context.kind==='medicine'?context:insertionContext();if(medicine.kind==='medicine')commands.unshift({id:'medicine',name:'Add medicine',description:'Add another medicine to this section',run:()=>execute(()=>addMedication(medicine.section,{art:'art',otherMedications:'otherMed',travelMedications:'travel'}[medicine.section]))});
 const blocks=availableBlocks(s,context.kind==='medicine'?{allowed:[]}:context).map(section=>{const fields=[];walk(buildBlock(section.id,language,s.template),node=>{if(node.type==='field'){const name=label(definition(node.attrs.id)?.labels||[node.attrs.id,node.attrs.id],'en');if(!fields.includes(name))fields.push(name);}});return {...section,name:section.id==='hiv'?'HIV / Retroviral infection':label(section.labels,'en'),keywords:fields.join(' '),description:({hiv:'Diagnosis, ART, laboratory results and follow-up',tbActive:'Sputum AFB, GeneXpert, culture / DST, LPA and current treatment',crag:'Positive blood test date',cmvr:'Examination date and fundus camera findings'})[section.id]||fields.slice(0,3).join(' · ')||'Add this wording to your letter',group:section.closing||referralPoint(section.id)==='enclosures'?'Closing / Enclosures':section.disease&&!section.legacy?'Clinical information':['art','oi','pickup','cd4','viralLoad'].includes(section.id)?'HIV details':['examination','leave','syphilisTreatment','tbTreatment','attendance','comments','otherMedications','travelMedications'].includes(section.id)?'Treatment / Follow-up':'Patient / Document'};});
 const select=(id,checked)=>{if(checked)selected.add(id);else selected.delete(id);modal?.querySelector('[data-insert-selected]')?.toggleAttribute('disabled',!selected.size);};
 const draw=()=>{list.replaceChildren();const query=search.value.trim().toLowerCase(),matches=item=>[item.id,item.name,item.description,item.keywords,...(item.labels||[]),/Medications|^art$|^oi$|^pickup$/.test(item.id)?'medicine medication drug':''].join(' ').toLowerCase().includes(query),groups=context.id?['Clinical information','HIV details','Treatment / Follow-up','Patient / Document','Closing / Enclosures','Writing']:['Writing','Clinical information','HIV details','Treatment / Follow-up','Patient / Document','Closing / Enclosures'];for(const group of groups){const items=group==='Writing'?commands.filter(matches):blocks.filter(item=>item.group===group&&matches(item));if(!items.length)continue;list.append(el('h3',{class:'insert-group'},group));for(const item of items){const caption=el('span',{},[el('strong',{},item.name),el('small',{},item.description),s.archives[item.id]?el('small',{},'Restores your previous values and wording'):null]);list.append(group==='Writing'?button(caption,item.run,{class:'field-choice','data-insert-action':item.id}):el('label',{class:'field-choice'},[el('input',{type:'checkbox','data-section-choice':item.id,checked:selected.has(item.id),onchange:event=>select(item.id,event.target.checked)}),caption]));}}if(!list.children.length)list.append(el('p',{class:'empty-choices',role:'status'},'No matching options. Clear the search to browse.'));};
 const finish=(advance=false,back=false)=>{modal.close();if(!back&&selected.size&&addSections([...selected],fresh.checked,context.id))return true;const current=point&&locations('insertionPoint').find(p=>p.node.attrs.id===context.id);if(current&&!context.atCaret&&!current.node.attrs.hidden)focusStop(editor,current,false);return advance||current?.node.attrs.hidden?moveField(editor,back,context.atCaret?{pos:editor.state.selection.from}:current):true;};
 search.addEventListener('input',draw);draw();modal=dropdown('Insert',[search,list,el('p',{class:'choice-hint'},'↑↓ Choose · Enter Insert · Space Select blocks · Tab Continue · Esc Close'),blocks.length?el('details',{class:'insert-restore-options'},[el('summary',{},'Restore options'),el('label',{class:'field-choice'},[fresh,'Start selected blocks afresh (clears their shared values)'])]):null],blocks.length?[button('Insert selected blocks',()=>finish(),{class:'primary','data-insert-selected':'',disabled:true})]:[],anchor||(!context.atCaret&&point&&editor.view.nodeDOM(point.pos)));
 modal.id='insert-options-'+newId();modal.setAttribute('role','dialog');modal.classList.add('insert-menu');if(point)modal.dataset.insertionId=context.id;const trigger=anchor||(!context.atCaret&&point&&editor.view.nodeDOM(point.pos)?.querySelector('button'))||document.querySelector('[data-insert-toolbar]');modal.trigger=trigger;trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls',modal.id);keyboardChoices(modal,list,search,(input,checked)=>{input.checked=checked;select(input.dataset.sectionChoice,checked);},finish,true,trigger);
}
function afterCurrentParagraph(){const {$from}=editor.state.selection;for(let d=$from.depth;d>0;d--)if($from.node(d).isTextblock)return $from.after(d);return editor.state.selection.to;}
function insertParagraph(pos=afterCurrentParagraph()){commitField(editor);if(editor.state.selection.$from.parent.type.name==='paragraph'&&!editor.state.selection.$from.parent.content.size&&!editor.state.selection.$from.parent.attrs.role){editor.commands.updateAttributes('paragraph',{prosePlaceholder:false});editor.view.focus();return;}const tr=closeHistory(editor.state.tr).insert(pos,editor.schema.nodes.paragraph.create());tr.setSelection(TextSelection.create(tr.doc,pos+1));editor.view.dispatch(tr.scrollIntoView());editor.view.focus();}
function choosePicture(position=afterCurrentParagraph()){
 const current=activeField(editor);if(current&&['document.date','document.title','document.addressee','referral.purposes','referral.customPurpose'].includes(current.node.attrs.id)){const body=locations('bodyText')[0];position=bodyInsertionPosition(body)??closingPosition();}
 const target=editor,generation=opening,input=el('input',{type:'file',accept:'image/png,image/jpeg',hidden:true});app.append(input);const track=({transaction})=>{position=transaction.mapping.map(position,1);};target.on('transaction',track);
 const finish=()=>{target.off('transaction',track);input.remove();};
 input.addEventListener('change',async()=>{try{if(!input.files[0])return;const attrs=await readPicture(input.files[0]);if(editor!==target||target.isDestroyed||generation!==opening)return;editor.commands.insertContentAt(position,{type:'picture',attrs});editor.chain().focus().setNodeSelection(position).run();}catch(error){showMessage(error.message+' Your letter is preserved.');}finally{finish();}},{once:true});
 input.addEventListener('cancel',finish,{once:true});input.click();
}
function pictureTools(node,pos){
 if(!node)return;
 const update=attrs=>editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...node.attrs,...attrs}));
 const alt=el('input',{'aria-label':'Picture description',value:node.attrs.alt,maxlength:PICTURE_LIMITS.caption,onchange:event=>update({alt:event.target.value})});
 const caption=el('input',{'aria-label':'Picture caption',value:node.attrs.caption,maxlength:PICTURE_LIMITS.caption,placeholder:'Optional caption',onchange:event=>update({caption:event.target.value})});
 const widths=[25,50,75,100];if(!widths.includes(node.attrs.width))widths.push(node.attrs.width);
 const select=selectControl('Picture width',widths.sort((a,b)=>a-b).map(n=>[n,n===100?'Full width':`${Number(n.toFixed(1))}% width`]),value=>update({width:Number(value)}));
 select.value=String(node.attrs.width);
 const content=el('div',{class:'image-tools'},[el('p',{},'Drag a corner to resize proportionally.'),el('label',{},['Description',alt]),el('label',{},['Caption',caption]),select]);
 let modal;
 modal=dropdown('Picture',[content],[button('Remove picture',()=>{editor.view.dispatch(closeHistory(editor.state.tr).delete(pos,pos+node.nodeSize));modal.close(false);},{class:'danger'})],editor.view.nodeDOM(pos));
}
function insertPageBreak(pos=afterCurrentParagraph()){editor.commands.insertContentAt(pos,{type:'pageBreak'});editor.commands.focus();}
function insertTable(pos=afterCurrentParagraph()){
 if(editor.isActive('table'))return;
 editor.chain().setTextSelection(pos).insertTable({rows:3,cols:3,withHeaderRow:true}).focus().run();
}
function shortcutHelp(){
 const shortcuts=[['/','Open Insert in an empty paragraph or on a focused insertion point'],['↑ / ↓','Browse field choices and insert options'],['Enter','Apply a choice or insert the highlighted option'],['Space','Select multiple clinical blocks after browsing with arrows'],['Alt+↓','Search choices for the selected field'],['Tab','Next field or insertion point; inside a table, next existing cell or exit after the last cell'],['Shift+Tab','Previous field or insertion point; inside a table, previous cell or exit before the first cell'],['Ctrl/Cmd+Z',ui('undo')],['Ctrl/Cmd+Shift+Z / Ctrl+Y',ui('redo')],['Ctrl/Cmd+Shift+V','Paste as plain text'],['Ctrl/Cmd+B / I / U','Bold / Italic / Underline'],['Ctrl/Cmd+P',ui('print')],['Escape','Close a menu and return to your editing position']];
 const guide=[
  'Formatting: Use ¶ to show non-printing marks without changing the document or PDF. Use Formatting → Clear Formatting, Reset Paragraph or Remove List Formatting to recover ordinary text.',
  'Clinical modules & prose: Add ordinary paragraphs before, between or inside clinical sections. Field actions (⋯) manage related values, omission, removal, conversion, clearing and recalculation. Convert to text keeps wording while detaching automatic field updates.',
  'Views & tables: Switch between Page Layout and Continuous View at any time without losing history. Tab and Shift+Tab move between existing cells and exit the table at its edges without adding rows; use the contextual Table button or toolbar Table control to select cells, rows, columns or the whole table, insert or delete rows and columns, copy/cut/paste, or delete the table. Inserted Laboratory or Medication History tables are ordinary editable tables and are not rewritten by Refresh.',
  'Templates: Templates → Edit Template opens patient-free Template Mode stored only in this browser’s IndexedDB. Export JSON before changing origin, port, HTTP/HTTPS or browser profile.',
  'Patient lookup & PDF: Fetch/Refresh require explicit identity confirmation and ask before replacing edited values. PatientData detects recognised salutation prefixes and automatically populates matching laboratory fields. The Laboratory and Medication History dialogs support multi-select Insert table (N) at the current position; medication history never fills prescribed medication fields or infers doses. PDF Preview shows the exact downloadable A4 PDF.',
 ];
 dropdown(ui('help'),[el('p',{},'Press Enter to write another paragraph, then / to browse insert options. Slashes inside existing text and fields (such as 80/400 mg) remain ordinary text.'),el('p',{'data-document-status':'',role:'status'},documentStatus()),el('table',{class:'shortcuts-table'},el('tbody',{},shortcuts.map(([key,text])=>el('tr',{},[el('td',{},el('kbd',{},key)),el('td',{},text)])))),el('ul',{},guide.map(text=>el('li',{},text)))],[],document.querySelector('[data-editor-help]'));
}
function showMessage(message){banner.hidden=false;banner.replaceChildren(document.createTextNode(message));}
function showErrors(errors){banner.hidden=!errors.length;if(errors.length)banner.replaceChildren(el('strong',{},tr('โปรดตรวจสอบข้อมูลก่อนพิมพ์หรือดาวน์โหลด','Review these fields before printing or downloading')),el('ul',{},errors.map(error=>el('li',{},button(`${error.label}: ${error.message}`,()=>focusField(editor,fieldsInOrder(editor).find(f=>f.node.attrs.id===error.id)))))));}
function payload(){
 const doc=editor.getJSON(),s=sessionOf(doc);
 for(const [id,record]of Object.entries(s.values))if(record.editing)s.values[id]={...record,value:normalise(id,record.value,s.language),editing:false};
 doc.content[0].attrs=recalculate(s);
 return {doc,errors:validateDocument(doc),payload:{type:label(TEMPLATE_NAMES[s.template],'en'),patientName:valueOf(s,'patient.name')||valueOf(s,'document.addressee'),language:s.language,content:toPdf(doc)}};
}
async function exportDocument(action){
 if(busy||templateMode)return;
 const snapshot=payload();showErrors(snapshot.errors);if(action!=='preview'&&snapshot.errors.length)return;
 busy=true;
 try {
  if(action==='download')await PdfGenerator.save(snapshot.payload);
  else if(action==='print')await PdfGenerator.print(snapshot.payload);
  else {
   const modal=el('dialog',{class:'preview-dialog'},[el('div',{class:'dialog-header'},[el('h2',{},ui('preview')),button(ui('close'),()=>modal.close(),{class:'dialog-close'})]),el('p',{class:'privacy-hint'},snapshot.errors.length?tr('ตัวอย่างมีข้อมูลที่ต้องตรวจสอบ ยังไม่สามารถพิมพ์หรือดาวน์โหลดฉบับสมบูรณ์ได้','Preview contains incomplete information. Complete validation before final export.'):tr('โปรดตรวจสอบรูปแบบและเนื้อหาก่อนพิมพ์','Review the layout and clinical content before printing.'))]);
   app.append(modal);modal.showModal();let url='';modal.addEventListener('close',()=>{modal.remove();if(url)URL.revokeObjectURL(url);});
   const blob=await PdfGenerator.generateBlob(snapshot.payload);if(!modal.open)return;
   url=URL.createObjectURL(blob);modal.append(el('iframe',{class:'preview-frame',title:ui('preview'),src:url}));
  }
 }catch{showMessage(tr('ไม่สามารถสร้าง PDF ได้ ข้อมูลในเอกสารยังอยู่ครบ กรุณาลองอีกครั้ง','Unable to generate the PDF. Your letter is preserved. Please try again.'));}
 finally{busy=false;}
}
function clearForm(){if(dirty&&!confirm('Clear all patient information, pictures and edits in every retained template? Doctor preferences and the selected template/language are kept.'))return;const {template,templateKey,preset}=sessionOf(editor.state.doc);saveDoctorPreferences();cancelPatientRequest();stopPatientPrintout();closePatientPrintout();closePatientReference();patientSnapshot=null;patientHn='';patientStatus='';patientMemory.clear();dirty=false;openTemplate(template,true,templates.find(record=>record.id===templateKey),preset);}
window.clinical={editor:null,payload,setValue,addSections,switchTemplate:navigate,get layout(){return layout;},get dirty(){return dirty;}};
document.addEventListener('fieldchoices',event=>{if(!editor)return;const entry=fieldsInOrder(editor).find(f=>f.node.attrs.occurrence===event.detail.occurrence);if(entry)choiceDialog(entry,event.detail.automatic);});
document.addEventListener('fieldinputlimit',event=>showMessage('The pasted value exceeds this field’s input limit. The existing value was kept. '+(definition(event.detail.id).inputHint||'')));
document.addEventListener('fieldremove',event=>{if(!editor)return;const entry=locations('field').find(f=>f.node.attrs.occurrence===event.detail.occurrence);if(entry){document.querySelector('.editor-dropdown')?.close(false);removeFields(entry.node.attrs.id,entry);editor.view.focus();}});
document.addEventListener('fieldtools',event=>{if(!editor)return;const entry=fieldsInOrder(editor).find(f=>f.node.attrs.occurrence===event.detail.occurrence);if(entry)openFieldTools(entry);});
document.addEventListener('insertmenu',event=>{if(editor)insertMenu(event.detail||{...insertionContext(),atCaret:true});});
document.addEventListener('keydown',event=>{const menu=document.querySelector('.editor-dropdown');if(!menu||event.isComposing||editor?.view.composing)return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();menu.close();}else if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&(menu.contains(event.target)||editor?.view.dom.contains(event.target))&&menu.handleKey?.(event)){event.preventDefault();event.stopPropagation();}},true);
window.addEventListener('beforeunload',event=>{if(dirty||templateMode&&!editor.state.doc.eq(baseline)){event.preventDefault();event.returnValue='';}});
window.addEventListener('popstate',openTemplateAtLocation);
document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='p'&&editor&&!document.querySelector('dialog[open]')){event.preventDefault();exportDocument('print');}});
document.addEventListener('keydown',event=>{if(!editor||event.isComposing||editor.view.composing||event.altKey||!(event.ctrlKey||event.metaKey)||document.querySelector('dialog[open]'))return;const plus=['+','='].includes(event.key)||['Equal','NumpadAdd'].includes(event.code),minus=['-','_'].includes(event.key)||['Minus','NumpadSubtract'].includes(event.code);if(plus||minus){event.preventDefault();setZoom(zoom+(plus?10:-10));}},true);
async function initialiseApplication(){
 let config=null;
 try{
  const response=await fetch('/api/v1/patient-data-status',{cache:'no-store'});
  config=response.ok&&response.headers.get('content-type')?.includes('application/json')?await response.json():null;
 }catch{}
 if(config?.enabled===true)patientLookupEnabled=true;
 initialFocus=true;
 await openTemplateAtLocation();
}
initialiseApplication();
window.addEventListener('pagehide',()=>{stopPatientPrintout();cancelPatientRequest();});
