import { canonical } from './sync-model.ts';

interface Edit<T> {
  start: number;
  end: number;
  replacement: T[];
}

// Match whole paragraphs (including marks), never UTF-16 offsets in the rendered text.
// Find an increasing sequence of matching lines. Cap repeated-line matches so a
// manuscript full of blank lines cannot allocate a quadratic diff table.
function edits<T>(base: T[], next: T[]): Edit<T>[] {
  const a = base.map(canonical), b = next.map(canonical);
  let first = 0, end = a.length, limit = b.length;
  while (first < end && first < limit && a[first] === b[first]) first++;
  while (end > first && limit > first && a[end - 1] === b[limit - 1]) { end--; limit--; }

  const indices = new Map<string, number[]>();
  for (let i = first; i < limit; i++) {
    const matches = indices.get(b[i]);
    if (matches) matches.push(i);
    else indices.set(b[i], [i]);
  }
  interface Match { i: number; j: number; previous?: Match }
  const tails: Match[] = [];
  const repeats = new Map<string, number>();
  for (let i = first; i < end; i++) {
    const matches = indices.get(a[i]);
    if (!matches) continue;
    // Match very frequent lines (typically blank paragraphs) in occurrence order.
    const repeated = matches.length > 64;
    const from = repeated ? repeats.get(a[i]) ?? 0 : 0;
    if (repeated) repeats.set(a[i], from + 1);
    if (from >= matches.length) continue;
    for (let k = repeated ? from : matches.length - 1; k >= from; k--) {
      const j = matches[k];
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (tails[mid].j < j) lo = mid + 1;
        else hi = mid;
      }
      if (tails[lo]?.j !== j) tails[lo] = { i, j, previous: tails[lo - 1] };
    }
  }
  const result: Edit<T>[] = [];
  const gap = (start: number, from: number) => {
    if (start !== end || from !== limit) result.push({ start, end, replacement: next.slice(from, limit) });
  };
  for (let match: Match | undefined = tails[tails.length - 1]; match; match = match.previous) {
    gap(match.i + 1, match.j + 1);
    end = match.i;
    limit = match.j;
  }
  gap(first, first);
  return result.reverse();
}

function apply<T>(base: T[], start: number, end: number, changes: Edit<T>[]) {
  const result: T[] = [];
  for (const change of changes) {
    for (; start < change.start; start++) result.push(base[start]);
    for (const item of change.replacement) result.push(item);
    start = change.end;
  }
  for (; start < end; start++) result.push(base[start]);
  return result;
}

/** Merge independent edits automatically. Older drafts have no common ancestor,
 * so show every differing range between the two versions in that case. */
export function mergeLines<T>(
  base: T[] | undefined,
  local: T[],
  cloud: T[],
  choose: (local: T[], cloud: T[], start: number) => T[],
): T[] {
  if (!base) {
    const changes = edits(local, cloud).map(({ start, end, replacement }) => ({
      start, end, replacement: choose(local.slice(start, end), replacement, start),
    }));
    return apply(local, 0, local.length, changes);
  }
  const changes = [
    ...edits(base, local).map(edit => ({ ...edit, side: 'local' as const })),
    ...edits(base, cloud).map(edit => ({ ...edit, side: 'cloud' as const })),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Edit<T>[] = [];
  for (let i = 0; i < changes.length;) {
    const first = changes[i++];
    const start = first.start;
    let end = first.end;
    const group = { local: [] as Edit<T>[], cloud: [] as Edit<T>[] };
    group[first.side].push(first);
    // Touching ranges are independent, except for two insertions at the same gap.
    while (i < changes.length && (changes[i].start < end ||
      (start === end && changes[i].start === start && changes[i].end === end))) {
      const change = changes[i++];
      end = Math.max(end, change.end);
      group[change.side].push(change);
    }
    if (!group.local.length || !group.cloud.length) {
      // The other side may have inserted the same lines and also rewritten
      // their neighbour, which the diff represents as a single replacement.
      if (start === end) {
        const prev = changes[i - 2], next = changes[i], n = first.replacement.length;
        if ((prev?.end === start && prev.start < start && prev.side !== first.side &&
          canonical(prev.replacement.slice(-n)) === canonical(first.replacement)) ||
          (next?.start === start && next.end > start && next.side !== first.side &&
          canonical(next.replacement.slice(0, n)) === canonical(first.replacement))) continue;
      }
      merged.push(first);
      continue;
    }
    const left = apply(base, start, end, group.local);
    const right = apply(base, start, end, group.cloud);
    // The authors may share new paragraphs that did not exist in the base.
    const replacement = mergeLines(undefined, left, right, (a, b, offset) => choose(a, b, start + offset));
    merged.push({ start, end, replacement });
  }
  return apply(base, 0, base.length, merged);
}
