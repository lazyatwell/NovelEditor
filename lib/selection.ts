import type { RichNode } from './model.ts';
import { textRuns, nodeSize } from './search.ts';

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
  const run = textRuns(doc).find((r) => position > r.from && position < r.from + r.text.length);
  if (!run) return position;
  const offset = position - run.from;
  const before = run.text.charCodeAt(offset - 1), after = run.text.charCodeAt(offset);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff ? position + 1 : position;
}
