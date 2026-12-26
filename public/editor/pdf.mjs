import { sessionOf, displayValue, valueOf, templateProse, hasManualContent, emptyProse, printableField, printableNode } from './model.mjs';
const thaiWords=new Intl.Segmenter('th',{granularity:'word'});
export function toPdf(doc) {
 const session=sessionOf(doc),H=globalThis.PdfGenerator?.helpers||globalThis.window?.PdfGenerator.helpers;
 const runs=(text,options)=>H.text(text,options).text.flatMap(run=>{
  const styled={...run,...options};
  // Empty runs let pdfmake wrap Thai words without inserting printable characters.
  return /[\u0E00-\u0E7F]/.test(run.text)?Array.from(thaiWords.segment(run.text),({segment})=>[{...styled,text:segment},{text:''}]).flat():[styled];
 });
 const supported=node=>printableNode(node,session);
 const inline=(node,marks=[])=>{
  if(!supported(node))return [];
  const all=[...marks,...(node.marks||[])],options={};
  for(const m of all){if(m.type==='bold')options.bold=true;if(m.type==='italic')options.italics=true;if(m.type==='underline')options.decoration='underline';if(m.type==='textStyle'&&m.attrs?.fontSize)options.fontSize=parseFloat(m.attrs.fontSize);}
  if(node.type==='text'){const prose=all.find(m=>m.type==='templateText');return runs(prose?templateProse(node.text,prose.attrs,session):node.text,options);}
  if(node.type==='localizedSuffix')return runs(node.attrs[session.language]||'',options);
  if(node.type==='hardBreak')return runs('\n',options);
  if(node.type==='field') {
   if(!printableField(node.attrs.id,session))return [];
   if(valueOf(session,node.attrs.id)==='OTHER'||valueOf(session,node.attrs.id)==='Other')return [];
   const display=displayValue(session,node.attrs.id);if(!display)return [];const current=(node.content||[]).map(n=>n.type==='hardBreak'?'\n':n.text||'').join('').replace(/\u200B/g,'');
   if(current===display)return (node.content||[]).flatMap(child=>inline(child,all));
   return runs(display,{...options,...(node.content?.[0]?.marks||[]).reduce((o,m)=>({...o,...(m.type==='bold'?{bold:true}:m.type==='italic'?{italics:true}:m.type==='underline'?{decoration:'underline'}:m.type==='textStyle'&&m.attrs.fontSize?{fontSize:parseFloat(m.attrs.fontSize)}:{})}),{})});
  }
  return (node.content||[]).flatMap(child=>inline(child,all));
 };
 const meaningful=items=>items.some(n=>n.text==='\u00A0'||n.text?.some?.(t=>String(t.text||'').trim()||t.text.includes('\n'))||n.stack?.length||n.ul?.length||n.ol?.length||n.pageBreak);
 const blocks=(nodes,inList=false)=>nodes.flatMap(node=>{
  if(!supported(node)||['sessionData','insertionPoint'].includes(node.type))return [];
  const children=node.content||[];
  if(node.type==='picture'){const width=180*72/25.4*(node.attrs.width/100),height=233*72/25.4-80;return [{stack:[{image:node.attrs.src,fit:[width,height],alignment:'center'},...(node.attrs.caption?[{text:runs(node.attrs.caption,{}),fontSize:10,margin:[0,4,0,0],alignment:'center'}]:[])],unbreakable:true,margin:[0,8,0,8]}];}
  if(node.type==='table'){
   const body=children.map(()=>[]),weights=[];
   for(const [rowIndex,row]of children.entries()){
    let column=0;
    for(const cell of row.content||[]){
     while(body[rowIndex][column])column++;
     const colSpan=cell.attrs?.colspan||1,rowSpan=Math.min(cell.attrs?.rowspan||1,body.length-rowIndex);
     const stack=blocks(cell.content||[]);
     body[rowIndex][column]={
      stack:stack.length?stack:[{text:''}],colSpan,rowSpan,
      ...(cell.type==='tableHeader'?{fillColor:'#edf2f4',bold:true}:{}),
     };
     for(let dy=0;dy<rowSpan;dy++)for(let dx=0;dx<colSpan;dx++)if(dx||dy)body[rowIndex+dy][column+dx]={};
     cell.attrs?.colwidth?.forEach((width,i)=>{if(width>0)weights[column+i]=width;});
     column+=colSpan;
    }
   }
   const columns=Math.max(0,...body.map(row=>row.length));
   if(!columns)return [];
   const sizes=Array.from({length:columns},(_,i)=>weights[i]||100),total=sizes.reduce((sum,width)=>sum+width,0);
   const widths=sizes.map(width=>weights.length?`${width/total*100}%`:'*');
   const headerRows=children[0]?.content?.every(cell=>cell.type==='tableHeader')?1:0;
   return [{table:{headerRows,widths,body:body.map(row=>Array.from({length:columns},(_,i)=>row[i]||{text:''}))},margin:[0,4,0,5]}];
  }
  if(node.type==='pageBreak')return [{text:'',pageBreak:'before'}];
  if(['paragraph','heading'].includes(node.type)) {
   const text=inline(node),combined=text.map(n=>n.text).join('');
   const title=node.type==='heading',margin=[(node.attrs?.indent||0)*12,node.attrs?.spacingBefore??(title?4:0),0,node.attrs?.spacingAfter??(inList?2:5)];
   if(!combined.trim()&&!combined.includes('\n')){
    if(node.attrs?.prosePlaceholder&&!node.attrs?.writingSpace&&emptyProse(node))return [];
    if(!title&&emptyProse(node)&&!node.attrs?.role)return [{text:'\u00A0',fontSize:10,lineHeight:1.05,margin}];
    return node.attrs?.spacingAfter>5?[{text:'',margin:[0,0,0,node.attrs.spacingAfter]}]:[];
   }
   return [{text,alignment:node.attrs?.textAlign||'left',bold:title||undefined,fontSize:title&&node.attrs.level===1?16:10,lineHeight:1.05,margin}];
  }
  if(['bulletList','orderedList'].includes(node.type)) {
   const items=children.filter(supported).map(child=>({stack:blocks(child.content||[],true)})).filter(item=>meaningful(item.stack));
   return items.length?[{[node.type==='bulletList'?'ul':'ol']:items,margin:[12,0,0,2],...(node.type==='orderedList'?{start:node.attrs?.start||1}:{})}]:[];
  }
  if(node.type==='clinicalSection'||node.type==='clinicalGroup') {
   if(node.attrs.id==='art'){const item=children.find(child=>child.type==='bulletList')?.content?.[0];if(item&&!hasManualContent(node)&&!meaningful(blocks(item.content.slice(1),true)))return [];}
   const output=blocks(children,inList),body=blocks(children.filter(c=>c.type!=='heading'),inList);
   if(node.type==='clinicalGroup'&&node.attrs.id==='signature'&&[4,5].includes(children.length)&&children.every(child=>child.type==='paragraph')&&output.flatMap(n=>n.text||[]).map(run=>run.text).join('').length<400)return [{stack:output,unbreakable:true}];
   return meaningful(body)||(node.attrs.diagnosis||children.some(child=>child.type==='heading'&&supported(child)&&hasManualContent(child)))&&meaningful(output)?output:[];
  }
  if(node.type==='medicationRow'){
   const kind=node.attrs.kind,id=node.attrs.id;
   if(!printableField(`${kind}.${id}.name`,session)&&!hasManualContent(node))return [];
   const content=blocks(children,true);return content.length?[{ul:content.map(item=>({stack:[item]})),margin:[12,0,0,2]}]:[];
  }
  return blocks(children,inList);
 });
 return blocks(doc.content||[]);
}
