import type { UpdateState } from '../shared/types.js';

export type NoteInlineSegment =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'code'; text: string };

export type ReleaseNoteBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list-item'; segments: NoteInlineSegment[] }
  | { kind: 'paragraph'; segments: NoteInlineSegment[] };

/** 判断启动自动检查完成后是否应当自动弹出更新窗口（已忽略或本会话已手动关闭的同一版本不重复打扰）。 */
export function shouldAutoShowUpdateDialog(
  state: Pick<UpdateState, 'hasUpdate' | 'ignored' | 'latestVersion' | 'phase'>,
  dismissedInSession: string | null,
): boolean {
  if (!state.hasUpdate || state.ignored || !state.latestVersion) return false;
  if (state.latestVersion === dismissedInSession) return false;
  return state.phase === 'available';
}

/** 格式化版本号展示（确保统一带 `v` 前缀）。 */
export function formatVersionTag(ver: string | null | undefined): string {
  const clean = (ver || '').trim().replace(/^[vV]+/, '');
  return clean ? `v${clean}` : '—';
}

/** 将 GitHub Release ISO 时间格式化为简洁本地日期（YYYY-MM-DD）。 */
export function formatReleaseDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
  return match ? match[1] : '';
}

/** 计算下载进度百分比（0~100 整数；总大小未知时返回 null）。 */
export function computeUpdatePercent(downloaded: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  const pct = Math.round((Math.max(0, downloaded) / total) * 100);
  return Math.max(0, Math.min(100, pct));
}

/** 将单行 Markdown 拆分为纯文本 / 粗体 / 行内代码片段（严禁拼装 HTML，彻底杜绝 XSS）。 */
export function parseInlineSegments(line: string): NoteInlineSegment[] {
  const out: NoteInlineSegment[] = [];
  const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) {
      out.push({ kind: 'text', text: line.slice(last, m.index) });
    }
    const token = m[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      out.push({ kind: 'code', text: token.slice(1, -1) });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      out.push({ kind: 'bold', text: token.slice(2, -2) });
    }
    last = m.index + token.length;
  }
  if (last < line.length) {
    out.push({ kind: 'text', text: line.slice(last) });
  }
  return out.length ? out : [{ kind: 'text', text: line }];
}

/** 将 Release Notes Markdown 安全拆分为标题、列表项与段落块，交由 DOM textContent 渲染。 */
export function parseReleaseNotesBlocks(markdown: string): ReleaseNoteBlock[] {
  const text = (markdown || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  const blocks: ReleaseNoteBlock[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2].trim() });
      continue;
    }
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    if (bullet) {
      blocks.push({ kind: 'list-item', segments: parseInlineSegments(bullet[1].trim()) });
      continue;
    }
    blocks.push({ kind: 'paragraph', segments: parseInlineSegments(line) });
  }
  return blocks;
}
