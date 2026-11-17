import type { RichNode } from './model.ts';
import { textRuns } from './search.ts';

type Point = { x: number; y: number };
type Rect = Point & { width: number; height: number };

/** Match the glyph under a tap, not a nearby caret or the blank end of a line. */
export function annotationAtPoint(doc: RichNode, position: number, point: Point, rectAt: (pos: number) => Rect | null): string | null {
  for (const run of textRuns(doc)) {
    for (const span of run.spans) {
      const id = span.marks.find((mark) => mark.type === 'annotation')?.attrs?.id;
      if (typeof id !== 'string' || position < span.from || position > span.to) continue;
      let start = span.from;
      for (const char of Array.from(run.text.slice(span.from - run.from, span.to - run.from))) {
        const end = start + char.length;
        if (position >= start && position <= end) {
          const a = rectAt(start), b = rectAt(end);
          if (a && b) {
            // A wrapped line's last glyph ends at the next line's caret.
            const right = Math.abs(b.y - a.y) < a.height / 2 ? b.x : a.x + a.height;
            if (point.x >= Math.min(a.x, right) && point.x <= Math.max(a.x, right)
              && point.y >= a.y && point.y <= a.y + a.height) return id;
          }
        }
        start = end;
      }
    }
  }
  return null;
}
