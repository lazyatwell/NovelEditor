import type { Mark, RichNode } from './model.ts';

export interface SearchMatch {
  from: number;
  to: number;
  text: string;
  marks: Mark[];
}
interface TextSpan { from: number; to: number; marks: Mark[] }
interface TextRun { from: number; text: string; spans: TextSpan[] }
const textBlocks = new Set(['paragraph', 'heading', 'codeBlock']);

/** ProseMirror positions count UTF-16 units and both boundaries of a non-leaf node. */
export function nodeSize(node: RichNode): number {
  if (node.type === 'text') return node.text?.length ?? 0;
  if (node.content || textBlocks.has(node.type)) {
    return 2 + (node.content ?? []).reduce((total, child) => total + nodeSize(child), 0);
  }
  return 1;
}

export function textRuns(doc: RichNode): TextRun[] {
  const runs: TextRun[] = [];
  const visit = (node: RichNode, before: number) => {
    if (textBlocks.has(node.type)) {
      let position = before + 1;
      let run: TextRun | undefined;
      for (const child of node.content ?? []) {
        const length = nodeSize(child);
        if (child.type === 'text') {
          if (!run) { run = { from: position, text: '', spans: [] }; runs.push(run); }
          run.text += child.text ?? '';
          run.spans.push({ from: position, to: position + length, marks: child.marks ?? [] });
        } else {
          // A hard break or inline atom is a boundary, never an invisible match join.
          run = undefined;
        }
        position += length;
      }
      return;
    }
    let position = node.type === 'doc' ? 0 : before + 1;
    for (const child of node.content ?? []) {
      visit(child, position);
      position += nodeSize(child);
    }
  };
  visit(doc, 0);
  return runs;
}

/** Literal, non-overlapping search within text blocks, including across formatting boundaries. */
export function findMatches(doc: RichNode, query: string, caseSensitive = false): SearchMatch[] {
  if (!query || /[\r\n]/.test(query)) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'gu' : 'giu');
  const matches: SearchMatch[] = [];
  for (const run of textRuns(doc)) {
    pattern.lastIndex = 0;
    let hit: RegExpExecArray | null;
    while ((hit = pattern.exec(run.text)) !== null) {
      const from = run.from + hit.index;
      const to = from + hit[0].length;
      const spans = run.spans.filter((span) => span.from < to && span.to > from);
      // Replacement inherits the first character's formatting. Only annotations spanning the
      // entire match carry over, so an adjacent comment is never extended to unrelated text.
      const marks = (spans[0]?.marks ?? []).filter((mark) => mark.type !== 'annotation'
        || spans.every((span) => span.marks.some((other) => other.type === 'annotation' && other.attrs?.id === mark.attrs?.id)));
      matches.push({ from, to, text: hit[0], marks: JSON.parse(JSON.stringify(marks)) as Mark[] });
    }
  }
  return matches;
}

/** A single native transaction; descending offsets keep all original match positions valid. */
export function replacementSteps(matches: SearchMatch[], replacement: string) {
  if (/[\r\n]/.test(replacement)) throw new Error('替换内容暂不支持换行。');
  return [...matches].sort((a, b) => b.from - a.from).map((match) => ({
    stepType: 'replace',
    from: match.from,
    to: match.to,
    slice: {
      content: replacement ? [{ type: 'text', text: replacement, marks: match.marks }] : [],
      openStart: 0,
      openEnd: 0,
    },
  }));
}

export interface ReplacementRequest { query: string; replacement: string; caseSensitive: boolean }

/** The same literal/formatting rules as the editor transaction, for chapters
 * which are not mounted in an editor. Offsets always refer to the source tree. */
export function replaceInDocument(source: RichNode, request: ReplacementRequest): { doc: RichNode; count: number } {
  const matches = findMatches(source, request.query, request.caseSensitive);
  replacementSteps(matches, request.replacement); // Validate before changing any chapter.
  const visit = (node: RichNode, before: number): RichNode[] => {
    if (node.type === 'text') {
      const end = before + node.text!.length;
      const hits = matches.filter(match => match.from < end && match.to > before);
      if (!hits.length) return [node];
      let offset = 0;
      const result: RichNode[] = [];
      for (const hit of hits) {
        const start = Math.max(0, hit.from - before);
        if (start > offset) result.push({ ...node, text: node.text!.slice(offset, start) });
        if (hit.from >= before && request.replacement) result.push({ type: 'text', text: request.replacement,
          ...(hit.marks.length ? { marks: hit.marks } : {}) });
        offset = Math.min(node.text!.length, hit.to - before);
      }
      if (offset < node.text!.length) result.push({ ...node, text: node.text!.slice(offset) });
      return result;
    }
    if (!node.content) return [node];
    let position = node.type === 'doc' ? 0 : before + 1;
    return [{ ...node, content: node.content.flatMap(child => { const next = visit(child, position); position += nodeSize(child); return next; }) }];
  };
  return { doc: matches.length ? visit(source, 0)[0]! : source, count: matches.length };
}
