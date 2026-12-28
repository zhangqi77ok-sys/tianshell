/** 广播和查找翻页的纯逻辑，方便在没有 DOM 的情况下核对。 */

export interface BroadcastTab {
  id: string;
  kind: 'ssh' | 'local';
  closed: boolean;
}

/** 打开广播时默认勾选仍连接的 SSH。本机终端和已断开的标签不勾。 */
export function seedBroadcastChecks(tabs: readonly BroadcastTab[]): string[] {
  return tabs.filter((tab) => !tab.closed && tab.kind === 'ssh').map((tab) => tab.id);
}

/**
 * 广播关闭时只把按键送给当前仍打开的终端。
 * 打开后，当前终端照常收到，另外只加勾选且仍打开的会话。
 */
export function broadcastRecipients(
  activeId: string | null,
  tabs: readonly BroadcastTab[],
  checked: readonly string[],
  enabled: boolean,
): string[] {
  const open = new Set(tabs.filter((tab) => !tab.closed).map((tab) => tab.id));
  const ids: string[] = [];
  if (activeId && open.has(activeId)) ids.push(activeId);
  if (!enabled) return ids;
  const seen = new Set(ids);
  for (const id of checked) {
    if (!open.has(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export type SessionOpenIntent = 'reuse' | 'another';

export interface OpenTabRef {
  id: string;
  hostId: string | null;
  closed: boolean;
}

export interface SessionOpenPlan {
  /** 已有仍连接的会话时切过去。再开一个时为空。 */
  focusId: string | null;
  /** 复用时先关掉同一主机上已断开的标签。再开一个时不关。 */
  disposeId: string | null;
  /** 这台主机已经有一次连接在进行。 */
  wait: boolean;
}

/**
 * reuse：有活会话就切过去，否则清掉已断开的标签再开。
 * another：保留现有标签，另外再开一条 SSH。
 */
export function planSessionOpen(
  hostId: string,
  tabs: readonly OpenTabRef[],
  pending: boolean,
  intent: SessionOpenIntent,
): SessionOpenPlan {
  if (pending) return { focusId: null, disposeId: null, wait: true };
  if (intent === 'another') return { focusId: null, disposeId: null, wait: false };
  const live = tabs.find((tab) => tab.hostId === hostId && !tab.closed);
  if (live) return { focusId: live.id, disposeId: null, wait: false };
  const stale = tabs.find((tab) => tab.hostId === hostId && tab.closed);
  return { focusId: null, disposeId: stale?.id ?? null, wait: false };
}

/** 同一主机有多条会话时，按打开顺序加上 · 1、· 2，避免标签都叫同一个别名。 */
export function tabLabels(tabs: readonly { id: string; alias: string; hostId: string | null }[]): Map<string, string> {
  const totals = new Map<string, number>();
  for (const tab of tabs) {
    if (!tab.hostId) continue;
    totals.set(tab.hostId, (totals.get(tab.hostId) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const tab of tabs) {
    const total = tab.hostId ? totals.get(tab.hostId) ?? 1 : 1;
    if (!tab.hostId || total <= 1) {
      labels.set(tab.id, tab.alias);
      continue;
    }
    const index = (seen.get(tab.hostId) ?? 0) + 1;
    seen.set(tab.hostId, index);
    labels.set(tab.id, `${tab.alias} · ${index}`);
  }
  return labels;
}

/**
 * 按键属于发出它的那个终端。
 * 这个终端已经断开时，结果是空的，不能再漏到其他被勾选的会话。
 */
export function keystrokeRecipients(
  sourceId: string,
  tabs: readonly BroadcastTab[],
  checked: readonly string[],
  enabled: boolean,
): string[] {
  const source = tabs.find((tab) => tab.id === sourceId);
  if (!source || source.closed) return [];
  return broadcastRecipients(sourceId, tabs, checked, enabled);
}

export type SessionOpenStep = 'focus' | 'reserve' | 'dispose' | 'connect';

/**
 * 真正要发起连接时，先占住这台主机的名额，再等待关闭旧标签。
 * 名额如果放在 await 之后，双击会在占位前再走进来一次。
 */
export function sessionOpenSteps(plan: SessionOpenPlan): SessionOpenStep[] {
  if (plan.wait) return [];
  if (plan.focusId) return ['focus'];
  const steps: SessionOpenStep[] = ['reserve'];
  if (plan.disposeId) steps.push('dispose');
  steps.push('connect');
  return steps;
}

/** 同一动作还在飞，就不要再接受一次点击。 */
export function claimSingleFlight(inFlight: boolean): boolean {
  return !inFlight;
}

/** 终端视图没显示，或槽位还藏着，量出来的格子不能信。 */
export function shouldMeasureTerminal(viewActive: boolean, slotHidden: boolean): boolean {
  return viewActive && !slotHidden;
}

/** 尺寸没变，或还没到能交给 PTY 的网格，就不要发 resize。 */
export function resizeIfChanged(
  previous: { cols: number; rows: number } | null,
  cols: number,
  rows: number,
): { cols: number; rows: number } | null {
  if (cols < 30 || rows < 6) return null;
  if (previous && previous.cols === cols && previous.rows === rows) return null;
  return { cols, rows };
}

export type EditorWrite = 'write' | 'busy' | 'disconnected' | 'idle';

/** 只写回打开编辑器时的那个仍连接会话。上一笔保存还没结束时不再叠一笔。 */
export function editorWriteGuard(
  editingSession: string | null,
  activeSession: string | null,
  inFlight: boolean,
): EditorWrite {
  if (!editingSession) return 'idle';
  if (inFlight) return 'busy';
  if (!activeSession || activeSession !== editingSession) return 'disconnected';
  return 'write';
}

/** 监控数字只画在仍连接、且正看着的那个会话上。 */
export function acceptLiveMetrics(sessionId: string, activeId: string | null, closed: boolean): boolean {
  return Boolean(activeId) && activeId === sessionId && !closed;
}

/** 后返回的历史或目录结果才算数。0 不是有效序号。 */
export function isCurrentGeneration(ticket: number, latest: number): boolean {
  return ticket > 0 && ticket === latest;
}

/** 空列表要分清「还没有命令」和「这次搜索没有匹配」。 */
export function historyEmptyText(query: string): string {
  const q = query.trim();
  if (!q) return '还没有命令历史。在终端里回车，或让 MCP 执行命令后会出现在这里。';
  return `没有匹配「${q}」的命令`;
}

/** 已经列出过历史时，刷新失败不能把那些命令换成一句说明。 */
export function historyAfterFailedRefresh(haveList: boolean): 'keep' | 'show-error' {
  return haveList ? 'keep' : 'show-error';
}

/** 清屏交给正在读键盘的 shell（和 Ctrl+L 一样），不在本地单独擦掉画面。 */
export function clearScreenInput(): string {
  return '\u000c';
}

export type QuickCommandShell = 'posix' | 'powershell';

/**
 * 快捷命令要单独成行。字节必须和 Rust `quick_command_input` 一致。
 *
 * Bash 的 Ctrl+U 只删光标左边，所以先 Ctrl+E 到行尾再 Ctrl+U。
 * 本机 PowerShell 默认是 PSReadLine 的 Windows 模式。powershell.exe 会把裸的 Ctrl+U 显示成 ^U，
 * Escape 和 Ctrl+A 也清不掉半行。Ctrl+Home 再 Ctrl+End 会删到开头和末尾，光标在中间也删得掉整行。
 * PowerShell 用 CR 提交。不发送 Ctrl+C。Emacs 模式不绑定这两键，这条序列以 Windows 默认模式为准。
 */
export function quickCommandInput(command: string, shell: QuickCommandShell = 'posix'): string {
  const text = command.replace(/[\r\n]+$/, '');
  if (!text.trim()) return '';
  if (shell === 'powershell') return `\u001b[1;5H\u001b[1;5F${text}\r`;
  return `\u0005\u0015${text}\n`;
}

export type InputDelivery = 'send' | 'no-terminal' | 'link-down';

/** 同一段断线里，输入失败只提示一次，避免每个按键都弹一条。 */
export const LINK_DOWN_NOTICE_GAP_MS = 4000;

/** 有接收终端且工作台连接开着才发送。连接中断和没有终端是两件不同的事。 */
export function inputDelivery(haveRecipients: boolean, linkOpen: boolean): InputDelivery {
  if (!haveRecipients) return 'no-terminal';
  if (!linkOpen) return 'link-down';
  return 'send';
}

export function shouldNotifyLinkDown(lastNotifiedAt: number, now: number, gapMs = LINK_DOWN_NOTICE_GAP_MS): boolean {
  if (lastNotifiedAt <= 0) return true;
  return now - lastNotifiedAt >= gapMs;
}

export type PasteDecision = 'send' | 'dismiss';

/** 多行粘贴只认第一次选择。取消或 Esc 之后，残留的提交不能再把内容送进终端。 */
export function settlePaste(alreadySettled: boolean, choice: PasteDecision): PasteDecision | 'ignore' {
  if (alreadySettled) return 'ignore';
  return choice;
}

/** 含换行且至少两行有内容时，粘贴会马上执行，需要先确认。 */
export function pasteNeedsConfirm(text: string): boolean {
  if (!text.includes('\n') && !text.includes('\r')) return false;
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0).length > 1;
}

/** current < 0 表示还没定位。向前从第一条开始，向后从最后一条开始，到头之后回绕。 */
export function nextFindIndex(current: number, count: number, forward: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return forward ? 0 : count - 1;
  const step = forward ? 1 : -1;
  return (current + step + count) % count;
}

export const DEFAULT_TERM_FONT = 'Consolas, "Cascadia Mono", "Courier New", monospace';

const GENERIC_FONT_FAMILIES = new Set(['monospace', 'sans-serif', 'serif', 'system-ui', 'ui-monospace']);

/** 把用户输入的单个字体名或逗号分隔字体栈整理成 xterm 可用的 fontFamily，并确保有等宽回退。 */
export function resolveTermFont(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed.length > 200 || /[\0\r\n;{}]/.test(trimmed)) {
    return DEFAULT_TERM_FONT;
  }
  const tokens: string[] = [];
  let buf = '';
  let quote: '"' | "'" | null = null;
  for (const ch of trimmed) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === ',') {
      const part = buf.trim();
      if (part) tokens.push(part);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) tokens.push(tail);
  if (tokens.length === 0) return DEFAULT_TERM_FONT;

  const formatted = tokens.map((part) => {
    if ((part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'"))) {
      return part;
    }
    const lower = part.toLowerCase();
    if (GENERIC_FONT_FAMILIES.has(lower)) return lower;
    return /\s/.test(part) ? `"${part.replace(/"/g, '')}"` : part;
  });

  const hasGeneric = formatted.some((part) => GENERIC_FONT_FAMILIES.has(part.toLowerCase()));
  if (!hasGeneric) {
    const existing = new Set(formatted.map((part) => part.replace(/^["']|["']$/g, '').toLowerCase()));
    for (const fb of ['Consolas', '"Cascadia Mono"', 'monospace']) {
      if (!existing.has(fb.replace(/^["']|["']$/g, '').toLowerCase())) {
        formatted.push(fb);
      }
    }
  }
  return formatted.join(', ');
}

/** 仅在用户主动输入检索时按当前片段（支持逗号字体栈最后一个词）筛选字体；否则返回完整列表。 */
export function filterFontOptions(fonts: string[], rawInput: string, queryActive: boolean): string[] {
  if (!queryActive) return fonts;
  const lastSegment = rawInput.split(',').pop() ?? '';
  const query = lastSegment.replace(/["']/g, '').trim().toLowerCase();
  if (!query) return fonts;
  return fonts.filter((name) => name.toLowerCase().includes(query));
}

/** 选定字体后回填输入框：若是单个字体则直接替换；若已在编写逗号字体栈，则仅替换末尾正在检索的片段。 */
export function applyFontChoice(rawInput: string, chosen: string): string {
  const idx = rawInput.lastIndexOf(',');
  if (idx < 0) return chosen;
  const prefix = rawInput.slice(0, idx).trim();
  return prefix ? `${prefix}, ${chosen}` : chosen;
}

/** 汇总快捷指令中出现的所有非空分类（保持首次出现顺序并忽略大小写去重）。 */
export function collectSnippetCategories(items: ReadonlyArray<{ category: string }>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cat = item.category.trim();
    if (!cat) continue;
    const key = cat.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cat);
  }
  return out;
}

/** 汇总新增快捷命令弹窗可选分类，确保默认分类「常用」始终可快速选择。 */
export function mergeSnippetCategories(existing: ReadonlyArray<string>, fallback = '常用'): string[] {
  const out = collectSnippetCategories(existing.map((category) => ({ category })));
  const fb = fallback.trim();
  if (fb && !out.some((cat) => cat.toLowerCase() === fb.toLowerCase())) {
    out.unshift(fb);
  }
  return out;
}

/** 按分类与关键词（匹配名称、分类或命令内容）同时过滤快捷指令列表。 */
export function filterQuickOps<T extends { name: string; category: string; command: string }>(
  items: ReadonlyArray<T>,
  selectedCategory: string,
  rawQuery: string,
): T[] {
  const catFilter = selectedCategory.trim().toLowerCase();
  const query = rawQuery.trim().toLowerCase();
  return items.filter((item) => {
    if (catFilter && catFilter !== 'all' && item.category.trim().toLowerCase() !== catFilter) {
      return false;
    }
    if (!query) return true;
    return (
      item.name.toLowerCase().includes(query)
      || item.category.toLowerCase().includes(query)
      || item.command.toLowerCase().includes(query)
    );
  });
}
