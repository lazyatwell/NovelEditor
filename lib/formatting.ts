import type { RichNode } from './model.ts';
import { nodeSize } from './search.ts';

// A view-only attribute on underline lets NSH apply one combined decoration
// value to overlapping marks. It is stripped before saving or exporting.
export const STRIKE_ATTRIBUTE = 'novelStrike';

export function decorationSteps(doc: RichNode) {
  const steps: { stepType: 'addMark'; from: number; to: number; mark: { type: string; attrs: Record<string, unknown> } }[] = [];
  const visit = (node: RichNode, position: number) => {
    if (node.type === 'text') {
      const underline = node.marks?.find((mark) => mark.type === 'underline');
      const strike = node.marks?.some((mark) => mark.type === 'strike') ?? false;
      if (underline && !!underline.attrs?.[STRIKE_ATTRIBUTE] !== strike) {
        steps.push({ stepType: 'addMark', from: position, to: position + (node.text?.length ?? 0),
          mark: { type: 'underline', attrs: { ...underline.attrs, [STRIKE_ATTRIBUTE]: strike } } });
      }
      return;
    }
    let offset = position + (node.type === 'doc' ? 0 : 1);
    for (const child of node.content ?? []) { visit(child, offset); offset += nodeSize(child); }
  };
  visit(doc, 0);
  return steps;
}

export function documentForStorage(doc: RichNode): RichNode {
  const result = { ...doc };
  if (doc.content) result.content = doc.content.map(documentForStorage);
  if (doc.marks) result.marks = doc.marks.map((mark) => {
    if (mark.type !== 'underline' || !mark.attrs || !(STRIKE_ATTRIBUTE in mark.attrs)) return mark;
    const attrs = { ...mark.attrs };
    delete attrs[STRIKE_ATTRIBUTE];
    return Object.keys(attrs).length ? { ...mark, attrs } : { type: mark.type };
  });
  return result;
}
