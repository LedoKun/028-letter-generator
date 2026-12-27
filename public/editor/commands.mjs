import { createChainableState } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { DOMParser as PMDOMParser, Fragment } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { liftListItem } from '@tiptap/pm/schema-list';
import { displayValue, printableField, printableNode, sessionOf, templateProse, valueOf } from './model.mjs';
import { patchSession } from './session.mjs';

// Safe HTML paste allowlist: keeps headings, paragraphs, bold/italic/underline,
// lists and tables while stripping scripts, styles, MSO bloat, event handlers,
// remote images, and uncontrolled clinical field bindings.
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'DIV', 'H1', 'H2', 'H3', 'H4',
  'STRONG', 'B', 'EM', 'I', 'U', 'SPAN',
  'UL', 'OL', 'LI',
  'TABLE', 'COLGROUP', 'COL', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD',
]);
const DROP_WITH_CONTENT = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'SVG',
]);

export function sanitizePastedHtml(html, docImpl = globalThis.document) {
  if (!html || typeof html !== 'string' || !docImpl?.implementation) return '';
  // Strip Word conditional comments / XML processing instructions early.
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  const parsed = docImpl.createElement('template');
  parsed.innerHTML = cleaned;
  const walk = (node) => {
    if (node.nodeType === 3) {
      const text = node.textContent.replace(/[\uFEFF\uFFFC]/g, '');
      return docImpl.createTextNode(text);
    }
    if (node.nodeType !== 1) return null;
    const tag = node.tagName.toUpperCase();
    if (DROP_WITH_CONTENT.has(tag)) return null;
    if (tag.includes(':')) {
      // Drop Office XML namespace tags like o:p while preserving plain text children.
      const frag = docImpl.createDocumentFragment();
      for (const child of node.childNodes) {
        const safe = walk(child);
        if (safe) frag.append(safe);
      }
      return frag;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      const frag = docImpl.createDocumentFragment();
      for (const child of node.childNodes) {
        const safe = walk(child);
        if (safe) frag.append(safe);
      }
      return frag;
    }
    const targetTag = tag === 'DIV' ? 'P' : tag === 'B' ? 'STRONG' : tag === 'I' ? 'EM' : tag;
    const out = docImpl.createElement(targetTag === 'H3' || targetTag === 'H4' ? 'h2' : targetTag.toLowerCase());
    // Never carry over arbitrary attributes, classes, event handlers, or data-field-id.
    if (tag === 'TD' || tag === 'TH') {
      const colspan = Number(node.getAttribute('colspan'));
      const rowspan = Number(node.getAttribute('rowspan'));
      if (Number.isInteger(colspan) && colspan > 1 && colspan <= 12) out.setAttribute('colspan', String(colspan));
      if (Number.isInteger(rowspan) && rowspan > 1 && rowspan <= 12) out.setAttribute('rowspan', String(rowspan));
      const colwidth = node.getAttribute('colwidth');
      if (colwidth && /^\d+(?:,\d+)*$/.test(colwidth) && colwidth.split(',').length <= 12) out.setAttribute('colwidth', colwidth);
    }
    if (tag === 'COL') {
      const style = (node.getAttribute('style') || '').replace(/;\s*$/, '').trim();
      const width = /^(width|min-width)\s*:\s*(\d+(?:\.\d+)?)px$/i.exec(style);
      if (width) out.style[width[1].toLowerCase()] = `${width[2]}px`;
    }
    for (const child of node.childNodes) {
      const safe = walk(child);
      if (safe) out.append(safe);
    }
    return out;
  };
  const container = docImpl.createElement('div');
  for (const child of parsed.content.childNodes) {
    const safe = walk(child);
    if (safe) container.append(safe);
  }
  const sliceNode = parsed.content.firstElementChild, sliceValue = sliceNode?.getAttribute?.('data-pm-slice') || '';
  const sliceMatch = /^(\d+) (\d+)(?: -(\d+))? (.*)$/.exec(sliceValue);
  if (sliceMatch) {
    try { JSON.parse(sliceMatch[4]); container.firstElementChild?.setAttribute('data-pm-slice', sliceValue); } catch {}
  }
  return container.innerHTML;
}

export function parseSanitizedHtmlSlice(html, schema) {
  const safeHtml = sanitizePastedHtml(html);
  if (!safeHtml) return null;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = safeHtml;
  const parser = PMDOMParser.fromSchema(schema);
  return parser.parseSlice(wrapper);
}

