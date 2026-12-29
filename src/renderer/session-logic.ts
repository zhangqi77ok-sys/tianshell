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

/** 空字符串表示不限制分类，用户可自由使用 all 等分类名。 */
export function filterQuickOps<T extends { name: string; category: string; command: string }>(
  items: ReadonlyArray<T>,
  selectedCategory: string,
  rawQuery: string,
): T[] {
  const catFilter = selectedCategory.trim().toLowerCase();
  const query = rawQuery.trim().toLowerCase();
  return items.filter((item) => {
    if (catFilter && item.category.trim().toLowerCase() !== catFilter) {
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

/** 规范化主机所属分组：空值或已不存在的分组 ID 统一视作未分组（null）。 */
export function resolveEffectiveGroupId(
  groupId: string | null | undefined,
  groups: ReadonlyArray<{ id: string }>,
): string | null {
  if (!groupId) return null;
  return groups.some((g) => g.id === groupId) ? groupId : null;
}

/** 判断主机是否可移动到目标分组（目标有效且与当前实际分组不同）。 */
export function canMoveHostToGroup(
  currentGroupId: string | null | undefined,
  targetGroupId: string | null,
  groups: ReadonlyArray<{ id: string }>,
): boolean {
  if (targetGroupId !== null && !groups.some((g) => g.id === targetGroupId)) return false;
  return resolveEffectiveGroupId(currentGroupId, groups) !== targetGroupId;
}

/** 筛出候选主机中实际需要移动到目标分组的主机 ID（去重并保持顺序）。 */
export function hostsNeedingGroupMove(
  hostIds: ReadonlyArray<string>,
  hosts: ReadonlyArray<{ id: string; groupId?: string | null }>,
  targetGroupId: string | null,
  groups: ReadonlyArray<{ id: string }>,
): string[] {
  if (targetGroupId !== null && !groups.some((g) => g.id === targetGroupId)) return [];
  const byId = new Map(hosts.map((h) => [h.id, h]));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of hostIds) {
    if (seen.has(id)) continue;
    const host = byId.get(id);
    if (!host) continue;
    if (resolveEffectiveGroupId(host.groupId, groups) !== targetGroupId) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export interface HostSelectionState {
  selected: string[];
  anchorId: string | null;
}

/** 按桌面列表惯例计算单击 / Ctrl(Cmd) 加减选 / Shift 连续范围选择。 */
export function computeHostSelection(params: {
  visibleIds: readonly string[];
  currentSelected: readonly string[];
  anchorId: string | null;
  clickedId: string;
  ctrlKey: boolean;
  shiftKey: boolean;
}): HostSelectionState {
  const { visibleIds, currentSelected, anchorId, clickedId, ctrlKey, shiftKey } = params;
  const visibleSet = new Set(visibleIds);
  const current = currentSelected.filter((id, idx) => visibleSet.has(id) && currentSelected.indexOf(id) === idx);
  if (shiftKey && anchorId && visibleSet.has(anchorId) && visibleSet.has(clickedId)) {
    const start = visibleIds.indexOf(anchorId);
    const end = visibleIds.indexOf(clickedId);
    const range = visibleIds.slice(Math.min(start, end), Math.max(start, end) + 1);
    if (ctrlKey) {
      const merged = new Set(current);
      for (const id of range) merged.add(id);
      return { selected: Array.from(merged), anchorId };
    }
    return { selected: range, anchorId };
  }
  if (ctrlKey) {
    const set = new Set(current);
    if (set.has(clickedId)) set.delete(clickedId);
    else if (visibleSet.has(clickedId)) set.add(clickedId);
    return { selected: Array.from(set), anchorId: clickedId };
  }
  return { selected: visibleSet.has(clickedId) ? [clickedId] : [], anchorId: clickedId };
}

export interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 判断两个矩形是否相交（用于框选命中检测）。 */
export function rectsIntersect(a: BoxRect, b: BoxRect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/** 计算框选结果；按住 Ctrl/Shift 起框时与已有选区合并。 */
export function resolveBoxSelection(
  baseSelected: readonly string[],
  hitIds: readonly string[],
  additive: boolean,
): string[] {
  const out = new Set<string>(additive ? baseSelected : []);
  for (const id of hitIds) out.add(id);
  return Array.from(out);
}

export const MAX_GROUP_DEPTH = 3;

export interface GroupLike {
  id: string;
  name: string;
  parentId?: string | null;
  order: number;
}

export interface GroupTreeNode<T extends GroupLike = GroupLike> {
  group: T;
  parentId: string | null;
  depth: number;
  children: GroupTreeNode<T>[];
}

export interface GroupTreeResult<T extends GroupLike = GroupLike> {
  roots: GroupTreeNode<T>[];
  flat: Array<{ group: T; parentId: string | null; depth: number; label: string }>;
  byId: Map<string, GroupTreeNode<T>>;
}

/** 规范化分组父引用：悬空 ID、自引用或环路上的节点归为顶级分组（null）。 */
export function normalizeGroupParents<T extends GroupLike>(groups: ReadonlyArray<T>): Map<string, string | null> {
  const valid = new Set(groups.map((g) => g.id));
  const rawParent = new Map<string, string | null>();
  for (const g of groups) {
    const pid = g.parentId && g.parentId.trim() ? g.parentId.trim() : null;
    rawParent.set(g.id, pid && valid.has(pid) && pid !== g.id ? pid : null);
  }
  const normalized = new Map<string, string | null>();
  for (const g of groups) {
    let curr = rawParent.get(g.id) ?? null;
    const seen = new Set<string>([g.id]);
    let hasCycle = false;
    while (curr) {
      if (seen.has(curr)) {
        hasCycle = true;
        break;
      }
      seen.add(curr);
      curr = rawParent.get(curr) ?? null;
    }
    normalized.set(g.id, hasCycle ? null : (rawParent.get(g.id) ?? null));
  }
  return normalized;
}

function sortGroupsByOrder<T extends GroupLike>(list: T[]): T[] {
  return list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-CN'));
}

/** 构建分组树、缩进扁平列表及快速索引。 */
export function buildGroupTree<T extends GroupLike>(groups: ReadonlyArray<T>): GroupTreeResult<T> {
  const parentMap = normalizeGroupParents(groups);
  const childrenByParent = new Map<string | null, T[]>();
  for (const g of groups) {
    const pid = parentMap.get(g.id) ?? null;
    const bucket = childrenByParent.get(pid);
    if (bucket) bucket.push(g);
    else childrenByParent.set(pid, [g]);
  }
  const byId = new Map<string, GroupTreeNode<T>>();
  const flat: Array<{ group: T; parentId: string | null; depth: number; label: string }> = [];

  const build = (pid: string | null, depth: number): GroupTreeNode<T>[] => {
    const list = sortGroupsByOrder(childrenByParent.get(pid) ?? []);
    return list.map((group) => {
      const prefix = depth > 0 ? `${'\u3000'.repeat(depth)}└ ` : '';
      flat.push({ group, parentId: pid, depth, label: `${prefix}${group.name}` });
      const node: GroupTreeNode<T> = {
        group,
        parentId: pid,
        depth,
        children: [],
      };
      byId.set(group.id, node);
      node.children = build(group.id, depth + 1);
      return node;
    });
  };

  return { roots: build(null, 0), flat, byId };
}

/** 获取指定分组及其全部后代分组的 ID。 */
export function getGroupSubtreeIds<T extends GroupLike>(groupId: string, groups: ReadonlyArray<T>): string[] {
  const { byId } = buildGroupTree(groups);
  const node = byId.get(groupId);
  if (!node) return [];
  const out: string[] = [];
  const walk = (n: GroupTreeNode<T>) => {
    out.push(n.group.id);
    for (const child of n.children) walk(child);
  };
  walk(node);
  return out;
}

function nodeSubtreeHeight(node: GroupTreeNode): number {
  if (node.children.length === 0) return 0;
  return 1 + Math.max(...node.children.map(nodeSubtreeHeight));
}

/** 判断分组是否可以移动到目标父分组下（防环且不超过 MAX_GROUP_DEPTH 层）。 */
export function canMoveGroupToParent<T extends GroupLike>(
  movedId: string,
  targetParentId: string | null,
  groups: ReadonlyArray<T>,
  maxDepth = MAX_GROUP_DEPTH,
): boolean {
  const { byId } = buildGroupTree(groups);
  const movedNode = byId.get(movedId);
  if (!movedNode) return false;
  if (targetParentId === null) return true;
  if (targetParentId === movedId) return false;
  const parentNode = byId.get(targetParentId);
  if (!parentNode) return false;
  const descendants = new Set(getGroupSubtreeIds(movedId, groups));
  if (descendants.has(targetParentId)) return false;
  return parentNode.depth + 1 + nodeSubtreeHeight(movedNode) < maxDepth;
}

export type GroupDropPosition = 'before' | 'after' | 'into';

/** 计算分组拖拽投放后的同级顺序和目标父分组；无效或无变化时返回 null。 */
export function computeGroupReorder<T extends GroupLike>(
  groups: ReadonlyArray<T>,
  movedId: string,
  targetId: string | null,
  position: GroupDropPosition,
  maxDepth = MAX_GROUP_DEPTH,
): { ids: string[]; parentId: string | null } | null {
  const { roots, byId } = buildGroupTree(groups);
  const movedNode = byId.get(movedId);
  if (!movedNode) return null;

  if (targetId === null) {
    if (movedNode.parentId === null) return null;
    const ids = roots.map((n) => n.group.id).filter((id) => id !== movedId);
    ids.push(movedId);
    return { ids, parentId: null };
  }

  if (movedId === targetId) return null;
  const targetNode = byId.get(targetId);
  if (!targetNode) return null;

  if (position === 'into') {
    if (!canMoveGroupToParent(movedId, targetId, groups, maxDepth)) return null;
    if (movedNode.parentId === targetId) return null;
    const ids = targetNode.children.map((n) => n.group.id).filter((id) => id !== movedId);
    ids.push(movedId);
    return { ids, parentId: targetId };
  }

  const nextParentId = targetNode.parentId;
  if (!canMoveGroupToParent(movedId, nextParentId, groups, maxDepth)) return null;
  const siblingNodes = nextParentId ? (byId.get(nextParentId)?.children ?? []) : roots;
  const currentSiblings = siblingNodes.map((n) => n.group.id);
  const withoutMoved = currentSiblings.filter((id) => id !== movedId);
  const idx = withoutMoved.indexOf(targetId);
  if (idx < 0) return null;
  const insertAt = position === 'before' ? idx : idx + 1;
  withoutMoved.splice(insertAt, 0, movedId);

  if (
    movedNode.parentId === nextParentId
    && withoutMoved.length === currentSiblings.length
    && withoutMoved.every((id, i) => id === currentSiblings[i])
  ) {
    return null;
  }
  return { ids: withoutMoved, parentId: nextParentId };
}

/** 搜索时汇总需要临时展开的分组（命中分组及所有祖先分组）。 */
export function computeGroupSearchAutoExpand<T extends GroupLike>(
  groups: ReadonlyArray<T>,
  directMatchingGroupIds: ReadonlyArray<string>,
): Set<string> {
  const parentMap = normalizeGroupParents(groups);
  const expanded = new Set<string>();
  for (const gid of directMatchingGroupIds) {
    let curr: string | null = gid;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      expanded.add(curr);
      curr = parentMap.get(curr) ?? null;
    }
  }
  return expanded;
}

/** 清理本地持久化的分组折叠列表，保留 __none__ 与当前仍存在的分组 ID。 */
export function sanitizeCollapsedKeys(raw: unknown, validGroupIds: ReadonlySet<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (item !== '__none__' && !validGroupIds.has(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}
