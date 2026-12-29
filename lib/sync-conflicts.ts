import type { Annotation, Book, Chapter, RichNode, Snapshot, Workspace } from './model.ts';
import { id, plainText, validateWorkspace } from './model.ts';
import { retainWorkspaceHistory } from './history-retention.ts';
import { canonical, safePosition } from './sync-model.ts';
import { mergeLines } from './conflict-diff.ts';

export type BlockChoice = 'local' | 'cloud' | 'both';
export interface ConflictBlock {
  title: string;
  local: string;
  cloud: string;
  keep: string;
}
type Choose = (block: ConflictBlock) => BlockChoice;
type Item = { id: string };
const equal = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);
const index = <T extends Item>(items: T[]) => new Map(items.map(item => [item.id, item]));
const unique = (ids: string[]) => [...new Set(ids)];
const lines = (nodes: RichNode[]) => nodes.map(n => plainText(n) || (n.type === 'horizontalRule' ? '分隔线' : '（空段）')).join('\n');
const chapterText = (ch: Chapter) => [ch.title, ch.note, plainText(ch.doc)].filter(Boolean).join('\n') || '空章节';
const historyText = (s: Snapshot) => [s.label, s.createdAt, ...s.chapters.map(chapterText)].join('\n');
const bookText = (b: Book) => [b.title, b.description, plainText(b.outline), ...b.chapters.map(chapterText),
  ...b.characters.map(c => c.name + '\n' + plainText(c.doc)), ...b.ideas.map(i => i.title + '\n' + plainText(i.doc))].filter(Boolean).join('\n');

const styles: Record<string, string> = {
  heading: '标题', blockquote: '引用', bulletList: '项目列表', orderedList: '编号列表',
  taskList: '任务列表', codeBlock: '代码块', bold: '粗体', italic: '斜体', underline: '下划线',
  strike: '删除线', code: '代码', link: '链接', highlight: '高亮', subscript: '下标',
  superscript: '上标', textStyle: '文字样式', annotation: '批注',
};
function formattedLines(nodes: RichNode[]) {
  function describe(n: RichNode): string {
    const name = styles[n.type] ?? '';
    const body = n.text ?? n.content?.map(describe).join('') ?? plainText(n);
    const marks = (n.marks ?? []).map(m => {
      const detail = m.type === 'annotation' ? '' : Object.values(m.attrs ?? {}).filter(Boolean).join(' ');
      return [styles[m.type], detail].filter(Boolean).join(' ');
    });
    const detail = [name, ...Object.values(n.attrs ?? {}), ...marks].filter(Boolean).join(' · ');
    return detail ? '【' + detail + '】' + body : body;
  }
  return nodes.map(describe).join('\n') || '（空段）';
}

function annotationIds(...docs: RichNode[]) {
  const ids = new Set<string>();
  function visit(node: RichNode) {
    for (const m of node.marks ?? [])
      if (m.type === 'annotation' && typeof m.attrs?.id === 'string') ids.add(m.attrs.id);
    node.content?.forEach(visit);
  }
  docs.forEach(visit);
  return ids;
}

