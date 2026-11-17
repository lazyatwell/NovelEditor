import { chapterLabel, manuscript, sections } from './model.ts';
import type { Book, RichNode, Section, Snapshot } from './model.ts';

export const escapeHTML = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const color = (value: unknown) => typeof value === 'string' && /^(#[0-9a-f]{3,8}|[a-z]{1,20})$/i.test(value) ? value : '';
export function nodeHTML(node: RichNode, includeComments = true): string {
  if (node.type === 'text') {
    let html = escapeHTML(node.text);
    for (const mark of node.marks ?? []) {
      const tag = ({ bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code', subscript: 'sub', superscript: 'sup' } as Record<string, string>)[mark.type];
      if (tag) html = `<${tag}>${html}</${tag}>`;
      if (mark.type === 'link' && /^(https?:|mailto:)/i.test(String(mark.attrs?.href))) html = `<a href="${escapeHTML(mark.attrs?.href)}">${html}</a>`;
      if (mark.type === 'highlight') html = `<mark style="background-color:${color(mark.attrs?.color) || '#fef08a'}">${html}</mark>`;
      if (mark.type === 'annotation' && includeComments) html = `<mark data-comment="${escapeHTML(mark.attrs?.id)}">${html}</mark>`;
      if (mark.type === 'textStyle') {
        const styles: string[] = [];
        if (color(mark.attrs?.color)) styles.push(`color:${color(mark.attrs?.color)}`);
        const size = String(mark.attrs?.fontSize ?? '');
        if (/^\d{1,3}(px|pt)?$/.test(size)) styles.push(`font-size:${/^\d+$/.test(size) ? size + 'px' : size}`);
        const family = String(mark.attrs?.fontFamily ?? '');
        if (/^[\p{L}\p{N}\s,\-]+$/u.test(family)) styles.push(`font-family:${family}`);
        html = `<span style="${escapeHTML(styles.join(';'))}">${html}</span>`;
      }
    }
    return html;
  }
  const content = (node.content ?? []).map((child) => nodeHTML(child, includeComments)).join('');
  const align = String(node.attrs?.textAlign ?? '');
  const style = /^(left|center|right|justify)$/.test(align) ? ` style="text-align:${align}"` : '';
  switch (node.type) {
    case 'doc': return content;
    case 'paragraph': return `<p${style}>${content || '<br>'}</p>`;
    case 'heading': return `<h${Math.min(6, Math.max(1, Number(node.attrs?.level) || 1))}${style}>${content}</h${Math.min(6, Math.max(1, Number(node.attrs?.level) || 1))}>`;
    case 'blockquote': return `<blockquote>${content}</blockquote>`;
    case 'bulletList': case 'taskList': return `<ul>${content}</ul>`;
    case 'orderedList': return `<ol start="${Math.max(1, Number(node.attrs?.start) || 1)}">${content}</ol>`;
    case 'listItem': return `<li>${content}</li>`;
    case 'taskItem': return `<li>${node.attrs?.checked ? '☑' : '☐'} ${content}</li>`;
    case 'hardBreak': return '<br>';
    case 'horizontalRule': return '<hr>';
    case 'codeBlock': return `<pre><code>${content}</code></pre>`;
    default: throw new Error(`导出暂不支持节点：${node.type}`);
  }
}
export function exportHTML(book: Book, section: Section, includeComments: boolean, history?: Snapshot): string {
  const chapters = history?.chapters ?? book.chapters;
  const title = `${book.title} · ${history?.label ?? sections.find((s) => s.id === section)!.label}`;
  let body = section === 'characters'
    ? book.characters.map((character) => `<h1>${escapeHTML(character.name)}</h1>${nodeHTML(character.doc, includeComments)}`).join('')
    : section === 'ideas' ? book.ideas.map((idea) => `<h1>${escapeHTML(idea.title)}</h1>${nodeHTML(idea.doc, includeComments)}`).join('')
    : nodeHTML(section === 'writing' ? manuscript({ chapters }) : book[section], includeComments);
  if (includeComments && section === 'writing') {
    const comments = chapters.flatMap((chapter) => chapter.comments.map((comment) => `<li><strong>${escapeHTML(chapterLabel({ chapters }, chapter))}</strong><blockquote>${escapeHTML(comment.quote)}</blockquote><p>${escapeHTML(comment.text).replace(/\n/g, '<br>')}</p></li>`));
    if (comments.length) body += `<section class="annotations"><h2>正文批注</h2><ol>${comments.join('')}</ol></section>`;
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHTML(title)}</title><style>body{max-width:800px;margin:64px auto;padding:0 28px;font-family:"Noto Serif CJK SC","SimSun",serif;color:#202522;line-height:1.9}h1{margin-top:2.5em}p{white-space:pre-wrap}blockquote{border-left:3px solid #b7c9bf;padding-left:20px;color:#65736b}mark{background:#fff0b3}pre{white-space:pre-wrap}.annotations{border-top:1px solid #ccc;margin-top:48px}@media print{body{margin:0}h1{break-before:page}}</style></head><body><header><h1>${escapeHTML(book.title)}</h1><p>${escapeHTML(history?.label ?? '')}</p></header>${body}</body></html>`;
}
export function safeFilename(title: string): string { return title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 60) || 'novel'; }
