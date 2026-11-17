import type { RichNode, Workspace } from './model.ts';
import { nodeSize } from './search.ts';

export const MANUSCRIPT_INDENT = '\u3000\u3000';
export interface IndentEdit { from: number; to: number; text: string }
const horizontalSpace = /^[\t \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]*/u;

/** Exactly two CJK character widths, independent of platform/font size. Only
 * paragraph prefixes are changed; headings, code, internal spaces and marks stay. */
export function normalizeManuscript(source: RichNode, nonEmptyOnly = false): { doc: RichNode; edits: IndentEdit[] } {
  const edits: IndentEdit[] = [];
  const visit = (node: RichNode, before: number): RichNode => {
    if (node.type === 'paragraph') {
      const children = node.content ?? [];
      // Existing blank paragraphs must remain blank (including a just-emptied chapter).
      if (nonEmptyOnly && !children.some(child => child.type === 'text' && child.text?.trim())) return node;
      let prefix = '';
      for (const child of children) {
        if (child.type !== 'text') break;
        const part = (child.text ?? '').match(horizontalSpace)![0];
        prefix += part;
        if (part.length < (child.text?.length ?? 0)) break;
      }
      if (prefix === MANUSCRIPT_INDENT) return node;
      edits.push({ from: before + 1, to: before + 1 + prefix.length, text: MANUSCRIPT_INDENT });
      let skip = prefix.length;
      const content = children.flatMap((child) => {
        if (!skip || child.type !== 'text') return [child];
        const consumed = Math.min(skip, child.text!.length); skip -= consumed;
        return consumed === child.text!.length ? [] : [{ ...child, text: child.text!.slice(consumed) }];
      });
      const first = content[0];
      const marks = first?.marks?.filter(mark => mark.type !== 'annotation');
      const indent: RichNode = { type: 'text', text: MANUSCRIPT_INDENT, ...(marks?.length ? { marks } : {}) };
      if (first?.type === 'text' && JSON.stringify(first.marks ?? []) === JSON.stringify(marks ?? [])) {
        content[0] = { ...first, text: MANUSCRIPT_INDENT + first.text };
      } else content.unshift(indent);
      return { ...node, content };
    }
    if (!node.content) return node;
    let position = node.type === 'doc' ? 0 : before + 1;
    const content = node.content.map(child => { const next = visit(child, position); position += nodeSize(child); return next; });
    return content.every((child, i) => child === node.content![i]) ? node : { ...node, content };
  };
  return { doc: visit(source, 0), edits };
}

export function mapIndentedPosition(position: number, edits: IndentEdit[]): number {
  let shift = 0;
  for (const edit of edits) {
    if (position < edit.from) break;
    if (position <= edit.to) return edit.from + shift + edit.text.length;
    shift += edit.text.length - (edit.to - edit.from);
  }
  return position + shift;
}

export function indentationSteps(edits: IndentEdit[]) {
  return [...edits].reverse().map(edit => ({ stepType: 'replace', from: edit.from, to: edit.to,
    slice: { content: [{ type: 'text', text: edit.text }], openStart: 0, openEnd: 0 } }));
}

/** Initial legacy migration only: place the old caret after its newly inserted
 * default prefix. Never apply this to an already editable chapter or live input. */
export function manuscriptCaret(doc: RichNode, position: number): number {
  let result = position;
  const visit = (node: RichNode, before: number) => {
    if (node.type === 'paragraph' && position >= before + 1 && position < before + 3) result = before + 3;
    let offset = node.type === 'doc' ? 0 : before + 1;
    for (const child of node.content ?? []) { visit(child, offset); offset += nodeSize(child); }
  };
  visit(doc, 0);
  return result;
}

/** Normalize live manuscripts, never rewrite the user's historical snapshots. */
export function normalizeWorkspaceManuscripts(workspace: Workspace): Workspace {
  let position = workspace.position;
  const repairExisting = workspace.manuscriptIndentRepair !== 1;
  const books = workspace.books.map(book => ({ ...book, chapters: book.chapters.map(chapter => {
    if (chapter.editableIndent && !repairExisting) return chapter;
    const result = normalizeManuscript(chapter.doc, !!chapter.editableIndent);
    if (position.bookId === book.id && position.chapterId === chapter.id && position.section === 'writing') {
      position = { ...position, anchor: mapIndentedPosition(position.anchor, result.edits), head: mapIndentedPosition(position.head, result.edits) };
      if (!chapter.editableIndent && position.anchor === position.head) position = { ...position, anchor: manuscriptCaret(result.doc, position.anchor), head: manuscriptCaret(result.doc, position.head) };
    }
    return { ...chapter, doc: result.doc, editableIndent: true };
  }) }));
  return { ...workspace, manuscriptIndentRepair: 1, books, position };
}

/** Only newly inserted paragraphs receive a default. Existing prefixes, including
 * a deliberately empty one, survive typing, backspace, joining and history. */
export function newParagraphIndentation(before: RichNode, after: RichNode, origin: string): IndentEdit[] {
  if (origin === 'history') return [];
  const paragraphs = (doc: RichNode) => {
    const result: { node: RichNode; from: number }[] = [];
    const visit = (node: RichNode, pos: number) => {
      if (node.type === 'paragraph') result.push({ node, from: pos + 1 });
      let offset = node.type === 'doc' ? 0 : pos + 1;
      for (const child of node.content ?? []) { visit(child, offset); offset += nodeSize(child); }
    };
    visit(doc, 0); return result;
  };
  const old = paragraphs(before), next = paragraphs(after);
  if (origin !== 'paste' && next.length <= old.length) return [];
  const same = (a: RichNode, b: RichNode) => JSON.stringify(a) === JSON.stringify(b);
  let first = 0, suffix = 0;
  while (first < old.length && first < next.length && same(old[first]!.node, next[first]!.node)) first++;
  while (suffix < old.length - first && suffix < next.length - first && same(old[old.length - 1 - suffix]!.node, next[next.length - 1 - suffix]!.node)) suffix++;
  // A split keeps the existing first half; only the new blocks get defaults.
  const start = origin === 'paste' || first + suffix === old.length ? first : first + 1;
  const positions = new Set(next.slice(start, next.length - suffix).map(p => p.from));
  return normalizeManuscript(after).edits.filter(edit => positions.has(edit.from));
}
