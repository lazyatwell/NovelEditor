import { clone, plainText, type RichNode } from './model.ts';
import { documentForStorage } from './formatting.ts';
import { textRuns, nodeSize } from './search.ts';

/** Copy a text range into a standalone rich document, keeping its block structure.
 * Annotation IDs belong to the source chapter and must not leak into notes. */
export function selectedDocument(doc: RichNode, anchor: number, head: number, keepAnnotations = false): RichNode | null {
  const from = Math.min(anchor, head), to = Math.max(anchor, head);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from === to || to > nodeSize(doc) - 2) return null;
  const cut = (node: RichNode, before: number): RichNode | null => {
    if (node.type !== 'doc' && (to <= before || from >= before + nodeSize(node))) return null;
    const result = clone(node);
    if (result.marks && !keepAnnotations) result.marks = result.marks.filter((mark) => mark.type !== 'annotation');
    if (node.type === 'text') {
      result.text = node.text!.slice(Math.max(0, from - before), Math.min(node.text!.length, to - before));
      return result.text ? result : null;
    }
    if (node.content) {
      let offset = node.type === 'doc' ? 0 : before + 1;
      result.content = [];
      for (const child of node.content) {
        const selected = cut(child, offset);
        if (selected) result.content.push(selected);
        offset += nodeSize(child);
      }
      if (['listItem', 'taskItem'].includes(node.type) && result.content[0]?.type !== 'paragraph') {
        result.content.unshift({ type: 'paragraph' });
      }
      if (!result.content.length && ['blockquote', 'bulletList', 'orderedList', 'taskList'].includes(node.type)) return null;
    }
    return result;
  };
  const result = cut(doc, 0);
  return result && plainText(result).length ? documentForStorage(result) : null;
}

/** End of the last text block, including an empty paragraph after a list. */
export function lastTextPosition(doc: RichNode): number {
  let end = 1;
  const visit = (node: RichNode, before: number) => {
    if (['paragraph', 'heading', 'codeBlock'].includes(node.type)) end = before + nodeSize(node) - 1;
    let position = node.type === 'doc' ? 0 : before + 1;
    for (const child of node.content ?? []) { visit(child, position); position += nodeSize(child); }
  };
  visit(doc, 0);
  return end;
}

/** A mobile long press selects a Chinese character, a word, or a symbol, across marks. */
export function textRangeAt(doc: RichNode, position: number): { anchor: number; head: number } | null {
  const runs = textRuns(doc);
  const run = runs.find((r) => position >= r.from && position <= r.from + r.text.length);
  if (!run?.text) return null;
  const characters = Array.from(run.text);
  let offset = 0;
  const spans = characters.map((text) => {
    const from = offset; offset += text.length;
    return { text, from, to: offset };
  });
  const at = Math.min(position - run.from, run.text.length - 1);
  let first = spans.findIndex((s) => at < s.to);
  if (/\s/u.test(spans[first]!.text)) {
    let next = first;
    while (next + 1 < spans.length && /\s/u.test(spans[next]!.text)) next++;
    if (/\s/u.test(spans[next]!.text)) {
      next = first;
      while (next > 0 && /\s/u.test(spans[next]!.text)) next--;
    }
    first = next;
  }
  let last = first;
  const isWord = (text: string) => /^[\p{L}\p{N}\p{M}_]$/u.test(text) && !/\p{Script=Han}/u.test(text);
  if (isWord(spans[first]!.text)) {
    while (first > 0 && isWord(spans[first - 1]!.text)) first--;
    while (last + 1 < spans.length && isWord(spans[last + 1]!.text)) last++;
  }
  return { anchor: run.from + spans[first]!.from, head: run.from + spans[last]!.to };
}

/** Dragging must not split a UTF-16 surrogate pair. The native hit test supplies valid block positions. */
export function textBoundary(doc: RichNode, position: number): number {
  return textBoundaryResolver(doc)(position);
}

/** Build once per document change, not once per pointer event. */
export function textBoundaryResolver(doc: RichNode): (position: number) => number {
  const runs = textRuns(doc);
  return (position) => {
    let low = 0, high = runs.length;
    while (low < high) { const mid = (low + high) >>> 1; if (runs[mid]!.from < position) low = mid + 1; else high = mid; }
    const run = runs[low - 1];
    if (!run || position >= run.from + run.text.length) return position;
    const offset = position - run.from;
    const before = run.text.charCodeAt(offset - 1), after = run.text.charCodeAt(offset);
    return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff ? position + 1 : position;
  };
}

/** Same Unicode letters/numbers as wordCount, indexed in editor UTF-16 positions.
 * Two binary searches keep long-selection updates independent of chapter size. */
export function selectionWordCounter(doc: RichNode): (anchor: number, head: number) => number {
  const starts: number[] = [], ends: number[] = [];
  for (const run of textRuns(doc)) {
    let position = run.from;
    for (const char of run.text) {
      if (/[\p{L}\p{N}]/u.test(char)) { starts.push(position); ends.push(position + char.length); }
      position += char.length;
    }
  }
  const lowerBound = (values: number[], target: number) => {
    let low = 0, high = values.length;
    while (low < high) { const mid = (low + high) >>> 1; if (values[mid]! < target) low = mid + 1; else high = mid; }
    return low;
  };
  return (anchor, head) => Math.max(0, lowerBound(ends, Math.max(anchor, head) + 1) - lowerBound(starts, Math.min(anchor, head)));
}