// Clear inline formatting marks (bold, italic, underline, custom font size)
// while preserving visible text and structured clinical field associations.
export function clearInlineFormatting(editor) {
  if (!editor) return false;
  const { from, to, empty } = editor.state.selection;
  const inlineMarks = ['bold', 'italic', 'underline', 'textStyle'];
  const tr = closeHistory(editor.state.tr);
  if (empty) {
    tr.setStoredMarks(editor.state.storedMarks ?? editor.state.selection.$from.marks());
    for (const name of inlineMarks) {
      const type = editor.schema.marks[name];
      if (type) tr.removeStoredMark(type);
    }
    editor.view.dispatch(tr);
    editor.view.focus();
    return true;
  }
  for (const name of inlineMarks) {
    const type = editor.schema.marks[name];
    if (type) tr.removeMark(from, to, type);
  }
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

// Reset selected paragraphs/headings to default alignment, indentation,
// paragraph spacing, line spacing, and normal paragraph style.
export function resetParagraphFormatting(editor) {
  if (!editor) return false;
  const { from, to } = editor.state.selection;
  const tr = closeHistory(editor.state.tr);
  const paragraphType = editor.schema.nodes.paragraph;
  let changed = false;
  editor.state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      const nextAttrs = {
        ...node.attrs,
        textAlign: null,
        indent: 0,
        spacingBefore: null,
        spacingAfter: null,
        style: null,
      };
      // Convert heading back to paragraph while preserving non-formatting metadata.
      if (node.type.name === 'heading') {
        delete nextAttrs.level;
        tr.setNodeMarkup(tr.mapping.map(pos), paragraphType, nextAttrs, node.marks);
      } else {
        tr.setNodeMarkup(tr.mapping.map(pos), undefined, nextAttrs, node.marks);
      }
      changed = true;
      return false;
    }
  });
  if (changed) editor.view.dispatch(tr);
  editor.view.focus();
  return changed;
}

export function removeListFormatting(editor) {
  const lift=liftListItem(editor.schema.nodes.listItem);
  return editor.chain().focus().command(({tr})=>{
    closeHistory(tr);
    let depth=tr.selection.$from.depth;
    let changed=false;
    while(lift(createChainableState({state:editor.state,transaction:tr}),()=>{})){
      changed=true;
      if(tr.selection.$from.depth>=depth)break;
      depth=tr.selection.$from.depth;
    }
    return changed;
  }).run();
}

export function findProse(doc, query) {
  if (!query) return [];
  const matches=[];
  doc.descendants((block, pos)=>{
    if(block.attrs.hidden || block.type.name==='field') return false;
    if(!block.isTextblock)return;
    const runs=[];
    block.descendants((node, offset)=>{
      if(node.type.name==='field'||node.attrs.hidden)return false;
      if(!node.isText)return;
      const from=pos+1+offset,last=runs.at(-1);
      if(last&&last.from+last.text.length===from)last.text+=node.text;
      else runs.push({from,text:node.text});
    });
    for(const run of runs)for(let at=run.text.indexOf(query);at!==-1;at=run.text.indexOf(query,at+query.length)){
      const from=run.from+at;
      matches.push({from,to:from+query.length});
    }
    return false;
  });
  return matches;
}

