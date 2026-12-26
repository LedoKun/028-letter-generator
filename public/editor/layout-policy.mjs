export const SHORT_MODULE_MAX_PAGE_FRACTION = 0.35;

const typeOf = node => typeof node?.type === 'string' ? node.type : node?.type?.name;
const attrsOf = node => node?.attrs || {};
const childrenOf = node => {
 const content = node?.content;
 if (!content) return [];
 return Array.isArray(content) ? content : Array.isArray(content.content) ? content.content : [];
};
const hidden = node => !!attrsOf(node).hidden;
const pageBreak = node => typeOf(node) === 'pageBreak';
const list = node => ['bulletList', 'orderedList'].includes(typeOf(node));
const emptyPlaceholder = node => typeOf(node) === 'paragraph' && attrsOf(node).prosePlaceholder && !attrsOf(node).writingSpace && !childrenOf(node).length;
const ignorable = node => !node || hidden(node) || ['insertionPoint', 'sessionData'].includes(typeOf(node)) || emptyPlaceholder(node) || typeOf(node) === 'paragraph' && !attrsOf(node).role && !childrenOf(node).length;

export function isClinicalHeading(node) {
 const type = typeOf(node);
 return type === 'heading' || type === 'paragraph' && attrsOf(node).role === 'sectionLabel';
}

function containsPageBreak(node) {
 if (pageBreak(node)) return true;
 return childrenOf(node).some(containsPageBreak);
}

function leadingPageBreak(node) {
 for (const child of childrenOf(node)) {
  if (pageBreak(child)) return true;
  if (ignorable(child)) continue;
  return false;
 }
 return false;
}

export function clinicalSectionParts(section) {
 let heading = null, detail = null, explicitBreakBetween = false;
 const children = childrenOf(section);
 for (const child of children) {
  if (!heading) {
   if (ignorable(child) || pageBreak(child)) continue;
   if (!isClinicalHeading(child)) break;
   heading = child;
   continue;
  }
  if (pageBreak(child)) { explicitBreakBetween = true; continue; }
  if (ignorable(child)) continue;
  if (list(child)) {
   const item = childrenOf(child).find(child => !hidden(child) && !ignorable(child));
   if (item) {
    detail = item;
    if (leadingPageBreak(item)) explicitBreakBetween = true;
    break;
   }
   continue;
  }
  detail = child;
  if (leadingPageBreak(detail)) explicitBreakBetween = true;
  break;
 }
 return { heading, detail, explicitBreakBetween, containsManualPageBreak: containsPageBreak(section) };
}

export function shouldMoveShortModule({ moduleHeight, remainingHeight, pageBodyHeight, containsManualPageBreak, tolerance = 0 }) {
 if (containsManualPageBreak) return false;
 if (moduleHeight <= 0) return false;
 if (moduleHeight > pageBodyHeight * SHORT_MODULE_MAX_PAGE_FRACTION) return false;
 return moduleHeight > remainingHeight + tolerance && moduleHeight <= pageBodyHeight;
}

export function shouldMoveClinicalHeading({ headingHeight, firstDetailHeight, remainingHeight, pageBodyHeight, hasFirstDetail, explicitBreakBetween, tolerance = 0 }) {
 if (!hasFirstDetail) return false;
 if (explicitBreakBetween) return false;
 const requiredHeight = headingHeight + firstDetailHeight;
 if (requiredHeight > pageBodyHeight) return false;
 return requiredHeight > remainingHeight + tolerance;
}
