import { clone, id, plainText, snapshot, now, type Book, type RichNode } from './model.ts';
import { lastTextPosition, selectedDocument } from './selection.ts';
import { textRuns } from './search.ts';
import { recentHistory } from './history-retention.ts';
import { normalizeManuscript } from './indentation.ts';

export type ChapterDirection = 'previous' | 'next';

export function chapterSelectionEdges(doc: RichNode, anchor: number, head: number) {
  const from = Math.min(anchor, head), to = Math.max(anchor, head);
  const runs = textRuns(doc);
  const first = runs[0];
  // The default prefix is part of the first paragraph; selecting its first
  // visible character also counts as the chapter beginning.
  const start = first ? first.from + (first.text.match(/^[\t \u3000]*/u)?.[0].length ?? 0) : 1;
  return { previous: from <= start && to > start, next: from < to && to >= lastTextPosition(doc) };
}

/** Pure atomic book update. Source removal is computed by the editor schema. */
export function transferChapterSelection(book: Book, chapterId: string, direction: ChapterDirection,
  original: RichNode, remaining: RichNode, anchor: number, head: number): Book {
  const index = book.chapters.findIndex(c => c.id === chapterId);
  const targetIndex = index + (direction === 'previous' ? -1 : 1);
  if (index < 0 || targetIndex < 0 || targetIndex >= book.chapters.length) throw new Error('没有可移动到的相邻章节。');
  if (JSON.stringify(book.chapters[index]!.doc) !== JSON.stringify(original)) throw new Error('正文已变化，请重新选择。');
  if (!chapterSelectionEdges(original, anchor, head)[direction]) throw new Error('选区必须到达本章开头或末尾。');
  const selection = selectedDocument(original, anchor, head, true);
  if (!selection || !plainText(selection).trim()) throw new Error('请先选中正文文字。');
  // A selection starting at the first visible character or inside a paragraph
  // omits its original prefix. Its new target paragraphs need their own default.
  const excerpt = normalizeManuscript(selection, true).doc;
  const next = clone(book), source = next.chapters[index]!, target = next.chapters[targetIndex]!;
  next.snapshots.unshift(snapshot(book, `移动到${direction === 'previous' ? '上一章' : '下一章'}前的自动备份`));
  next.snapshots = recentHistory(next.snapshots);
  const commentIds = new Map<string, string>();
  const remapComments = (node: RichNode) => {
    node.marks = node.marks?.map(mark => {
      if (mark.type !== 'annotation' || typeof mark.attrs?.id !== 'string') return mark;
      const oldId = mark.attrs.id, comment = source.comments.find(c => c.id === oldId);
      if (!comment) return mark;
      if (!commentIds.has(oldId)) { const newId = id(); commentIds.set(oldId, newId); target.comments.push({ ...clone(comment), id: newId }); }
      return { ...mark, attrs: { ...mark.attrs, id: commentIds.get(oldId)! } };
    });
    node.content?.forEach(remapComments);
  };
  remapComments(excerpt);
  const targetBlocks = plainText(target.doc).trim() ? target.doc.content! : [];
  target.doc = { ...target.doc, content: direction === 'previous' ? [...targetBlocks, ...excerpt.content!] : [...excerpt.content!, ...targetBlocks] };
  source.doc = clone(remaining);
  source.editableIndent = target.editableIndent = true;
  next.updatedAt = now();
  return next;
}
