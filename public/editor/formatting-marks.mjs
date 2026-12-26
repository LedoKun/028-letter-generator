import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const formattingMarksKey = new PluginKey('formattingMarks');

function buildDecorations(doc) {
  const decorations = [];
  const widget = (pos, symbol, side) => {
    decorations.push(Decoration.widget(pos, view => {
      const marker = view.dom.ownerDocument.createElement('span');
      marker.className = 'fm-mark';
      marker.dataset.symbol = symbol;
      marker.setAttribute('aria-hidden', 'true');
      marker.contentEditable = 'false';
      return marker;
    }, { side, key: `format-${symbol}-${pos}` }));
  };
  doc.descendants((node, pos) => {
    if (node.type.name === 'sessionData' || node.attrs.hidden) return false;
    let className;
    if (node.type.name === 'field') className = 'fm-field';
    if (node.type.name === 'clinicalSection') className = 'fm-block';
    if (node.type.name === 'pageBreak') className = 'fm-page-break';
    if (node.type.name === 'listItem' || node.attrs.indent > 0) className = 'fm-indented';
    if (className) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: className }));
    if (node.isTextblock) widget(pos + node.nodeSize - 1, '¶', 1);
    if (node.type.name === 'hardBreak') widget(pos, '↵', -1);
    if (node.isText) {
      for (const { index, 0: char } of node.text.matchAll(/[ \t\u00a0]/g)) {
        decorations.push(Decoration.inline(pos + index, pos + index + 1, {
          class: 'fm-space', 'data-symbol': char === '\t' ? '→' : char === ' ' ? '·' : '°',
        }));
      }
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const FormattingMarks = Extension.create({
  name: 'formattingMarks',
  addOptions() {
    return { initialVisible: false };
  },
  addProseMirrorPlugins() {
    const initialVisible = Boolean(this.options.initialVisible);
    return [new Plugin({
      key: formattingMarksKey,
      state: {
        init: (_, state) => ({
          visible: initialVisible,
          decos: initialVisible ? buildDecorations(state.doc) : DecorationSet.empty,
        }),
        apply(tr, value, _oldState, newState) {
          const meta = tr.getMeta(formattingMarksKey);
          if (meta && typeof meta.visible === 'boolean') {
            return {
              visible: meta.visible,
              decos: meta.visible ? buildDecorations(newState.doc) : DecorationSet.empty,
            };
          }
          if (!value.visible) return value;
          return tr.docChanged ? { visible: true, decos: buildDecorations(newState.doc) } : value;
        },
      },
      props: {
        decorations: (state) => {
          const pluginState = formattingMarksKey.getState(state);
          return pluginState?.visible ? pluginState.decos : DecorationSet.empty;
        },
      },
    })];
  },
});

export function isFormattingMarksVisible(editor) {
  return Boolean(editor && formattingMarksKey.getState(editor.state)?.visible);
}

export function toggleFormattingMarks(editor, nextVisible) {
  if (!editor) return false;
  const target = typeof nextVisible === 'boolean' ? nextVisible : !isFormattingMarksVisible(editor);
  editor.view.dispatch(
    editor.state.tr
      .setMeta(formattingMarksKey, { visible: target })
      .setMeta('addToHistory', false)
  );
  return target;
}