function mergeWorkspace(
  base: Workspace | undefined, local: Workspace, cloud: Workspace, choose: Choose, forceLocal = false,
) {
  function pick<T>(title: string, left: T, right: T, show: (value: T) => string, both: () => T,
    keep = '先放本地内容，再放云端内容') {
    if (forceLocal) return left;
    const choice = choose({ title, local: show(left) || '（空）', cloud: show(right) || '（空）', keep });
    return choice === 'both' ? both() : choice === 'local' ? left : right;
  }

  function text(title: string, old: string | undefined, left: string, right: string, single = false) {
    if (left === right || right === old) return left;
    if (left === old) return right;
    if (forceLocal) return left;
    if (single) return pick(title, left, right, String, () => [left, right].filter(Boolean).join(' / '),
      '按本地、云端的顺序用斜线分隔');
    return mergeLines(old?.split('\n'), left.split('\n'), right.split('\n'), (a, b, start) =>
      pick(title + ' · 第 ' + (start + 1) + ' 行', a, b, v => v.join('\n') || '（无内容）', () => a.concat(b)),
    ).join('\n');
  }

  function doc(title: string, old: RichNode | undefined, left: RichNode, right: RichNode) {
    if (equal(left, right) || equal(right, old)) return left;
    if (equal(left, old)) return right;
    if (forceLocal) return left;
    const content = mergeLines(old?.content, left.content!, right.content!, (a, b, start) => {
      const formatOnly = lines(a) === lines(b);
      return pick(title + ' · 第 ' + (start + 1) + ' 段', a, b,
        v => formatOnly ? formattedLines(v) : lines(v) || '（此处无段落）', () => a.concat(b));
    });
    return { ...left, content: content.length ? content : [{ type: 'paragraph' }] };
  }

  // Resolve by stable IDs. Directory decisions only affect new entries and ordering.
  // An edit vs. deletion gets its own decision, including when the entire book was deleted.
  function collection<T extends Item>(
    title: string, old: T[] | undefined, left: T[], right: T[], describe: (item: T) => string,
    combine: (original: T | undefined, a: T, b: T, path: string) => T,
    label?: (item: T, position: number) => string,
  ) {
    const prior = index(old ?? []), a = index(left), b = index(right);
    const ids = unique([...a.keys(), ...b.keys()]);
    const entries = new Map<string, T>();
    const names = new Map<string, string>();
    const display = (item: T | undefined) => item ? describe(item) : '（已删除）';
    for (const [i, key] of ids.entries()) {
      const x = a.get(key), y = b.get(key), original = prior.get(key);
      const name = label?.((x ?? y)!, i + 1);
      if (name) names.set(key, name);
      const path = name ? title + ' · ' + name : title;
      if (!x || !y) {
        const survivor = (x ?? y)!;
        if (old && !original) entries.set(key, survivor);
        else if (!equal(original, survivor)) {
          const selected = pick(path, x, y, display, () => survivor, '保留未删除的内容');
          if (selected) entries.set(key, selected);
        }
      } else if (equal(x, y) || equal(y, original)) entries.set(key, x);
      else if (equal(x, original)) entries.set(key, y);
      else entries.set(key, combine(original, x, y, path));
    }
    if (!label) return [...entries.values()];
    const inOrder = (items: T[]) => items.map(item => item.id).filter(key =>
      (a.has(key) && b.has(key)) || (!!old && !prior.has(key)));
    const l = inOrder(left), r = inOrder(right), original = inOrder(old ?? []);
    const order = equal(l, r) || equal(r, original) ? l : equal(l, original) ? r :
      pick(title + ' · 排列顺序与新增条目', l, r, list => list.map(key => names.get(key)).join('\n'),
        () => unique(l.concat(r)), '按本地顺序保留，再追加云端独有条目');
    // An entry saved from deletion belongs next to its original neighbours.
    // Keep this independent of the directory choice so the block list stays stable.
    const selected = new Set(order), restored = new Map<string, string[]>();
    for (const items of [left, right]) {
      let after = '';
      for (const { id } of items) {
        if (selected.has(id)) after = id;
        else if (entries.has(id) && (prior.has(id) || !old)) {
          let group = restored.get(after);
          if (!group) restored.set(after, group = []);
          group.push(id);
        }
      }
    }
    return ['', ...order].flatMap(key => [key, ...(restored.get(key) ?? [])]).flatMap(key => entries.get(key) ?? []);
  }

  function chapter(old: Chapter | undefined, a: Chapter, b: Chapter, path: string): Chapter {
    if (forceLocal) return a;
    const merged = doc(path + ' · 正文', old?.doc, a.doc, b.doc);
    const comments = collection(path + ' · 批注', old?.comments, a.comments, b.comments,
      c => c.quote + '\n' + c.text, (prev, x, y, name): Annotation => ({
        ...x, quote: text(name + '原文', prev?.quote, x.quote, y.quote),
        text: text(name, prev?.text, x.text, y.text),
      }));
    const linked = annotationIds(a.doc, b.doc), kept = annotationIds(merged);
    return {
      ...a, doc: merged, comments: comments.filter(c => !linked.has(c.id) || kept.has(c.id)),
      editableIndent: a.editableIndent === old?.editableIndent ? b.editableIndent : a.editableIndent,
      title: text(path + ' · 章名', old?.title, a.title, b.title, true),
      note: text(path + ' · 备注', old?.note, a.note, b.note),
    };
  }
  function history<T extends Snapshot>(title: string, old: T[] | undefined, a: T[], b: T[]) {
    const extra: T[] = [];
    const records = collection(title, old, a, b, historyText, (_, x, y, path) =>
      pick(path, x, y, historyText, () => {
        extra.push({ ...y, id: id() });
        return x;
      }, '保留两条历史记录'));
    return records.concat(extra);
  }
  const books = collection('作品', base?.books, local.books, cloud.books, bookText, (prev, a, b, path) => {
    const counts = { ...b.ideaMoveCounts };
    for (const [key, count] of Object.entries(a.ideaMoveCounts)) counts[key] = Math.max(counts[key] ?? 0, count);
    return {
      ...a, ideaMoveCounts: counts,
      title: text(path + ' · 书名', prev?.title, a.title, b.title, true),
      description: text(path + ' · 简介', prev?.description, a.description, b.description),
      outline: doc(path + ' · 大纲', prev?.outline, a.outline, b.outline),
      chapters: collection(path, prev?.chapters, a.chapters, b.chapters, chapterText, chapter,
        (ch, i) => ('第' + i + '章 ' + ch.title).trim()),
      characters: collection(path + ' · 人设', prev?.characters, a.characters, b.characters,
        c => c.name + '\n' + plainText(c.doc), (p, x, y, name) => ({
          ...x, name: text(name + ' · 姓名', p?.name, x.name, y.name, true), doc: doc(name, p?.doc, x.doc, y.doc),
        }), c => c.name),
      ideas: collection(path + ' · 待定区', prev?.ideas, a.ideas, b.ideas,
        i => i.title + '\n' + plainText(i.doc), (p, x, y, name) => ({
          ...x, title: text(name + ' · 标题', p?.title, x.title, y.title, true), doc: doc(name, p?.doc, x.doc, y.doc),
        }), i => i.title),
      snapshots: history(path + ' · 历史记录', prev?.snapshots, a.snapshots, b.snapshots),
    };
  }, b => b.title || '未命名作品');
  const deletedBooks = history('已删除作品历史', base?.deletedBooks, local.deletedBooks, cloud.deletedBooks);
  return {
    ...local, books, deletedBooks, position: safePosition(books, local.position),
    theme: local.theme === base?.theme ? cloud.theme : local.theme,
    showComments: local.showComments === base?.showComments ? cloud.showComments : local.showComments,
  };
}

export function conflictPlan(base: Workspace | undefined, local: Workspace, cloud: Workspace) {
  const blocks: ConflictBlock[] = [];
  mergeWorkspace(base, local, cloud, block => { blocks.push(block); return 'local'; });
  return {
    blocks,
    finish(choices: (BlockChoice | undefined)[]) {
      if (choices.length !== blocks.length ||
        blocks.some((_, i) => !['local', 'cloud', 'both'].includes(choices[i] ?? '')))
        throw new Error('请先处理所有冲突块。');
      let i = 0;
      const result = mergeWorkspace(base, local, cloud, () => choices[i++]!);
      return validateWorkspace(retainWorkspaceHistory(result));
    },
  };
}

export function preferLocal(base: Workspace | undefined, local: Workspace, cloud: Workspace) {
  const result = base ? mergeWorkspace(base, local, cloud, () => 'local', true) : local;
  return validateWorkspace(retainWorkspaceHistory(result));
}