// Intentionally detach a structured clinical field into ordinary editable text
// (preserves visible wording and supports Undo).
export function convertFieldToPlainText(editor, fieldEntry) {
  if (!editor || !fieldEntry) return false;
  const session = sessionOf(editor.state.doc);
  const id = fieldEntry.node.attrs.id;
  const rawVal = valueOf(session, id);
  const text = rawVal === 'OTHER' || rawVal === 'Other' ? '' : displayValue(session, id);
  if (!text) return false;
  const next = structuredClone(session);
  next.converted = [...new Set([...(next.converted || []), id])];
  const tr = patchSession(closeHistory(editor.state.tr).setMeta('sessionUpdate', true), next);
  const $pos = editor.state.doc.resolve(fieldEntry.pos + 1);
  for (let d = $pos.depth - 1; d > 0; d--) {
    const guards = $pos.node(d).attrs?.guard || [];
    if (guards.includes(id)) {
      tr.setNodeMarkup($pos.before(d), undefined, {
        ...$pos.node(d).attrs,
        guard: guards.filter((key) => key !== id),
      });
    }
  }
  const marks = fieldEntry.node.firstChild?.marks || [];
  tr.replaceWith(fieldEntry.pos, fieldEntry.pos + fieldEntry.node.nodeSize, editor.schema.text(text, marks));
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

// Intentionally detach a structured clinical section/module into ordinary editable blocks
// (flattens its fields to plain text while preserving wording and supporting Undo).
export function convertSectionToPlainText(editor, sectionEntry) {
  if (!editor || !sectionEntry) return false;
  const session = sessionOf(editor.state.doc);
  const sectionId = sectionEntry.node.attrs.id;
  const next = structuredClone(session);
  const convertedIds = new Set(next.converted || []);
  const schema = editor.schema;
  const convertNode = (node) => {
    if (node.type.name === 'insertionPoint'||!printableNode(node.toJSON(),session)) return null;
    if (node.type.name === 'field') {
      const id = node.attrs.id;
      const val = valueOf(session, id);
      const txt = val === 'OTHER' || val === 'Other' || !printableField(id,session) ? '' : displayValue(session, id);
      convertedIds.add(id);
      if(!txt)return null;
      return txt.split('\n').flatMap((line,i)=>[...(i?[schema.nodes.hardBreak.create()]:[]),...(line?[schema.text(line,node.firstChild?.marks||[])]:[])]);
    }
    if (node.type.name === 'phrase') {
      const children = [];
      node.forEach((child) => {
        const res = convertNode(child);
        if (Array.isArray(res)) children.push(...res);
        else if (res) children.push(res);
      });
      return children;
    }
    if (node.isText) {
      // Strip templateText mark so wording becomes independent ordinary prose.
      const mark=node.marks.find(m=>m.type.name==='templateText');
      const text=mark?templateProse(node.text,mark.attrs,session):node.text;
      return text?schema.text(text,node.marks.filter(m=>m!==mark)):null;
    }
    if(node.type.name==='localizedSuffix'){
      const text=node.attrs[session.language];
      return text?schema.text(text):null;
    }
    if (node.isLeaf) return node;
    const children = [];
    node.forEach((child) => {
      const res = convertNode(child);
      if (Array.isArray(res)) children.push(...res);
      else if (res) children.push(res);
    });
    const nextAttrs = { ...node.attrs };
    if ('guard' in nextAttrs) nextAttrs.guard = [];
    if ('condition' in nextAttrs) nextAttrs.condition = null;
    if ('printCondition' in nextAttrs) nextAttrs.printCondition = null;
    if(['clinicalSection','clinicalGroup'].includes(node.type.name))return children;
    const fragment=Fragment.fromArray(children);
    if(node.type.name==='medicationRow'&&fragment.size){
      return schema.nodes.bulletList.create(null,schema.nodes.listItem.create(null,fragment));
    }
    return node.type.validContent(fragment)?node.type.create(nextAttrs,fragment,node.marks):null;
  };
  const blocks = [];
  sectionEntry.node.forEach((child) => {
    const res = convertNode(child);
    if (Array.isArray(res)) blocks.push(...res);
    else if (res) blocks.push(res);
  });
  if(!blocks.length)return false;
  next.converted = [...convertedIds];
  delete next.archives[sectionId];
  const tr = patchSession(closeHistory(editor.state.tr).setMeta('sessionUpdate', true), next);
  tr.replaceWith(sectionEntry.pos, sectionEntry.pos + sectionEntry.node.nodeSize, Fragment.fromArray(blocks));
  if (blocks.length) {
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(sectionEntry.pos + 1, tr.doc.content.size))));
  }
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

// Paste plain text explicitly (Ctrl/Cmd+Shift+V or menu command).
export async function pasteAsPlainText(editor) {
  if (!editor) return false;
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return false;
  }
  if (!text) return false;
  return insertPlainText(editor, text);
}

export function insertPlainText(editor, text) {
  const cleaned = String(text || '').replace(/[\u200B\uFEFF\uFFFC]/g, '');
  const { $from, from, to } = editor.state.selection;
  let inField = false;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'field') { inField = true; break; }
  }
  if (inField) {
    const parts = cleaned.split(/\r?\n/).flatMap((line, i) => [
      ...(i ? [editor.schema.nodes.hardBreak.create()] : []),
      ...(line ? [editor.schema.text(line)] : []),
    ]);
    editor.view.dispatch(editor.state.tr.replaceWith(from, to, Fragment.fromArray(parts)));
    return true;
  }
  const lines = cleaned.split(/\r?\n/);
  if (lines.length === 1) {
    editor.view.dispatch(editor.state.tr.insertText(lines[0], from, to));
    return true;
  }
  const content = lines.map((line) => ({
    type: 'paragraph',
    content: line ? [{ type: 'text', text: line }] : [],
  }));
  editor.commands.insertContent(content);
  return true;
}
