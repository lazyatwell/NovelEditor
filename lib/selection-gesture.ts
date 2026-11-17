export interface SelectionPoint { x: number; y: number }
export interface SelectionRect extends SelectionPoint { width: number; height: number }
export type SelectionEdge = 'anchor' | 'head';

/** Per 40 ms tick: continues while the finger stays in the viewport edge. */
export function selectionScrollDelta(y: number, top: number, bottom: number): number {
  if (bottom <= top) return 0;
  const zone = Math.min(72, (bottom - top) / 3);
  if (y < top + zone) return -Math.min(24, Math.max(2, (top + zone - y) / 3));
  if (y > bottom - zone) return Math.min(24, Math.max(2, (y - bottom + zone) / 3));
  return 0;
}

/** Hit expanded handles first, then the actual highlighted line (not blank
 * space whose text hit-test merely clamps to the end of a selected paragraph). */
export function selectionEdgeAt(point: SelectionPoint, range: { anchor: number; head: number },
  anchor: SelectionRect | null, head: SelectionRect | null, hit: number | null, caret: SelectionRect | null): SelectionEdge | null {
  if (range.anchor === range.head) return null;
  const distance = (rect: SelectionRect | null) => rect ? Math.hypot(point.x - rect.x, point.y - (rect.y + rect.height + 10)) : Infinity;
  const a = distance(anchor), h = distance(head);
  if (Math.min(a, h) <= 32) return a <= h ? 'anchor' : 'head';
  if (hit === null || !caret || hit < Math.min(range.anchor, range.head) || hit > Math.max(range.anchor, range.head)) return null;
  if (point.y < caret.y - 12 || point.y > caret.y + caret.height + 12 || Math.abs(point.x - caret.x) > 24) return null;
  return Math.abs(hit - range.anchor) <= Math.abs(hit - range.head) ? 'anchor' : 'head';
}
