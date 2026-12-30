import { FitAddon } from '@xterm/addon-fit';
import { createArrowRepeat, createTerminalOutput, decodeTerminalBytes } from './terminal-output.js';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import './styles.css';
import type { ConnectInfo, McpClientSyncItem, McpPolicy, ServerMetrics, TransferTask, UpdateState } from '../shared/types.js';
import { connectWs, resolveClientToken, webApi } from './api-client.js';
import { HostTreeController } from './host-tree.js';
import { MonitorAndToolsController } from './monitor-panel.js';
import {
  acceptLiveMetrics,
  applyFontChoice,
  broadcastRecipients,
  claimSingleFlight,
  clearScreenInput,
  collectSnippetCategories,
  filterFontOptions,
  filterQuickOps,
  mergeSnippetCategories,
  quickCommandInput,
  inputDelivery,
  keystrokeRecipients,
  nextFindIndex,
  resolveTermFont,
  shouldNotifyLinkDown,
  planSessionOpen,
  resizeIfChanged,
  seedBroadcastChecks,
  sessionOpenSteps,
  pasteNeedsConfirm,
  settlePaste,
  shouldMeasureTerminal,
  tabLabels,
  type BroadcastTab,
  type SessionOpenIntent,
} from './session-logic.js';
import { SftpController } from './sftp-panel.js';
import { resolveSplitVisibility } from './sftp-split-logic.js';
import { UpdateDialogController } from './update-dialog.js';

interface TabState {
  info: ConnectInfo & { hostId?: string };
  term: Terminal;
  output: ReturnType<typeof createTerminalOutput>;
  fit: FitAddon;
  slot: HTMLDivElement;
  metrics: ServerMetrics | null;
  closed: boolean;
  dataSub: { dispose(): void };
  lastResize: { cols: number; rows: number } | null;
}

const TERM_THEME = {
  background: '#0c0c0c',
  foreground: '#cccccc',
  cursor: '#f2f2f2',
  cursorAccent: '#0c0c0c',
  selectionBackground: '#264f78',
  black: '#0c0c0c',
  red: '#c50f1f',
  green: '#13a10e',
  yellow: '#c19c00',
  blue: '#3b78ff',
  magenta: '#bc3fbc',
  cyan: '#11a8cd',
  white: '#cccccc',
  brightBlack: '#767676',
  brightRed: '#e74856',
  brightGreen: '#16c60c',
  brightYellow: '#f9f1a5',
  brightBlue: '#3b78ff',
  brightMagenta: '#b4009e',
  brightCyan: '#61d6d6',
  brightWhite: '#f2f2f2',
};

const TERM_THEME_LIGHT = {
  background: '#f6f3ec',
  foreground: '#1c1915',
  cursor: '#1c1915',
  cursorAccent: '#f6f3ec',
  selectionBackground: '#c9daf8',
  black: '#1c1915',
  red: '#c2410c',
  green: '#3f6212',
  yellow: '#a16207',
  blue: '#1d4ed8',
  magenta: '#7e22ce',
  cyan: '#0f766e',
  white: '#44403c',
  brightBlack: '#78716c',
  brightRed: '#dc2626',
  brightGreen: '#15803d',
  brightYellow: '#ca8a04',
  brightBlue: '#2563eb',
  brightMagenta: '#a21caf',
  brightCyan: '#0e7490',
  brightWhite: '#1c1915',
};

function termTheme(): typeof TERM_THEME {
  return document.documentElement.getAttribute('data-theme') === 'light' ? TERM_THEME_LIGHT : TERM_THEME;
}

function applyTermTheme(): void {
  const theme = termTheme();
  for (const tab of tabs.values()) tab.term.options.theme = theme;
}

function syncThemeToggle(): void {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const light = document.documentElement.getAttribute('data-theme') === 'light';
  btn.textContent = light ? '亮色' : '暗色';
  btn.title = light ? '当前是亮色，点击改成暗色' : '当前是暗色，点击改成亮色';
}

type SplitMode = 'single' | 'horizontal' | 'vertical';
type ViewMode = 'terminal' | 'sftp' | 'monitor';
let currentView: ViewMode = 'terminal';
let currentSplitMode: SplitMode = 'single';
let secondaryId: string | null = null;
let activeId: string | null = null;
let fontSize = 14;
let fontFamily = '';

function currentTermFont(): string {
  return resolveTermFont(fontFamily);
}

function syncFontPreview(overrideFamily?: string): void {
  const preview = document.getElementById('set-font-preview');
  if (!preview) return;
  const rawFamily = overrideFamily ?? ((document.getElementById('set-font-family') as HTMLInputElement | null)?.value ?? fontFamily);
  const rawSize = Number((document.getElementById('set-font') as HTMLInputElement | null)?.value ?? fontSize);
  const size = Number.isFinite(rawSize) && rawSize >= 11 && rawSize <= 22 ? rawSize : fontSize;
  preview.style.fontFamily = resolveTermFont(rawFamily);
  preview.style.fontSize = `${size}px`;
}

function syncFontClearBtn(): void {
  const input = document.getElementById('set-font-family') as HTMLInputElement | null;
  const clearBtn = document.getElementById('clear-font-family');
  if (!input || !clearBtn) return;
  clearBtn.classList.toggle('hidden', input.value.length === 0);
}

type FontFilterMode = 'all' | 'mono';
let fontsLoadSeq = 0;
let systemFontsAll: string[] = [];
let systemFontsMono = new Set<string>();
let fontFilterMode: FontFilterMode = 'all';
let fontQueryActive = false;
let fontMenuOpen = false;
let fontActiveIndex = -1;
let fontVisibleItems: string[] = [];

function currentFontBaseList(): string[] {
  if (fontFilterMode === 'mono') {
    return systemFontsAll.filter((name) => systemFontsMono.has(name.toLowerCase()));
  }
  return systemFontsAll;
}

function currentSelectedFontTokens(): Set<string> {
  const raw = (document.getElementById('set-font-family') as HTMLInputElement | null)?.value ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.replace(/["']/g, '').trim().toLowerCase())
      .filter(Boolean),
  );
}

function renderFontComboList(scrollToSelected = false): void {
  const listEl = document.getElementById('font-combo-list');
  const countEl = document.getElementById('font-combo-count');
  const input = document.getElementById('set-font-family') as HTMLInputElement | null;
  if (!listEl || !input) return;

  const base = currentFontBaseList();
  fontVisibleItems = filterFontOptions(base, input.value, fontQueryActive);
  if (countEl) {
    countEl.textContent = fontQueryActive
      ? `${fontVisibleItems.length} / ${base.length}`
      : `${base.length} 款`;
  }

  if (fontVisibleItems.length === 0) {
    fontActiveIndex = -1;
    const empty = document.createElement('div');
    empty.className = 'font-combo-empty';
    empty.textContent = systemFontsAll.length === 0
      ? '未读取到系统字体，可直接在上方输入字体名'
      : '没有匹配的字体，可清空后重选或直接输入字体栈';
    listEl.replaceChildren(empty);
    return;
  }

  const selectedTokens = currentSelectedFontTokens();
  if (scrollToSelected) {
    const firstMatch = fontVisibleItems.findIndex((name) => selectedTokens.has(name.toLowerCase()));
    fontActiveIndex = firstMatch >= 0 ? firstMatch : -1;
  } else if (fontActiveIndex >= fontVisibleItems.length) {
    fontActiveIndex = fontVisibleItems.length - 1;
  }

  const nodes = fontVisibleItems.map((name, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'font-combo-item';
    btn.setAttribute('role', 'option');
    const isSelected = selectedTokens.has(name.toLowerCase());
    if (isSelected) btn.classList.add('selected');
    if (idx === fontActiveIndex) btn.classList.add('active');
    btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    btn.dataset.index = String(idx);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'font-combo-name';
    nameSpan.textContent = name;
    nameSpan.style.fontFamily = resolveTermFont(name);
    btn.appendChild(nameSpan);

    const meta = document.createElement('span');
    meta.className = 'font-combo-meta';
    if (systemFontsMono.has(name.toLowerCase()) && fontFilterMode === 'all') {
      const badge = document.createElement('span');
      badge.className = 'font-combo-badge';
      badge.textContent = '等宽';
      meta.appendChild(badge);
    }
    if (isSelected) {
      const check = document.createElement('span');
      check.className = 'font-combo-check';
      check.textContent = '✓';
      meta.appendChild(check);
    }
    btn.appendChild(meta);
    return btn;
  });

  listEl.replaceChildren(...nodes);
  if (scrollToSelected && fontActiveIndex >= 0) {
    nodes[fontActiveIndex]?.scrollIntoView({ block: 'nearest' });
  }
}

function updateFontComboActive(nextIndex: number, preview: boolean, scroll = true): void {
  const listEl = document.getElementById('font-combo-list');
  if (!listEl || fontVisibleItems.length === 0) return;
  const wrapped = ((nextIndex % fontVisibleItems.length) + fontVisibleItems.length) % fontVisibleItems.length;
  fontActiveIndex = wrapped;
  const items = listEl.querySelectorAll<HTMLButtonElement>('.font-combo-item');
  items.forEach((el, idx) => {
    const active = idx === wrapped;
    el.classList.toggle('active', active);
    if (active && scroll) el.scrollIntoView({ block: 'nearest' });
  });
  if (preview) {
    syncFontPreview(fontVisibleItems[wrapped]);
  }
}

function openFontMenu(scrollToSelected = true): void {
  const menu = document.getElementById('font-combo-menu');
  const input = document.getElementById('set-font-family') as HTMLInputElement | null;
  if (!menu || !input) return;
  fontMenuOpen = true;
  menu.classList.remove('hidden');
  input.setAttribute('aria-expanded', 'true');
  renderFontComboList(scrollToSelected);
}

function closeFontMenu(): void {
  const menu = document.getElementById('font-combo-menu');
  const input = document.getElementById('set-font-family') as HTMLInputElement | null;
  fontMenuOpen = false;
  fontQueryActive = false;
  fontActiveIndex = -1;
  menu?.classList.add('hidden');
  input?.setAttribute('aria-expanded', 'false');
  syncFontPreview();
}

function selectFontOption(name: string): void {
  const input = document.getElementById('set-font-family') as HTMLInputElement | null;
  if (!input) return;
  input.value = applyFontChoice(input.value, name);
  syncFontClearBtn();
  closeFontMenu();
  input.focus();
}

async function loadSystemFonts(): Promise<void> {
  const seq = ++fontsLoadSeq;
  const hintEl = document.getElementById('set-font-hint');
  try {
    const res = await webApi.listFonts();
    if (seq !== fontsLoadSeq) return;
    systemFontsAll = res.fonts;
    systemFontsMono = new Set((res.monoFonts ?? []).map((n) => n.toLowerCase()));
    if (hintEl) {
      hintEl.textContent = res.fonts.length > 0
        ? `已读取本机 ${res.fonts.length} 款字体（其中等宽 ${systemFontsMono.size} 款）；点击输入框可重选全部字体，留空恢复默认。`
        : '未能读取系统字体列表，仍可手动输入已安装的字体名，留空恢复默认。';
    }
    if (fontMenuOpen) {
      renderFontComboList(!fontQueryActive);
    }
  } catch {
    if (seq !== fontsLoadSeq) return;
    if (hintEl) {
      hintEl.textContent = '未能读取系统字体列表，仍可手动输入已安装的字体名，留空恢复默认。';
    }
    if (fontMenuOpen) {
      renderFontComboList(false);
    }
  }
}
const tabs = new Map<string, TabState>();
interface PendingConnect {
  alias: string;
  detail: string;
  abort: AbortController;
  cancelled: boolean;
}
const pendingConnections = new Map<string, PendingConnect>();
const cancelledHostIds = new Set<string>();
const hostErrors = new Map<string, string>();
const broadcastChecked = new Set<string>();
let selectedHostId: string | null = null;
const toastEl = document.getElementById('toast') as HTMLElement;
let toastTimer = 0;

function markSelectedHost(hostId: string | null): void {
  selectedHostId = hostId;
  if (hostId) treeCtrl.setSelection([hostId], hostId);
  else treeCtrl.setSelection([], null);
}

function showToast(msg: string, kind: 'info' | 'error' = 'info'): void {
  window.clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.classList.toggle('error', kind === 'error');
  toastEl.classList.add('show');
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), kind === 'error' ? 4600 : 2200);
}

function confirmAction(title: string, body: string, okLabel = '删除'): Promise<boolean> {
  const dlg = document.getElementById('confirm-dialog') as HTMLDialogElement;
  const form = document.getElementById('confirm-form') as HTMLFormElement;
  const ok = document.getElementById('confirm-ok') as HTMLButtonElement;
  (document.getElementById('confirm-title') as HTMLElement).textContent = title;
  (document.getElementById('confirm-body') as HTMLElement).textContent = body;
  ok.textContent = okLabel;
  return new Promise((resolve) => {
    const onCancel = () => finish(false);
    const finish = (value: boolean) => {
      dlg.removeEventListener('cancel', onCancel);
      dlg.close();
      form.onsubmit = null;
      resolve(value);
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      finish(true);
    };
    (document.getElementById('cancel-confirm') as HTMLElement).onclick = () => finish(false);
    dlg.addEventListener('cancel', onCancel);
    dlg.showModal();
  });
}

function promptText(title: string, defaultVal = ''): Promise<string | null> {
  const dlg = document.getElementById('prompt-dialog') as HTMLDialogElement;
  const input = document.getElementById('prompt-input') as HTMLInputElement;
  const form = document.getElementById('prompt-form') as HTMLFormElement;
  (document.getElementById('prompt-title') as HTMLElement).textContent = title;
  input.value = defaultVal;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      dlg.removeEventListener('cancel', onCancel);
      form.onsubmit = null;
      dlg.close();
      resolve(val);
    };
    const onCancel = (event: Event) => {
      event.preventDefault();
      finish(null);
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      finish(input.value.trim());
    };
    (document.getElementById('cancel-prompt') as HTMLElement).onclick = () => finish(null);
    dlg.addEventListener('cancel', onCancel);
    dlg.showModal();
  });
}

const sftpCtrl = new SftpController({
  getActiveSshId: () => {
    const tab = activeId ? tabs.get(activeId) : null;
    return tab && !tab.closed && tab.info.kind === 'ssh' ? tab.info.sessionId : null;
  },
  getActiveSessionInfo: () => {
    const tab = activeId ? tabs.get(activeId) : null;
    if (!tab) return null;
    return {
      sessionId: tab.info.sessionId,
      kind: tab.info.kind,
      alias: tab.info.alias,
      username: tab.info.username,
      host: tab.info.host,
      port: tab.info.port,
      closed: tab.closed,
    };
  },
  onSyncTerminalPwd: (dir: string) => {
    if (!activeId) {
      showToast('请先打开或选中一个终端会话', 'error');
      return;
    }
    const tab = tabs.get(activeId);
    if (!tab || tab.closed) {
      showToast('当前终端会话已断开', 'error');
      return;
    }
    const isPs = tab.info.shell === 'powershell';
    const cmd = isPs
      ? `Set-Location -LiteralPath '${dir.replace(/'/g, "''")}'`
      : `cd '${dir.replace(/'/g, "'\\''")}'`;
    sendToActive(quickCommandInput(cmd, isPs ? 'powershell' : 'posix'));
    showToast(`已在终端切换目录: ${dir}`);
  },
  toast: showToast,
  promptText,
  confirm: confirmAction,
  onDirChange: () => updateSessionContext(),
  onDownloadDirUpdated: (downloadDir, effectiveDir) => {
    const dlInput = document.getElementById('set-download-dir') as HTMLInputElement | null;
    if (dlInput) {
      dlInput.value = downloadDir;
      dlInput.placeholder = effectiveDir || '默认使用系统下载目录 (Downloads)';
    }
  },
  onTransferPanelOpen: () => {
    document.getElementById('nav-ops-menu')?.classList.add('hidden');
    document.getElementById('nav-ops-toggle')?.setAttribute('aria-expanded', 'false');
    const more = document.getElementById('nav-more');
    more?.parentElement?.classList.remove('open');
    more?.setAttribute('aria-expanded', 'false');
  },
});

const treeCtrl = new HostTreeController({
  onOpenHost: (hostId) => void openSshTab(hostId, true, 'reuse'),
  onOpenAnother: (hostId) => void openSshTab(hostId, true, 'another'),
  onOpenHosts: (hostIds) => {
    hostIds.forEach((id, idx) => {
      void openSshTab(id, idx === 0, 'reuse');
    });
  },
  onSelectionChange: (_hostIds, primaryId) => { selectedHostId = primaryId; },
  onCancelConnect: (hostId) => cancelConnect(hostId),
  toast: showToast,
  promptText,
  confirm: confirmAction,
  getActiveHostIds: () => new Set(Array.from(tabs.values()).filter((t) => !t.closed).map((t) => t.info.hostId).filter(Boolean) as string[]),
  getHostUi: (hostId) => {
    const pending = pendingConnections.get(hostId);
    return {
      connecting: Boolean(pending) && !pending?.cancelled,
      cancelling: Boolean(pending?.cancelled),
      error: hostErrors.get(hostId) ?? null,
      selected: selectedHostId === hostId,
    };
  },
});

const updateCtrl = new UpdateDialogController({ toast: showToast });

const monCtrl = new MonitorAndToolsController({
  onFillCommand: (cmd) => fillCommand(cmd),
  getHosts: () => treeCtrl.hosts,
  toast: showToast,
  confirm: confirmAction,
  reloadQuickOps: () => { void renderQuickOpsBar(); },
  getSnippetCategories: () => mergeSnippetCategories(collectSnippetCategories(quickOpsAllItems)),
  getActiveSnippetCategory: () => activeQuickOpsCategory,
});

const pendingTermChunks = new Map<string, Uint8Array[]>();
const pendingTermBytes = new Map<string, number>();
let pendingTermTimer: number | null = null;

/** 按会话合并同一帧内到达的终端字节，最多延迟 12ms 再一次性交给 xterm。 */
function flushPendingTerminal(sessionId?: string): void {
  const ids = sessionId !== undefined ? [sessionId] : Array.from(pendingTermChunks.keys());
  for (const id of ids) {
    const chunks = pendingTermChunks.get(id);
    pendingTermChunks.delete(id);
    pendingTermBytes.delete(id);
    if (!chunks || chunks.length === 0) continue;
    const tab = tabs.get(id);
    if (!tab || tab.closed) continue;
    if (chunks.length === 1) {
      void tab.output(chunks[0]);
      continue;
    }
    let total = 0;
    for (const chunk of chunks) total += chunk.length;
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    void tab.output(merged);
  }
  if (pendingTermChunks.size === 0 && pendingTermTimer !== null) {
    window.clearTimeout(pendingTermTimer);
    pendingTermTimer = null;
  }
}

function queueTerminalBytes(sessionId: string, data: Uint8Array): void {
  if (!data.length) return;
  const chunks = pendingTermChunks.get(sessionId);
  if (chunks) chunks.push(data);
  else pendingTermChunks.set(sessionId, [data]);
  const total = (pendingTermBytes.get(sessionId) ?? 0) + data.length;
  pendingTermBytes.set(sessionId, total);
  if (total >= 512 * 1024) {
    flushPendingTerminal(sessionId);
    return;
  }
  if (pendingTermTimer === null) {
    pendingTermTimer = window.setTimeout(() => {
      pendingTermTimer = null;
      flushPendingTerminal();
    }, 12);
  }
}

function handleWsEvent(msg: Record<string, unknown>): void {
  const type = String(msg.type || '');
  if (type === 'term:data' && typeof msg.sessionId === 'string' && typeof msg.data === 'string') {
    // 兼容旧版文本事件；新版终端字节走上面的二进制帧并直接合并写入。
    flushPendingTerminal(msg.sessionId);
    const tab = tabs.get(msg.sessionId);
    if (tab && !tab.closed) void tab.output(decodeTerminalBytes(msg.data));
  } else if ((type === 'term:closed' || type === 'session:closed') && typeof msg.sessionId === 'string') {
    flushPendingTerminal(msg.sessionId);
    markClosed(msg.sessionId);
  } else if (type === 'term:lagged') {
    flushPendingTerminal();
    const dropped = Number(msg.dropped ?? 0);
    if (msg.resynced === true) {
      showToast(`终端输出积压，已自动重同步（跳过 ${dropped} 个分块）`);
    } else {
      showToast(`终端输出积压，已重置连接（可能丢失 ${dropped} 个分块），请核对当前画面`, 'error');
      const warning = new TextEncoder().encode('\r\n\x1b[31m[终端输出积压，连接已重置，部分输出可能丢失]\x1b[0m\r\n');
      for (const tab of tabs.values()) {
        if (!tab.closed) void tab.output(warning);
      }
    }
  } else if (type === 'term:reset' && typeof msg.sessionId === 'string') {
    flushPendingTerminal(msg.sessionId);
    const tab = tabs.get(msg.sessionId);
    if (tab && !tab.closed) {
      void tab.output.reset();
      if (msg.truncated === true) {
        void tab.output(new TextEncoder().encode('\r\n\x1b[33m[输出历史超过 2MB，以下为最近部分]\x1b[0m\r\n'));
      }
    }
  } else if (type === 'term:sync' && Array.isArray(msg.activeSessionIds)) {
    const active = new Set(msg.activeSessionIds.filter((id): id is string => typeof id === 'string'));
    for (const [id, tab] of Array.from(tabs.entries())) {
      if (!tab.closed && !active.has(id)) {
        flushPendingTerminal(id);
        markClosed(id);
      }
    }
  } else if (type === 'session:opened' && msg.session && typeof msg.session === 'object') {
    const info = msg.session as ConnectInfo & { hostId?: string };
    if (info.hostId && cancelledHostIds.has(info.hostId)) {
      cancelledHostIds.delete(info.hostId);
      pendingConnections.delete(info.hostId);
      void webApi.closeSession(info.sessionId);
      renderTabs();
      treeCtrl.render();
      if (tabs.size === 0) showIdleEmpty();
      return;
    }
    if (info.sessionId) createTermInstance(info, false);
  } else if (type === 'metrics:update' && typeof msg.sessionId === 'string') {
    const tab = tabs.get(msg.sessionId);
    if (!tab || tab.closed) return;
    tab.metrics = msg.metrics as ServerMetrics;
    if (currentView === 'monitor' && acceptLiveMetrics(msg.sessionId, activeId, tab.closed)) showMetricsFor(tab);
  } else if (type === 'catalog:changed') {
    void refreshLive(String(msg.kind || 'disk'));
  } else if (type === 'history:error' && typeof msg.message === 'string') {
    showToast(`命令历史保存失败：${msg.message}`, 'error');
  } else if (type === 'transfer:progress') {
    sftpCtrl.onTransferProgress(msg.task as TransferTask);
  } else if (type === 'update:state' && msg.state && typeof msg.state === 'object') {
    updateCtrl.onUpdateEvent(msg.state as UpdateState);
  } else if (type === 'mcp:activity') {
    handleMcpActivity(msg);
  }
}

let aiPillTimer: number | null = null;
const aiTabTimerMap = new Map<string, number>();

function handleMcpActivity(msg: Record<string, unknown>): void {
  const tool = String(msg.tool || 'command');
  const host = String(msg.host || '');
  const sessionId = String(msg.sessionId || '');
  const pill = document.getElementById('ai-activity-pill');
  const textSpan = document.getElementById('ai-activity-text');
  if (pill && textSpan) {
    const hostHint = host ? ` · ${host}` : '';
    textSpan.textContent = `🤖 AI: [${tool}]${hostHint}`;
    pill.classList.remove('hidden');
    if (aiPillTimer !== null) {
      window.clearTimeout(aiPillTimer);
    }
    aiPillTimer = window.setTimeout(() => {
      pill.classList.add('hidden');
      aiPillTimer = null;
    }, 3500);
  }
  let targetSessionId = sessionId;
  if (!targetSessionId && host) {
    const needle = host.toLowerCase();
    for (const [id, tab] of tabs) {
      if (!tab.closed && (tab.info.hostId === host || tab.info.alias.toLowerCase() === needle)) {
        targetSessionId = id;
        break;
      }
    }
  }
  if (targetSessionId) {
    const tabElem = Array.from(document.querySelectorAll<HTMLElement>('.tab-chip')).find(
      (el) => el.dataset.id === targetSessionId
    );
    if (tabElem) {
      tabElem.classList.add('ai-active');
      const existingTimer = aiTabTimerMap.get(targetSessionId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      const idForTimer = targetSessionId;
      const timer = window.setTimeout(() => {
        tabElem.classList.remove('ai-active');
        aiTabTimerMap.delete(idForTimer);
      }, 3500);
      aiTabTimerMap.set(targetSessionId, timer);
    }
  }
}

interface QuickOpItem {
  icon: string;
  name: string;
  category: string;
  command: string;
  isBuiltin?: boolean;
  id?: string;
}

const BUILTIN_QUICK_OPS: QuickOpItem[] = [
  { icon: '📊', name: '系统负载与内存', category: '系统', command: 'uptime; free -h', isBuiltin: true },
  { icon: '⚡', name: 'CPU 占用 Top10', category: '排查', command: 'ps aux --sort=-%cpu | head -n 11', isBuiltin: true },
  { icon: '🧠', name: '内存占用 Top10', category: '排查', command: 'ps aux --sort=-%mem | head -n 11', isBuiltin: true },
  { icon: '🔌', name: '监听端口与进程', category: '网络', command: 'ss -tulpn 2>/dev/null || netstat -tulpn', isBuiltin: true },
  { icon: '🌐', name: '网卡与本机IP', category: '网络', command: 'ip -br a 2>/dev/null || ifconfig', isBuiltin: true },
  { icon: '🐳', name: 'Docker 容器状态', category: '容器', command: 'docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" 2>/dev/null || podman ps', isBuiltin: true },
  { icon: '📜', name: '最新容器运行日志', category: '容器', command: 'docker ps -lq | xargs -r docker logs --tail 40', isBuiltin: true },
  { icon: '📦', name: 'Git 分支与状态', category: 'Git', command: 'git status -sb 2>/dev/null || echo "非 Git 仓库"', isBuiltin: true },
  { icon: '🌿', name: 'Git 最近提交树', category: 'Git', command: 'git log --oneline -n 10 --graph 2>/dev/null || echo "非 Git 仓库"', isBuiltin: true },
  { icon: '💾', name: '磁盘挂载与空间', category: '磁盘', command: 'df -hT', isBuiltin: true },
  { icon: '🔍', name: '当前目录大文件 Top10', category: '磁盘', command: 'du -ah -d 1 . 2>/dev/null | sort -rh | head -n 10', isBuiltin: true },
  { icon: '🚨', name: '系统核心错误日志', category: '系统', command: 'journalctl -p 3 -xb -n 30 --no-pager 2>/dev/null || dmesg | tail -n 30', isBuiltin: true },
];

let quickOpsAllItems: QuickOpItem[] = [...BUILTIN_QUICK_OPS];
// 分类收集时会排除空名称，因此空值不会与用户分类冲突。
let activeQuickOpsCategory = '';
let quickOpsQuery = '';

function paintQuickOps(): void {
  const catsEl = document.getElementById('quick-ops-cats');
  const container = document.getElementById('quick-ops-list');
  if (!container) return;

  const categories = collectSnippetCategories(quickOpsAllItems);
  if (
    activeQuickOpsCategory
    && !categories.some((c) => c.toLowerCase() === activeQuickOpsCategory.toLowerCase())
  ) {
    activeQuickOpsCategory = '';
  }

  if (catsEl) {
    const chips: HTMLButtonElement[] = [];
    const makeCatChip = (label: string, value: string) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ops-cat-chip';
      btn.setAttribute('role', 'tab');
      const active = activeQuickOpsCategory.toLowerCase() === value.toLowerCase();
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.textContent = label;
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        activeQuickOpsCategory = value;
        paintQuickOps();
      });
      return btn;
    };
    chips.push(makeCatChip('全部', ''));
    for (const cat of categories) {
      chips.push(makeCatChip(cat, cat));
    }
    catsEl.replaceChildren(...chips);
  }

  container.textContent = '';
  const visible = filterQuickOps(quickOpsAllItems, activeQuickOpsCategory, quickOpsQuery);
  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ops-empty-hint';
    empty.textContent = quickOpsQuery.trim()
      ? '没有匹配的快捷指令，可尝试清空搜索或切换分类。'
      : '当前分类下暂无快捷指令。';
    container.appendChild(empty);
    return;
  }

  for (const op of visible) {
    const chip = document.createElement('div');
    chip.className = 'quick-chip';
    chip.title = `${op.name} [${op.category}]:\n${op.command}`;

    const iconSpan = document.createElement('span');
    iconSpan.className = 'chip-icon';
    iconSpan.textContent = op.icon;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'chip-name';
    nameSpan.textContent = op.name;

    const catSpan = document.createElement('span');
    catSpan.className = 'chip-cat-badge';
    catSpan.textContent = op.category;

    chip.append(iconSpan, nameSpan, catSpan);
    if (op.id) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chip-del';
      del.textContent = '×';
      del.title = `删除「${op.name}」`;
      del.setAttribute('aria-label', `删除快捷命令 ${op.name}`);
      del.addEventListener('click', (event) => {
        event.stopPropagation();
        void (async () => {
          const ok = await confirmAction(`删除快捷命令「${op.name}」？`, '这条命令会从本机的快捷命令里移除。');
          if (!ok || !op.id) return;
          try {
            await webApi.deleteSnippet(op.id);
            await renderQuickOpsBar();
          } catch (err) {
            showToast(err instanceof Error ? err.message : '删除快捷命令失败', 'error');
          }
        })();
      });
      chip.append(del);
    }
    chip.addEventListener('click', () => {
      if (!activeId) {
        showToast('请先打开或选中一个终端会话', 'error');
        return;
      }
      sendQuickCommand(op.command);
      document.getElementById('nav-ops-menu')?.classList.add('hidden');
      switchView('terminal');
    });
    container.appendChild(chip);
  }
}

async function renderQuickOpsBar(): Promise<void> {
  const container = document.getElementById('quick-ops-list');
  if (!container) return;

  let userSnippets: { id: string; name: string; category: string; command: string }[] = [];
  try {
    userSnippets = await webApi.listSnippets();
  } catch {
    // fallback
  }

  const items: QuickOpItem[] = [...BUILTIN_QUICK_OPS];
  for (const s of userSnippets) {
    items.push({
      icon: '⚡',
      name: s.name,
      category: s.category || '自定义',
      command: s.command,
      isBuiltin: false,
      id: s.id,
    });
  }
  quickOpsAllItems = items;
  paintQuickOps();
}

async function refreshLive(kind: string): Promise<void> {
  if (kind === 'snippets' || kind === 'disk') {
    void renderQuickOpsBar();
  }
  if (kind === 'history' || kind === 'disk') {
    const opsMenu = document.getElementById('nav-ops-menu');
    if (kind === 'disk' || (opsMenu && !opsMenu.classList.contains('hidden'))) {
      await monCtrl.refreshHistory();
    }
  }
  if (kind === 'settings' || kind === 'disk') await applySettings();
  if (kind === 'tunnels' || kind === 'disk') monCtrl.refreshTunnelsIfOpen();
  if (kind === 'hosts' || kind === 'disk' || kind === '') await treeCtrl.refresh();
}

const ws = connectWs(
  handleWsEvent,
  () => {
    void refreshLive('disk');
    syncMetricsWatch();
  },
  queueTerminalBytes,
);

/** 只有当前停留在监控页且选中的是 SSH 标签时，才让后端开始远端采样。 */
function syncMetricsWatch(): void {
  const tab = activeId ? tabs.get(activeId) : undefined;
  const shouldWatch = currentView === 'monitor' && tab && !tab.closed && tab.info.kind === 'ssh' ? activeId : null;
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'metrics:watch', sessionId: shouldWatch }));
  }
}

function tabModels(): BroadcastTab[] {
  return Array.from(tabs.entries()).map(([id, tab]) => ({
    id,
    kind: tab.info.kind === 'local' ? 'local' : 'ssh',
    closed: tab.closed,
  }));
}

let lastLinkDownNotice = 0;

function dispatchInput(ids: string[], data: string): void {
  const delivery = inputDelivery(ids.length > 0, ws.readyState === WebSocket.OPEN);
  if (delivery === 'no-terminal') return;
  if (delivery === 'link-down') {
    const now = Date.now();
    if (data && shouldNotifyLinkDown(lastLinkDownNotice, now)) {
      lastLinkDownNotice = now;
      showToast('和本机工作台暂时断开，刚才的输入没有发出', 'error');
    }
    return;
  }
  if (ids.length === 1) {
    ws.send(JSON.stringify({ type: 'term:input', sessionId: ids[0], data }));
    return;
  }
  ws.send(JSON.stringify({ type: 'term:broadcast', sessionIds: ids, data }));
}

function inputRecipients(sourceId: string): string[] {
  return keystrokeRecipients(sourceId, tabModels(), Array.from(broadcastChecked), broadcastOn());
}

function sendQuickCommand(command: string): void {
  if (!activeId) return;
  const ids = inputRecipients(activeId);
  if (!ids.length) {
    showToast('当前终端已断开，命令没有发出', 'error');
    return;
  }
  if (!quickCommandInput(command)) {
    showToast('这条快捷命令是空的', 'error');
    return;
  }
  for (const id of ids) {
    const shell = tabs.get(id)?.info.shell === 'powershell' ? 'powershell' : 'posix';
    dispatchInput([id], quickCommandInput(command, shell));
  }
}

function sendInput(data: string): void {
  if (!activeId) return;
  const ids = inputRecipients(activeId);
  if (!ids.length) {
    showToast('当前终端已断开，命令没有发出', 'error');
    return;
  }
  dispatchInput(ids, data);
}

function sendToActive(data: string): void {
  dispatchInput(broadcastRecipients(activeId, tabModels(), [], false), data);
}

function fillCommand(cmd: string): void {
  const text = cmd.replace(/[\r\n]+$/, '');
  if (!text) return;
  switchView('terminal');
  document.getElementById('nav-ops-menu')?.classList.add('hidden');
  if (!activeId || tabs.get(activeId)?.closed) {
    showToast('先打开一个仍连接的终端，再把命令填进去', 'error');
    return;
  }
  sendToActive(text);
}

function showTerminalContextMenu(x: number, y: number, sessionId: string): void {
  const menu = document.getElementById('terminal-context-menu');
  const tab = tabs.get(sessionId);
  if (!menu || !tab) return;

  const copyItem = document.getElementById('ctx-copy');
  if (copyItem) {
    const hasSel = tab.term.hasSelection();
    copyItem.classList.toggle('disabled', !hasSel);
  }

  menu.classList.remove('hidden');
  const menuWidth = 200;
  const menuHeight = 220;
  const posX = x + menuWidth > window.innerWidth ? Math.max(10, window.innerWidth - menuWidth - 10) : x;
  const posY = y + menuHeight > window.innerHeight ? Math.max(10, window.innerHeight - menuHeight - 10) : y;
  menu.style.left = `${posX}px`;
  menu.style.top = `${posY}px`;
}

function confirmMultilinePaste(sessionId: string, text: string): void {
  const tab = tabs.get(sessionId);
  const dlg = document.getElementById('paste-confirm-dialog') as HTMLDialogElement | null;
  const form = document.getElementById('paste-confirm-form') as HTMLFormElement | null;
  if (!tab || !dlg || !form) return;
  const preview = document.getElementById('paste-confirm-preview') as HTMLElement | null;
  const hint = document.getElementById('paste-confirm-hint') as HTMLElement | null;
  const cancelBtn = document.getElementById('cancel-paste-btn') as HTMLButtonElement | null;
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (hint) hint.textContent = `检测到剪贴板包含 ${lines.length} 行文本/命令，直接粘贴将立即向终端提交执行：`;
  if (preview) preview.textContent = text;

  let settled = false;
  const finish = (choice: 'send' | 'dismiss') => {
    const action = settlePaste(settled, choice);
    if (action === 'ignore') return;
    settled = true;
    form.removeEventListener('submit', onConfirm);
    cancelBtn?.removeEventListener('click', onCancel);
    dlg.removeEventListener('cancel', onEscape);
    if (dlg.open) dlg.close();
    if (action === 'send') sendInput(text);
    tab.term.focus();
  };
  const onConfirm = (event: Event) => {
    event.preventDefault();
    finish('send');
  };
  const onCancel = () => finish('dismiss');
  const onEscape = (event: Event) => {
    event.preventDefault();
    finish('dismiss');
  };
  form.addEventListener('submit', onConfirm);
  cancelBtn?.addEventListener('click', onCancel);
  dlg.addEventListener('cancel', onEscape);
  dlg.showModal();
}

async function handleTerminalPaste(sessionId: string): Promise<void> {
  const tab = tabs.get(sessionId);
  if (!tab) return;
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    showToast('无法读取系统剪贴板，请使用快捷键 Ctrl+V', 'error');
    return;
  }
  if (!text) return;
  if (pasteNeedsConfirm(text)) {
    confirmMultilinePaste(sessionId, text);
    return;
  }
  sendInput(text);
  tab.term.focus();
}

function createTermInstance(info: ConnectInfo, focusIfExisting = true): void {
  if (tabs.has(info.sessionId)) {
    if (focusIfExisting) {
      selectTab(info.sessionId);
    }
    return;
  }
  const stage = document.getElementById('terminal-stage') as HTMLElement;
  const slot = document.createElement('div');
  slot.className = 'term-slot hidden';
  slot.addEventListener('pointerdown', () => {
    if (activeId !== info.sessionId) {
      selectTab(info.sessionId);
    }
  });

  // 划选即复制 (Copy-on-select)
  slot.addEventListener('mouseup', () => {
    const t = tabs.get(info.sessionId);
    if (t && t.term.hasSelection()) {
      const sel = t.term.getSelection();
      if (sel && sel.trim().length > 0) {
        void navigator.clipboard.writeText(sel).catch(() => {});
      }
    }
  });

  // 极客右键智能上下文菜单
  slot.addEventListener('paste', (event) => {
    const data = event.clipboardData;
    const text = data?.getData('text/plain') || data?.getData('text') || '';
    if (!pasteNeedsConfirm(text)) return;
    event.preventDefault();
    event.stopPropagation();
    confirmMultilinePaste(info.sessionId, text);
  }, true);
  slot.addEventListener('contextmenu', (e: MouseEvent) => {
    e.preventDefault();
    if (activeId !== info.sessionId) {
      selectTab(info.sessionId);
    }
    showTerminalContextMenu(e.clientX, e.clientY, info.sessionId);
  });

  stage.appendChild(slot);

  const term = new Terminal({
    fontFamily: currentTermFont(),
    fontSize,
    fontWeight: 400,
    fontWeightBold: 600,
    lineHeight: 1.15,
    letterSpacing: 0,
    cursorBlink: true,
    cursorStyle: 'bar',
    cursorWidth: 2,
    // 本地管道终端开启换行归位；远端 SSH PTY 自己发 CR，不能再转换以免打乱网格
    convertEol: info.kind === 'local',
    scrollback: 8000,
    theme: termTheme(),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const arrows = createArrowRepeat(term, info.kind);
  term.onRender(arrows.rendered);
  term.attachCustomKeyEventHandler((event: KeyboardEvent) => {
    // 只丢弃尚未看到上一步移动时的自动重复事件，避免按键在网络中积压。
    if (!arrows.allow(event)) {
      event.preventDefault();
      return false;
    }
    if (event.type !== 'keydown') {
      return true;
    }
    if (event.ctrlKey || event.metaKey) {
      const lower = event.key.toLowerCase();
      if (event.key === 'PageUp' || event.key === 'PageDown' || event.key === '\\' || lower === 'f' || lower === 'v') {
        return false;
      }
      if (lower === 'c' && !event.shiftKey && term.hasSelection()) {
        const sel = term.getSelection();
        if (sel) {
          void navigator.clipboard.writeText(sel).catch(() => {});
          term.clearSelection();
        }
        return false;
      }
    }
    return true;
  });
  term.open(slot);
  const sourceId = info.sessionId;
  const dataSub = term.onData((data) => {
    dispatchInput(inputRecipients(sourceId), data);
  });
  const output = createTerminalOutput(term, info.kind === 'ssh' ? 'ssh' : 'local');
  tabs.set(info.sessionId, { info, term, output, fit, slot, metrics: null, closed: false, dataSub, lastResize: null });
  treeCtrl.render();
  selectTab(info.sessionId);
}

function isTerminalViewActive(): boolean {
  const viewTerm = document.getElementById('view-terminal');
  return Boolean(viewTerm && viewTerm.classList.contains('active'));
}

function fitTab(tab: TabState): void {
  if (!shouldMeasureTerminal(isTerminalViewActive(), tab.slot.classList.contains('hidden'))) return;

  const stage = document.getElementById('terminal-stage');
  if (!stage || stage.clientWidth < 100 || stage.clientHeight < 50) return;

  tab.fit.fit();
  const next = resizeIfChanged(tab.lastResize, tab.term.cols, tab.term.rows);
  if (!next || tab.closed || ws.readyState !== WebSocket.OPEN) return;
  tab.lastResize = next;
  ws.send(JSON.stringify({ type: 'term:resize', sessionId: tab.info.sessionId, cols: next.cols, rows: next.rows }));
}

function measureGrid(): { cols: number; rows: number } {
  const stage = document.getElementById('terminal-stage');
  if (!stage) return { cols: 100, rows: 28 };

  // 若已有活跃终端，直接复用其实际尺寸，避免向舞台注入临时 DOM 引起 Flex 布局抖动
  if (activeId) {
    const activeTab = tabs.get(activeId);
    if (activeTab && activeTab.term.cols >= 20 && activeTab.term.rows >= 5) {
      return { cols: activeTab.term.cols, rows: activeTab.term.rows };
    }
  }

  // 根据当前舞台可用几何像素估算标准字符网格（字符宽约 8.5px，行高约 17px）
  const stageWidth = stage.clientWidth;
  const stageHeight = stage.clientHeight;
  if (stageWidth > 100 && stageHeight > 50) {
    const estCols = Math.max(40, Math.min(300, Math.floor((stageWidth - 28) / 8.5)));
    const estRows = Math.max(10, Math.min(150, Math.floor((stageHeight - 24) / 17)));
    return { cols: estCols, rows: estRows };
  }

  return { cols: 100, rows: 28 };
}

function updateNavHostBadge(tab: TabState | undefined): void {
  const dot = document.getElementById('nav-host-dot');
  const aliasEl = document.getElementById('nav-host-alias');
  const ipEl = document.getElementById('nav-host-ip');
  if (!dot || !aliasEl || !ipEl) return;

  if (!tab) {
    dot.className = 'status-dot disconnected';
    aliasEl.textContent = '未连接主机';
    ipEl.textContent = '';
    return;
  }

  const who = tab.info.kind === 'local' ? '本机终端' : `${tab.info.username}@${tab.info.host}`;
  if (tab.closed) {
    dot.className = 'status-dot closed';
    aliasEl.textContent = tab.info.kind === 'local' ? '本机终端' : tab.info.alias;
    ipEl.textContent = `${who} 已断开`;
  } else {
    dot.className = 'status-dot connected';
    aliasEl.textContent = tab.info.kind === 'local' ? '本机终端' : tab.info.alias;
    ipEl.textContent = who;
  }
}

function updateSessionContext(): void {
  const el = document.getElementById('session-context');
  const tab = activeId ? tabs.get(activeId) : undefined;
  updateNavHostBadge(tab);
  if (!el) return;
  if (!tab) {
    el.textContent = '没有选中的会话';
    return;
  }
  const who = tab.info.kind === 'local' ? '本机终端' : `${tab.info.username}@${tab.info.host}`;
  let text = tab.closed ? `${who} · 已断开` : who;
  if (currentView === 'sftp' && tab.info.kind === 'ssh' && !tab.closed) {
    text += ` · ${sftpCtrl.currentPath()}`;
  }
  el.textContent = text;
}

function setViewTab(id: string, selected: boolean): void {
  const btn = document.getElementById(id);
  btn?.classList.toggle('active', selected);
  btn?.setAttribute('aria-selected', selected ? 'true' : 'false');
}

let isSftpSideSplit = false;

function toggleSftpSideSplit(force?: boolean): void {
  isSftpSideSplit = force !== undefined ? force : !isSftpSideSplit;
  if (isSftpSideSplit && currentView !== 'terminal') {
    switchView('terminal');
    return;
  }
  applySplitVisibility();
}

function applySplitVisibility(): void {
  const vis = resolveSplitVisibility({
    sftpSideSplit: isSftpSideSplit,
    currentView,
  });

  const viewStack = document.querySelector('.view-stack');
  const viewTerm = document.getElementById('view-terminal');
  const viewSftp = document.getElementById('view-sftp');
  const viewMon = document.getElementById('view-monitor');
  const actionText = document.getElementById('sftp-split-action-text');
  const splitIcon = document.getElementById('sftp-split-icon');
  const navSplitBtn = document.getElementById('nav-btn-split-toggle');

  if (actionText) actionText.textContent = vis.menuActionText;
  if (splitIcon) splitIcon.textContent = isSftpSideSplit ? '✕' : '◫';

  const isSplitActiveInView = vis.isSplitActive && currentView === 'terminal';
  viewStack?.classList.toggle('split-term-sftp', isSplitActiveInView);

  if (navSplitBtn) {
    navSplitBtn.classList.toggle('active', isSplitActiveInView);
    navSplitBtn.title = isSplitActiveInView
      ? '关闭并排分屏，还原单屏终端 (Ctrl+\\)'
      : '一键并排分屏：在右侧同屏展示文件管理 (Ctrl+\\)';
  }

  if (isSplitActiveInView) {
    viewTerm?.classList.add('active');
    viewSftp?.classList.add('active');
    viewMon?.classList.remove('active');
    setViewTab('nav-btn-terminal', true);
    setViewTab('nav-btn-sftp', true);
    setViewTab('nav-btn-monitor', false);
    sftpCtrl.syncSession();
  } else {
    viewTerm?.classList.toggle('active', vis.showTerminal);
    viewSftp?.classList.toggle('active', vis.showSftp);
    viewMon?.classList.toggle('active', vis.showMonitor);
    setViewTab('nav-btn-terminal', currentView === 'terminal');
    setViewTab('nav-btn-sftp', currentView === 'sftp');
    setViewTab('nav-btn-monitor', currentView === 'monitor');
  }

  requestAnimationFrame(() => {
    fitVisibleTabs();
    if (activeId) {
      const tab = tabs.get(activeId);
      if (tab && !tab.closed) {
        tab.term.focus();
        tab.term.refresh(0, tab.term.rows - 1);
      }
    }
  });
}

function switchView(view: ViewMode): void {
  currentView = view;
  document.querySelector('.app')?.setAttribute('data-view', view);
  applySplitVisibility();

  if (view === 'sftp' || (view === 'terminal' && isSftpSideSplit)) {
    sftpCtrl.syncSession();
  } else if (view === 'monitor') {
    const tab = activeId ? tabs.get(activeId) : undefined;
    showMetricsFor(tab);
  }
  updateSessionContext();
  syncMetricsWatch();
}

function showMetricsFor(tab: TabState | undefined): void {
  if (!tab || tab.closed || tab.info.kind !== 'ssh') {
    monCtrl.renderMetrics(null, 'idle');
    return;
  }
  monCtrl.renderMetrics(tab.metrics, tab.metrics ? 'live' : 'sampling');
}

function markClosed(sessionId: string): void {
  const tab = tabs.get(sessionId);
  if (!tab || tab.closed) return;
  tab.closed = true;
  broadcastChecked.delete(sessionId);
  // 断开提示也要排在最后一批远端回显之后。
  void tab.output(new TextEncoder().encode('\r\n\x1b[33m[会话已断开]\x1b[0m\r\n'));
  if (activeId === sessionId) {
    showMetricsFor(tab);
    sftpCtrl.syncSession();
    updateSessionContext();
    syncMetricsWatch();
  }
  renderTabs();
}

function setSplitMode(mode: SplitMode): void {
  if (mode !== 'single' && tabs.size < 2) {
    showToast('分屏需要至少打开 2 个终端会话');
    return;
  }
  currentSplitMode = mode;
  updateSplitControls();
  updateSplitLayout();
}

function updateSplitControls(): void {
  document.getElementById('split-single')?.classList.toggle('active', currentSplitMode === 'single');
  document.getElementById('split-horizontal')?.classList.toggle('active', currentSplitMode === 'horizontal');
  document.getElementById('split-vertical')?.classList.toggle('active', currentSplitMode === 'vertical');
}

function fitVisibleTabs(): void {
  if (!isTerminalViewActive()) return;
  if (activeId) {
    const tab = tabs.get(activeId);
    if (tab) fitTab(tab);
  }
  if (currentSplitMode !== 'single' && secondaryId && secondaryId !== activeId) {
    const secTab = tabs.get(secondaryId);
    if (secTab) fitTab(secTab);
  }
}

function updateSplitLayout(): void {
  const stageEl = document.getElementById('terminal-stage');
  if (!stageEl) return;

  if (currentSplitMode !== 'single' && tabs.size < 2) {
    currentSplitMode = 'single';
    updateSplitControls();
  }

  if (currentSplitMode !== 'single') {
    if (!secondaryId || !tabs.has(secondaryId) || secondaryId === activeId) {
      const other = Array.from(tabs.keys()).find((id) => id !== activeId);
      secondaryId = other ?? null;
    }
  } else {
    secondaryId = null;
  }

  if (currentSplitMode !== 'single' && !secondaryId) {
    currentSplitMode = 'single';
    updateSplitControls();
  }

  stageEl.classList.toggle('split-h', currentSplitMode === 'horizontal');
  stageEl.classList.toggle('split-v', currentSplitMode === 'vertical');

  for (const [id, tab] of tabs) {
    const isPrimary = id === activeId;
    const isSecondary = currentSplitMode !== 'single' && id === secondaryId;
    const isVisible = isPrimary || isSecondary;

    tab.slot.classList.toggle('hidden', !isVisible);
    tab.slot.classList.toggle('active-pane', isPrimary);

    if (isVisible) {
      fitTab(tab);
      if (isPrimary) {
        if (currentView === 'terminal') tab.term.focus();
        showMetricsFor(tab);
      }
    }
  }

  renderTabs();
  sftpCtrl.syncSession();
}

function selectTab(sessionId: string | null): void {
  if (!sessionId) {
    activeId = null;
    secondaryId = null;
    currentSplitMode = 'single';
    updateSplitControls();
    showIdleEmpty();
    monCtrl.renderMetrics(null, 'idle');
    renderTabs();
    sftpCtrl.syncSession();
    updateSessionContext();
    syncMetricsWatch();
    return;
  }

  const chosen = tabs.get(sessionId);
  if (chosen?.info.hostId) markSelectedHost(chosen.info.hostId);

  document.getElementById('term-empty')?.classList.add('hidden');

  if (currentSplitMode !== 'single') {
    if (sessionId === secondaryId) {
      const prevActive = activeId;
      activeId = sessionId;
      secondaryId = prevActive;
    } else {
      activeId = sessionId;
      if (secondaryId === activeId) {
        const other = Array.from(tabs.keys()).find((id) => id !== activeId);
        secondaryId = other ?? null;
      }
    }
    updateSplitLayout();
  } else {
    activeId = sessionId;
    secondaryId = null;
    for (const [id, tab] of tabs) {
      const isAct = id === activeId;
      tab.slot.classList.toggle('hidden', !isAct);
      tab.slot.classList.toggle('active-pane', isAct);
      if (isAct) {
        fitTab(tab);
        if (currentView === 'terminal') {
          tab.term.focus();
        }
        showMetricsFor(tab);
      }
    }
    renderTabs();
    sftpCtrl.syncSession();
  }
  updateSessionContext();
  syncMetricsWatch();
}

function cycleTab(direction: 'next' | 'prev'): void {
  const tabIds = Array.from(tabs.keys());
  if (tabIds.length <= 1) return;
  const currentIdx = activeId ? tabIds.indexOf(activeId) : -1;
  let targetIdx: number;
  if (direction === 'next') {
    targetIdx = currentIdx >= 0 ? (currentIdx + 1) % tabIds.length : 0;
  } else {
    targetIdx = currentIdx >= 0 ? (currentIdx - 1 + tabIds.length) % tabIds.length : tabIds.length - 1;
  }
  selectTab(tabIds[targetIdx]);
}

function broadcastOn(): boolean {
  return (document.getElementById('broadcast-toggle') as HTMLInputElement | null)?.checked ?? false;
}

function renderTabs(): void {
  const bar = document.getElementById('tabs') as HTMLElement;
  bar.textContent = '';
  for (const [id, tab] of tabs) {
    const isPrimary = id === activeId;
    const isSecondary = currentSplitMode !== 'single' && id === secondaryId;
    const chip = document.createElement('div');
    chip.className = `tab-chip${isPrimary ? ' active' : ''}${tab.closed ? ' closed' : ''}`;
    chip.dataset.id = id;
    chip.setAttribute('role', 'tab');
    chip.setAttribute('aria-selected', isPrimary ? 'true' : 'false');
    if (broadcastOn() && !tab.closed) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'tab-bcast';
      const isCurrent = id === activeId;
      const local = tab.info.kind === 'local';
      box.title = isCurrent
        ? '当前终端总会收到'
        : local
          ? '勾选后，广播才会进入这个本机终端'
          : '勾选后，广播会进入这个会话';
      box.checked = isCurrent || broadcastChecked.has(id);
      box.disabled = isCurrent;
      box.addEventListener('click', (event) => event.stopPropagation());
      box.addEventListener('change', () => {
        if (box.checked) broadcastChecked.add(id);
        else broadcastChecked.delete(id);
      });
      chip.appendChild(box);
    }
    const dot = document.createElement('span');
    dot.className = 'tab-dot';
    const label = document.createElement('span');
    label.textContent = tab.info.kind === 'local' ? '本机' : (sessionTabLabels().get(id) ?? tab.info.alias);
    chip.append(dot, label);

    if (currentSplitMode !== 'single') {
      if (isPrimary) {
        const badge = document.createElement('span');
        badge.className = 'pane-badge primary';
        badge.textContent = '主屏';
        chip.appendChild(badge);
      } else if (isSecondary) {
        const badge = document.createElement('span');
        badge.className = 'pane-badge secondary';
        badge.textContent = '副屏';
        chip.appendChild(badge);
      }
    }

    if (tab.closed && tab.info.kind === 'ssh' && tab.info.hostId) {
      const reconnect = document.createElement('button');
      reconnect.type = 'button';
      reconnect.className = 'tab-reconnect';
      reconnect.textContent = '重连';
      const closedId = id;
      reconnect.addEventListener('click', (event) => {
        event.stopPropagation();
        void reconnectClosedTab(closedId);
      });
      chip.appendChild(reconnect);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', '关闭会话');
    closeBtn.style.padding = '0 4px';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); void closeTab(id); });
    chip.appendChild(closeBtn);
    chip.addEventListener('click', () => selectTab(id));
    bar.appendChild(chip);
  }
  for (const [hostId, pending] of pendingConnections) {
    const chip = document.createElement('div');
    chip.className = 'tab-chip connecting active';
    const dot = document.createElement('span');
    dot.className = 'tab-dot spin';
    const label = document.createElement('span');
    label.textContent = `${pending.alias}（${pending.detail}）`;
    chip.append(dot, label);
    if (!pending.cancelled) {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'tab-reconnect';
      cancel.textContent = '取消';
      cancel.addEventListener('click', (event) => {
        event.stopPropagation();
        cancelConnect(hostId);
      });
      chip.appendChild(cancel);
    }
    bar.appendChild(chip);
  }
}

async function disposeTab(sessionId: string, selectFallback: boolean): Promise<void> {
  const tab = tabs.get(sessionId);
  if (!tab) return;
  const existingAiTimer = aiTabTimerMap.get(sessionId);
  if (existingAiTimer) {
    clearTimeout(existingAiTimer);
    aiTabTimerMap.delete(sessionId);
  }
  try {
    await webApi.closeSession(sessionId);
  } catch {
    // 会话可能已经在服务端断开。
  }
  tab.dataSub.dispose();
  pendingTermChunks.delete(sessionId);
  pendingTermBytes.delete(sessionId);
  if (pendingTermChunks.size === 0 && pendingTermTimer !== null) {
    window.clearTimeout(pendingTermTimer);
    pendingTermTimer = null;
  }
  tab.term.dispose();
  tab.slot.remove();
  tabs.delete(sessionId);
  broadcastChecked.delete(sessionId);
  if (secondaryId === sessionId) secondaryId = null;
  if (tabs.size < 2 && currentSplitMode !== 'single') {
    currentSplitMode = 'single';
    updateSplitControls();
    document.getElementById('terminal-stage')?.classList.remove('split-h', 'split-v');
  }
  treeCtrl.render();
  if (activeId === sessionId) {
    if (selectFallback) selectTab(Array.from(tabs.keys()).pop() ?? null);
    else {
      activeId = null;
      renderTabs();
      updateSessionContext();
      if (tabs.size === 0) showIdleEmpty();
    }
  } else if (selectFallback) {
    updateSplitLayout();
  } else {
    renderTabs();
  }
  syncMetricsWatch();
}

async function closeTab(sessionId: string): Promise<void> {
  await disposeTab(sessionId, true);
}

function jumpPhrase(hostId: string): string {
  const host = treeCtrl.hosts.find((item) => item.id === hostId);
  if (!host?.jumpHostId) return '';
  const jump = treeCtrl.hosts.find((item) => item.id === host.jumpHostId);
  return jump ? `经跳板机 ${jump.alias}` : '经跳板机';
}

function showIdleEmpty(): void {
  const el = document.getElementById('term-empty');
  if (!el) return;
  el.classList.remove('hidden');
  el.replaceChildren();
  const title = document.createElement('p');
  title.className = 'empty-kicker';
  title.textContent = '没有打开的终端';
  const sub = document.createElement('p');
  sub.textContent = '双击左侧主机，或使用上方「本机终端」。';
  el.append(title, sub);
}

function showConnectEmpty(title: string, sub: string, isError = false): void {
  if (tabs.size > 0) return;
  const el = document.getElementById('term-empty');
  if (!el) return;
  el.classList.remove('hidden');
  el.replaceChildren();
  const heading = document.createElement('p');
  heading.className = 'empty-kicker';
  heading.textContent = title;
  const detail = document.createElement('p');
  if (isError) detail.className = 'empty-error';
  detail.textContent = sub;
  el.append(heading, detail);
}

function cancelConnect(hostId: string): void {
  const pending = pendingConnections.get(hostId);
  if (!pending || pending.cancelled) return;
  pending.cancelled = true;
  pending.detail = '正在取消';
  cancelledHostIds.add(hostId);
  pending.abort.abort();
  renderTabs();
  treeCtrl.render();
}

function sessionTabLabels(): Map<string, string> {
  return tabLabels(Array.from(tabs.values()).map((tab) => ({
    id: tab.info.sessionId,
    alias: tab.info.alias,
    hostId: tab.info.hostId ?? null,
  })));
}

async function reconnectClosedTab(sessionId: string): Promise<void> {
  const tab = tabs.get(sessionId);
  const hostId = tab?.info.hostId;
  if (!tab?.closed || !hostId) return;
  if (pendingConnections.has(hostId)) return;
  await disposeTab(sessionId, true);
  await openSshTab(hostId, currentView === 'terminal', 'another');
}

async function openSshTab(hostId: string, showTerminal: boolean, intent: SessionOpenIntent = 'reuse'): Promise<void> {
  const plan = planSessionOpen(
    hostId,
    Array.from(tabs.values()).map((tab) => ({
      id: tab.info.sessionId,
      hostId: tab.info.hostId ?? null,
      closed: tab.closed,
    })),
    pendingConnections.has(hostId),
    intent,
  );
  const steps = sessionOpenSteps(plan);
  if (steps[0] === 'focus' && plan.focusId) {
    selectTab(plan.focusId);
    return;
  }
  if (!steps.includes('connect')) return;

  cancelledHostIds.delete(hostId);
  const host = treeCtrl.hosts.find((item) => item.id === hostId);
  const alias = host?.alias ?? '远程主机';
  const via = jumpPhrase(hostId);
  const detail = via ? `正在连接，${via}` : '正在连接';
  const abort = new AbortController();
  pendingConnections.set(hostId, { alias, detail, abort, cancelled: false });
  hostErrors.delete(hostId);
  selectedHostId = hostId;
  if (showTerminal) switchView('terminal');
  const target = host ? `${host.username}@${host.host}:${host.port}` : alias;
  showConnectEmpty(`正在连接 ${alias}`, via ? `${target} · ${via}` : target);
  renderTabs();
  treeCtrl.render();

  try {
    if (steps.includes('dispose') && plan.disposeId) {
      await disposeTab(plan.disposeId, true);
      if (abort.signal.aborted || pendingConnections.get(hostId)?.cancelled) {
        pendingConnections.delete(hostId);
        cancelledHostIds.delete(hostId);
        renderTabs();
        treeCtrl.render();
        if (tabs.size === 0) showIdleEmpty();
        return;
      }
    }
    const grid = measureGrid();
    const info = (await webApi.openSession({ kind: 'ssh', hostId, cols: grid.cols, rows: grid.rows }, abort.signal)) as ConnectInfo & { hostId?: string };
    if (!info.hostId) info.hostId = hostId;
    const pending = pendingConnections.get(hostId);
    if (pending?.cancelled || cancelledHostIds.has(hostId) || abort.signal.aborted) {
      pendingConnections.delete(hostId);
      cancelledHostIds.delete(hostId);
      await webApi.closeSession(info.sessionId).catch(() => undefined);
      renderTabs();
      treeCtrl.render();
      if (tabs.size === 0) showIdleEmpty();
      return;
    }
    pendingConnections.delete(hostId);
    hostErrors.delete(hostId);
    createTermInstance(info);
    const tab = tabs.get(info.sessionId);
    if (tab) requestAnimationFrame(() => fitTab(tab));
  } catch (err) {
    const pending = pendingConnections.get(hostId);
    pendingConnections.delete(hostId);
    if (abort.signal.aborted || pending?.cancelled) {
      renderTabs();
      treeCtrl.render();
      if (tabs.size === 0) showIdleEmpty();
      return;
    }
    const raw = err instanceof Error ? err.message : '连接失败';
    const message = via && !raw.includes('跳板') ? `${via} 连接失败：${raw}` : raw;
    hostErrors.set(hostId, message);
    showConnectEmpty(`连接 ${alias} 失败`, message, true);
    showToast(message, 'error');
    renderTabs();
    treeCtrl.render();
  }
}

let findNeedle = '';
let findSessionId: string | null = null;
let findCursor = -1;
let findHits: Array<{ row: number; col: number }> = [];

function setFindCount(text: string, title = ''): void {
  const el = document.getElementById('search-count');
  if (!el) return;
  el.textContent = text;
  el.title = title;
}

function collectHits(tab: TabState, needle: string): Array<{ row: number; col: number }> {
  const hits: Array<{ row: number; col: number }> = [];
  const buf = tab.term.buffer.active;
  const lowered = needle.toLowerCase();
  for (let row = 0; row < buf.length; row += 1) {
    const line = (buf.getLine(row)?.translateToString() ?? '').toLowerCase();
    let from = 0;
    while (from < line.length) {
      const col = line.indexOf(lowered, from);
      if (col === -1) break;
      hits.push({ row, col });
      from = col + Math.max(1, lowered.length);
    }
  }
  return hits;
}

function findInActiveTerm(needle: string, forward = true): void {
  const trimmed = needle.trim();
  if (!activeId || !trimmed) {
    setFindCount('');
    return;
  }
  const tab = tabs.get(activeId);
  if (!tab) return;
  if (trimmed !== findNeedle || activeId !== findSessionId) {
    findNeedle = trimmed;
    findSessionId = activeId;
    findHits = collectHits(tab, trimmed);
    findCursor = -1;
  }
  if (!findHits.length) {
    setFindCount('0/0', '没有匹配');
    return;
  }
  const previous = findCursor;
  findCursor = nextFindIndex(findCursor, findHits.length, forward);
  const hit = findHits[findCursor];
  if (!hit) return;
  tab.term.scrollToLine(Math.max(0, hit.row - 3));
  tab.term.select(hit.col, hit.row, trimmed.length);
  const wrapped = previous >= 0 && ((forward && findCursor < previous) || (!forward && findCursor > previous));
  setFindCount(`${findCursor + 1}/${findHits.length}`, wrapped ? '已从另一头继续' : '');
}

function closeFind(): void {
  document.getElementById('search-bar')?.classList.add('hidden');
  if (currentView === 'terminal' && activeId) tabs.get(activeId)?.term.focus();
}

function openFind(): void {
  switchView('terminal');
  const bar = document.getElementById('search-bar');
  bar?.classList.remove('hidden');
  const input = document.getElementById('search-input') as HTMLInputElement | null;
  input?.focus();
  input?.select();
}

function bindGlobalUi(): void {
  // 核心三合一全局视图切换
  document.getElementById('nav-btn-terminal')?.addEventListener('click', () => switchView('terminal'));
  document.getElementById('nav-btn-sftp')?.addEventListener('click', () => switchView('sftp'));
  document.getElementById('nav-btn-monitor')?.addEventListener('click', () => switchView('monitor'));

  // 文件 Tab 右键分屏联动与快捷菜单
  const navBtnSftp = document.getElementById('nav-btn-sftp');
  const navSftpMenu = document.getElementById('nav-sftp-menu');
  const sftpSplitToggleItem = document.getElementById('sftp-split-toggle-item');
  const sftpSplitClose = document.getElementById('sftp-split-close');

  navBtnSftp?.addEventListener('contextmenu', (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const actionText = document.getElementById('sftp-split-action-text');
    const splitIcon = document.getElementById('sftp-split-icon');
    if (actionText) actionText.textContent = isSftpSideSplit ? '关闭右侧文件分屏' : '在右侧分屏打开文件';
    if (splitIcon) splitIcon.textContent = isSftpSideSplit ? '✕' : '◫';
    navSftpMenu?.classList.toggle('hidden');
  });

  sftpSplitToggleItem?.addEventListener('click', () => {
    navSftpMenu?.classList.add('hidden');
    toggleSftpSideSplit();
  });

  sftpSplitClose?.addEventListener('click', () => {
    toggleSftpSideSplit(false);
  });

  window.addEventListener('click', (e: MouseEvent) => {
    if (!navSftpMenu?.contains(e.target as Node) && e.target !== navBtnSftp) {
      navSftpMenu?.classList.add('hidden');
    }
  });

  const navBtnSplitToggle = document.getElementById('nav-btn-split-toggle');
  navBtnSplitToggle?.addEventListener('click', () => {
    toggleSftpSideSplit();
  });

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      navSftpMenu?.classList.add('hidden');
    } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
      e.preventDefault();
      toggleSftpSideSplit();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'PageUp' || e.key === 'PageDown')) {
      e.preventDefault();
      cycleTab(e.key === 'PageDown' ? 'next' : 'prev');
    }
  });

  // 顶部导航：悬浮运维动作下拉及 Tab 切换
  const navOpsToggle = document.getElementById('nav-ops-toggle');
  const navOpsMenu = document.getElementById('nav-ops-menu');
  const tabSnippets = document.getElementById('ops-tab-snippets');
  const tabHistory = document.getElementById('ops-tab-history');
  const viewSnippets = document.getElementById('ops-view-snippets');
  const viewHistory = document.getElementById('ops-view-history');

  function switchOpsTab(tab: 'snippets' | 'history') {
    tabSnippets?.classList.toggle('active', tab === 'snippets');
    tabSnippets?.setAttribute('aria-selected', tab === 'snippets' ? 'true' : 'false');
    tabHistory?.classList.toggle('active', tab === 'history');
    tabHistory?.setAttribute('aria-selected', tab === 'history' ? 'true' : 'false');
    viewSnippets?.classList.toggle('active', tab === 'snippets');
    viewHistory?.classList.toggle('active', tab === 'history');
    if (tab === 'history') {
      void monCtrl.refreshHistory();
    }
  }

  tabSnippets?.addEventListener('click', (e) => {
    e.stopPropagation();
    switchOpsTab('snippets');
  });
  document.getElementById('snippet-filter')?.addEventListener('input', (e) => {
    quickOpsQuery = (e.target as HTMLInputElement).value;
    paintQuickOps();
  });
  tabHistory?.addEventListener('click', (e) => {
    e.stopPropagation();
    switchOpsTab('history');
  });

  navOpsToggle?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = navOpsMenu?.classList.toggle('hidden') === false;
    navOpsToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      moreWrap?.classList.remove('open');
      moreBtn?.setAttribute('aria-expanded', 'false');
      sftpCtrl.setTransferPanelOpen(false);
    }
    if (open && tabHistory?.classList.contains('active')) {
      void monCtrl.refreshHistory();
    }
  });
  const moreBtn = document.getElementById('nav-more');
  const moreWrap = moreBtn?.parentElement;
  moreBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = moreWrap?.classList.toggle('open') ?? false;
    moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      navOpsMenu?.classList.add('hidden');
      navOpsToggle?.setAttribute('aria-expanded', 'false');
      sftpCtrl.setTransferPanelOpen(false);
    }
  });
  window.addEventListener('click', (e) => {
    if (navOpsMenu && !navOpsMenu.classList.contains('hidden') && !navOpsMenu.contains(e.target as Node) && e.target !== navOpsToggle) {
      navOpsMenu.classList.add('hidden');
      navOpsToggle?.setAttribute('aria-expanded', 'false');
    }
    if (moreWrap?.classList.contains('open') && !moreWrap.contains(e.target as Node)) {
      moreWrap.classList.remove('open');
      moreBtn?.setAttribute('aria-expanded', 'false');
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && navOpsMenu && !navOpsMenu.classList.contains('hidden')) {
      navOpsMenu.classList.add('hidden');
    }
  });

  // 沉浸式窗口三钮与顶栏拖拽 (仅在桌面 Wry WebView 中展示；普通浏览器模式下隐藏避免死按钮)
  if (!(window as any).ipc) {
    document.querySelector('.window-controls')?.classList.add('hidden');
  }
  document.getElementById('win-min')?.addEventListener('click', () => {
    (window as any).ipc?.postMessage('min');
  });
  document.getElementById('win-max')?.addEventListener('click', () => {
    (window as any).ipc?.postMessage('max');
  });
  document.getElementById('win-close')?.addEventListener('click', () => {
    (window as any).ipc?.postMessage('close');
  });

  const globalNav = document.querySelector('.global-nav');
  globalNav?.addEventListener('mousedown', (e: Event) => {
    const mouseEvent = e as MouseEvent;
    if (mouseEvent.button !== 0) return;
    const target = mouseEvent.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('button, input, select, textarea, .segmented-control, .ops-menu, .transfer-popover, .transfer-dropdown-wrap, .nav-host-badge, .toggle-chip, .split-controls')) {
      return;
    }
    (window as any).ipc?.postMessage('drag');
  });

  globalNav?.addEventListener('dblclick', (e: Event) => {
    const target = (e as MouseEvent).target as HTMLElement | null;
    if (!target || target.closest('button, input, select, textarea, .segmented-control, .ops-menu, .transfer-popover, .transfer-dropdown-wrap, .nav-host-badge, .toggle-chip, .split-controls')) {
      return;
    }
    (window as any).ipc?.postMessage('max');
  });

  // 左侧栏收起 / 展开
  const sidebar = document.getElementById('sidebar');
  const sideToggleBtn = document.getElementById('sidebar-toggle-btn');
  sideToggleBtn?.addEventListener('click', () => {
    if (!sidebar) return;
    const isCollapsed = sidebar.classList.toggle('collapsed');
    sideToggleBtn.textContent = isCollapsed ? '▶' : '◀';
    sideToggleBtn.title = isCollapsed ? '展开左侧栏' : '收起左侧栏';
    sideToggleBtn.setAttribute('aria-label', sideToggleBtn.title);
    requestAnimationFrame(() => fitVisibleTabs());
  });

  // 顶部活动主机指示徽标点击联动切换至当前活跃终端
  document.getElementById('nav-host-badge')?.addEventListener('click', () => {
    if (activeId) switchView('terminal');
  });

  // 打开新终端（顶部栏与侧栏）
  let localOpenInFlight = false;
  const handleOpenLocal = async () => {
    if (!claimSingleFlight(localOpenInFlight)) return;
    localOpenInFlight = true;
    try {
      const grid = measureGrid();
      createTermInstance(await webApi.openSession({ kind: 'local', cols: grid.cols, rows: grid.rows }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '本机终端没有打开', 'error');
    } finally {
      localOpenInFlight = false;
    }
  };
  document.getElementById('new-tab-local')?.addEventListener('click', () => void handleOpenLocal());

  document.getElementById('split-single')?.addEventListener('click', () => setSplitMode('single'));
  document.getElementById('split-horizontal')?.addEventListener('click', () => setSplitMode('horizontal'));
  document.getElementById('split-vertical')?.addEventListener('click', () => setSplitMode('vertical'));
  document.getElementById('broadcast-toggle')?.addEventListener('change', () => {
    broadcastChecked.clear();
    if (broadcastOn()) {
      for (const id of seedBroadcastChecks(tabModels())) broadcastChecked.add(id);
    }
    renderTabs();
  });
  document.getElementById('open-tunnels')?.addEventListener('click', () => void monCtrl.openTunnelModal());
  document.getElementById('theme-toggle')?.addEventListener('click', async () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    syncThemeToggle();
    applyTermTheme();
    await webApi.updateSettings({ theme: next });
    moreWrap?.classList.remove('open');
  });
  document.getElementById('search-toggle')?.addEventListener('click', () => openFind());
  document.getElementById('search-close')?.addEventListener('click', () => closeFind());
  document.getElementById('search-prev')?.addEventListener('click', () => findInActiveTerm((document.getElementById('search-input') as HTMLInputElement).value, false));
  document.getElementById('search-next')?.addEventListener('click', () => findInActiveTerm((document.getElementById('search-input') as HTMLInputElement).value, true));
  document.getElementById('search-input')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    findInActiveTerm((event.target as HTMLInputElement).value, !event.shiftKey);
  });

  const setDlg = document.getElementById('settings-dialog') as HTMLDialogElement;
  const fontCombobox = document.getElementById('font-combobox');
  const fontFamilyInput = document.getElementById('set-font-family') as HTMLInputElement | null;
  const fontComboList = document.getElementById('font-combo-list');
  const fontComboMenu = document.getElementById('font-combo-menu');

  document.getElementById('open-settings')?.addEventListener('click', () => {
    closeFontMenu();
    // 每次从已保存值开始，避免取消或 Esc 关闭后再次提交草稿。
    if (fontFamilyInput) fontFamilyInput.value = fontFamily;
    const sizeInput = document.getElementById('set-font') as HTMLInputElement | null;
    if (sizeInput) sizeInput.value = String(fontSize);
    syncFontClearBtn();
    syncFontPreview();
    setDlg.showModal();
    void loadSystemFonts();
    moreWrap?.classList.remove('open');
  });
  setDlg.addEventListener('cancel', (e) => {
    if (fontMenuOpen) {
      e.preventDefault();
      closeFontMenu();
    }
  });
  setDlg.addEventListener('close', () => {
    closeFontMenu();
  });
  setDlg.addEventListener('mousedown', (e) => {
    if (fontMenuOpen && fontCombobox && !fontCombobox.contains(e.target as Node)) {
      closeFontMenu();
    }
  });

  fontFamilyInput?.addEventListener('click', () => {
    if (!fontMenuOpen) {
      fontQueryActive = false;
      openFontMenu(true);
    }
  });
  fontFamilyInput?.addEventListener('input', () => {
    fontQueryActive = true;
    syncFontClearBtn();
    syncFontPreview();
    if (!fontMenuOpen) {
      openFontMenu(false);
    } else {
      fontActiveIndex = -1;
      renderFontComboList(false);
    }
  });
  fontFamilyInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!fontMenuOpen) {
        fontQueryActive = false;
        openFontMenu(true);
      } else {
        updateFontComboActive(fontActiveIndex + 1, true);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!fontMenuOpen) {
        fontQueryActive = false;
        openFontMenu(true);
      } else {
        updateFontComboActive(fontActiveIndex < 0 ? fontVisibleItems.length - 1 : fontActiveIndex - 1, true);
      }
      return;
    }
    if (e.key === 'Enter' && fontMenuOpen && fontActiveIndex >= 0 && fontVisibleItems[fontActiveIndex]) {
      e.preventDefault();
      selectFontOption(fontVisibleItems[fontActiveIndex]);
      return;
    }
    if (e.key === 'Escape' && fontMenuOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeFontMenu();
    }
  });

  document.getElementById('toggle-font-menu')?.addEventListener('mousedown', (e) => e.preventDefault());
  document.getElementById('toggle-font-menu')?.addEventListener('click', () => {
    if (fontMenuOpen) {
      closeFontMenu();
    } else {
      fontQueryActive = false;
      openFontMenu(true);
      fontFamilyInput?.focus();
    }
  });
  document.getElementById('clear-font-family')?.addEventListener('mousedown', (e) => e.preventDefault());
  document.getElementById('clear-font-family')?.addEventListener('click', () => {
    if (!fontFamilyInput) return;
    fontFamilyInput.value = '';
    fontQueryActive = false;
    syncFontClearBtn();
    syncFontPreview();
    openFontMenu(false);
    fontFamilyInput.focus();
  });
  document.getElementById('reset-font-family')?.addEventListener('click', () => {
    if (!fontFamilyInput) return;
    fontFamilyInput.value = '';
    syncFontClearBtn();
    closeFontMenu();
  });
  fontComboMenu?.querySelectorAll<HTMLButtonElement>('.font-combo-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('mousedown', (e) => e.preventDefault());
    tabBtn.addEventListener('click', () => {
      const mode = tabBtn.dataset.fontFilter === 'mono' ? 'mono' : 'all';
      fontFilterMode = mode;
      fontComboMenu.querySelectorAll<HTMLButtonElement>('.font-combo-tab').forEach((btn) => {
        const active = btn.dataset.fontFilter === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      fontActiveIndex = -1;
      renderFontComboList(!fontQueryActive);
    });
  });
  fontComboList?.addEventListener('mousedown', (e) => {
    if ((e.target as HTMLElement | null)?.closest('.font-combo-item')) {
      e.preventDefault();
    }
  });
  fontComboList?.addEventListener('mousemove', (e) => {
    const item = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.font-combo-item');
    if (!item) return;
    const idx = Number(item.dataset.index);
    if (Number.isInteger(idx) && idx !== fontActiveIndex && fontVisibleItems[idx]) {
      updateFontComboActive(idx, true, false);
    }
  });
  fontComboList?.addEventListener('mouseleave', () => {
    syncFontPreview();
  });
  fontComboList?.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.font-combo-item');
    if (!item) return;
    const idx = Number(item.dataset.index);
    const chosen = fontVisibleItems[idx];
    if (chosen) selectFontOption(chosen);
  });
  document.getElementById('set-font')?.addEventListener('input', () => syncFontPreview());
  document.getElementById('check-update-btn')?.addEventListener('click', () => {
    moreWrap?.classList.remove('open');
    moreBtn?.setAttribute('aria-expanded', 'false');
    void updateCtrl.checkManually();
  });
  document.getElementById('cancel-settings')?.addEventListener('click', () => setDlg.close());
  document.getElementById('pick-download-dir')?.addEventListener('click', async () => {
    const dlInput = document.getElementById('set-download-dir') as HTMLInputElement | null;
    try {
      const initial = dlInput?.value.trim() || dlInput?.placeholder || undefined;
      const picked = await webApi.pickLocalDir(initial && !initial.startsWith('默认') ? initial : undefined);
      if (!picked.cancelled && picked.path && dlInput) {
        dlInput.value = picked.path;
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '选择目录失败', 'error');
    }
  });
  document.getElementById('reset-download-dir')?.addEventListener('click', () => {
    const dlInput = document.getElementById('set-download-dir') as HTMLInputElement | null;
    if (dlInput) dlInput.value = '';
  });
  document.getElementById('mcp-policy-btn')?.addEventListener('click', () => void cycleMcpPolicy());
  document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const dlInput = document.getElementById('set-download-dir') as HTMLInputElement | null;
      const fontFamilyInput = document.getElementById('set-font-family') as HTMLInputElement | null;
      const s = await webApi.updateSettings({
        theme: (document.getElementById('set-theme') as HTMLSelectElement).value as 'dark' | 'light',
        fontSize: Number((document.getElementById('set-font') as HTMLInputElement).value),
        fontFamily: fontFamilyInput ? fontFamilyInput.value.trim() : '',
        monitorIntervalMs: Number((document.getElementById('set-interval') as HTMLInputElement).value),
        showHiddenFiles: (document.getElementById('set-hidden') as HTMLInputElement).checked,
        downloadDir: dlInput ? dlInput.value.trim() : '',
        mcpPolicy: (document.getElementById('set-mcp-policy') as HTMLSelectElement).value as McpPolicy,
        mcpBlockDangerous: (document.getElementById('set-mcp-block-dangerous') as HTMLInputElement).checked,
      });
      fontSize = s.fontSize;
      fontFamily = s.fontFamily || '';
      document.documentElement.setAttribute('data-theme', s.theme);
      syncThemeToggle();
      applyTermTheme();
      sftpCtrl.setShowHidden(s.showHiddenFiles);
      const effDir = s.effectiveDownloadDir || s.downloadDir || '';
      sftpCtrl.setDownloadDir(effDir);
      if (dlInput) {
        dlInput.value = s.downloadDir || '';
        dlInput.placeholder = effDir || '默认使用系统下载目录 (Downloads)';
      }
      if (fontFamilyInput) fontFamilyInput.value = fontFamily;
      syncFontClearBtn();
      syncFontPreview();
      currentMcpPolicy = normalizeMcpPolicy(s.mcpPolicy);
      renderMcpPolicyPill(currentMcpPolicy);
      const resolvedFont = currentTermFont();
      for (const tab of tabs.values()) {
        tab.term.options.fontSize = fontSize;
        tab.term.options.fontFamily = resolvedFont;
        tab.lastResize = null;
      }
      fitVisibleTabs();
      setDlg.close();
      showToast('工作台设置已应用');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '设置没有保存', 'error');
    }
  });

  // Terminal Custom Context Menu Actions
  document.getElementById('ctx-copy')?.addEventListener('click', () => {
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    if (!activeId) return;
    const tab = tabs.get(activeId);
    if (tab && tab.term.hasSelection()) {
      const sel = tab.term.getSelection();
      void copyText(sel, `已复制 ${sel.length} 字符`);
    }
  });

  document.getElementById('ctx-paste')?.addEventListener('click', () => {
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    if (activeId) void handleTerminalPaste(activeId);
  });

  document.getElementById('ctx-copy-all')?.addEventListener('click', () => {
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    if (!activeId) return;
    const tab = tabs.get(activeId);
    if (!tab) return;
    const buf = tab.term.buffer.active;
    let text = '';
    for (let i = 0; i < buf.length; i++) {
      const line = buf.getLine(i);
      if (line) text += line.translateToString(true) + '\n';
    }
    void copyText(text.trimEnd(), '已复制当前终端全部内容');
  });

  document.getElementById('ctx-clear')?.addEventListener('click', () => {
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    sendInput(clearScreenInput());
  });

  document.getElementById('ctx-search')?.addEventListener('click', () => {
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    openFind();
  });

  document.getElementById('ctx-select-all')?.addEventListener('click', () => {
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    if (!activeId) return;
    tabs.get(activeId)?.term.selectAll();
  });

  window.addEventListener('click', (e) => {
    const menu = document.getElementById('terminal-context-menu');
    if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target as Node)) {
      menu.classList.add('hidden');
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const el = document.activeElement as HTMLElement | null;
    if (el?.closest('dialog')) return;
    document.getElementById('terminal-context-menu')?.classList.add('hidden');
    if (el?.closest('#search-bar')) {
      e.preventDefault();
      closeFind();
    }
  });
}

window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') return;
  const el = document.activeElement as HTMLElement | null;
  if (!el || el.closest('dialog')) return;
  if (!el.closest('#search-bar, #terminal-stage, .xterm')) return;
  e.preventDefault();
  openFind();
});

window.addEventListener('resize', () => {
  if (isTerminalViewActive()) fitVisibleTabs();
});
const stage = document.getElementById('terminal-stage');
if (stage && 'ResizeObserver' in window) {
  const observer = new ResizeObserver(() => {
    if (isTerminalViewActive()) fitVisibleTabs();
  });
  observer.observe(stage);
}
void document.fonts?.ready.then(() => {
  if (isTerminalViewActive()) fitVisibleTabs();
});

let currentMcpPolicy: McpPolicy = 'full';
let mcpPolicyBusy = false;

function normalizeMcpPolicy(value?: string): McpPolicy {
  if (value === 'readonly' || value === 'paused') return value;
  return 'full';
}

function renderMcpPolicyPill(policy: McpPolicy, loading = false): void {
  const btn = document.getElementById('mcp-policy-btn') as HTMLButtonElement | null;
  const label = document.getElementById('mcp-policy-label');
  if (!btn || !label) return;
  btn.classList.remove('policy-full', 'policy-readonly', 'policy-paused');
  btn.classList.add(`policy-${policy}`);
  btn.disabled = loading;
  if (loading) {
    label.textContent = 'AI: 切换中…';
    return;
  }
  const meta: Record<McpPolicy, { text: string; title: string }> = {
    full: { text: 'AI: 完整', title: 'AI MCP 完整托管模式（点击切换至只读保护）' },
    readonly: { text: 'AI: 只读', title: 'AI MCP 只读保护模式（拦截执行与写入；点击切换至急停暂停）' },
    paused: { text: 'AI: 已暂停', title: 'AI MCP 已急停暂停（拦截全部远端操作；点击恢复完整模式）' },
  };
  label.textContent = meta[policy].text;
  btn.title = meta[policy].title;
}

async function cycleMcpPolicy(): Promise<void> {
  if (mcpPolicyBusy) return;
  const next: McpPolicy = currentMcpPolicy === 'full' ? 'readonly' : currentMcpPolicy === 'readonly' ? 'paused' : 'full';
  mcpPolicyBusy = true;
  renderMcpPolicyPill(currentMcpPolicy, true);
  try {
    const saved = await webApi.updateSettings({ mcpPolicy: next });
    currentMcpPolicy = normalizeMcpPolicy(saved.mcpPolicy);
    const select = document.getElementById('set-mcp-policy') as HTMLSelectElement | null;
    if (select) select.value = currentMcpPolicy;
    const notice: Record<McpPolicy, string> = {
      full: 'MCP 已恢复「完整托管」模式',
      readonly: 'MCP 已切换「只读保护」模式（仅放行查看、搜索与下载）',
      paused: 'MCP 已「急停暂停」，所有远端操作均已拦截',
    };
    showToast(notice[currentMcpPolicy]);
  } catch (err) {
    showToast(err instanceof Error ? err.message : '切换 MCP 策略失败', 'error');
  } finally {
    mcpPolicyBusy = false;
    renderMcpPolicyPill(currentMcpPolicy, false);
  }
}

async function applySettings(): Promise<void> {
  const s = await webApi.getSettings();
  const nextFontFamily = s.fontFamily || '';
  const fontChanged = s.fontSize !== fontSize || nextFontFamily !== fontFamily;
  fontSize = s.fontSize;
  fontFamily = nextFontFamily;
  document.documentElement.setAttribute('data-theme', s.theme);
  syncThemeToggle();
  applyTermTheme();
  sftpCtrl.setShowHidden(s.showHiddenFiles);
  const effDir = s.effectiveDownloadDir || s.downloadDir || '';
  sftpCtrl.setDownloadDir(effDir);
  currentMcpPolicy = normalizeMcpPolicy(s.mcpPolicy);
  renderMcpPolicyPill(currentMcpPolicy);
  const theme = document.getElementById('set-theme') as HTMLSelectElement | null;
  const font = document.getElementById('set-font') as HTMLInputElement | null;
  const fontFamilyInput = document.getElementById('set-font-family') as HTMLInputElement | null;
  const interval = document.getElementById('set-interval') as HTMLInputElement | null;
  const hidden = document.getElementById('set-hidden') as HTMLInputElement | null;
  const dlInput = document.getElementById('set-download-dir') as HTMLInputElement | null;
  const policySel = document.getElementById('set-mcp-policy') as HTMLSelectElement | null;
  const dangerChk = document.getElementById('set-mcp-block-dangerous') as HTMLInputElement | null;
  if (theme) theme.value = s.theme;
  if (font) font.value = String(s.fontSize);
  if (fontFamilyInput) fontFamilyInput.value = fontFamily;
  syncFontPreview();
  if (interval) interval.value = String(s.monitorIntervalMs);
  if (hidden) hidden.checked = s.showHiddenFiles;
  if (dlInput) {
    dlInput.value = s.downloadDir || '';
    dlInput.placeholder = effDir || '默认使用系统下载目录 (Downloads)';
  }
  if (policySel) policySel.value = currentMcpPolicy;
  if (dangerChk) dangerChk.checked = s.mcpBlockDangerous !== false;
  // 只有字体相关设置真正变化才重设所有终端尺寸，避免主题/下载目录等变更触发无意义 resize 风暴。
  if (fontChanged) {
    const resolvedFont = currentTermFont();
    for (const tab of tabs.values()) {
      tab.term.options.fontSize = fontSize;
      tab.term.options.fontFamily = resolvedFont;
      tab.lastResize = null;
    }
    fitVisibleTabs();
  }
}

function mcpConfigs(url: string, token: string): { cursor: string; claude: string; codex: string } {
  const cursor = {
    mcpServers: {
      tianshell: {
        url,
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  };
  const claude = {
    mcpServers: {
      tianshell: {
        type: 'http',
        url,
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  };
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const codex = `[mcp_servers.tianshell]\nurl = "${esc(url)}"\nhttp_headers = { Authorization = "Bearer ${esc(token)}" }\n`;
  return { cursor: JSON.stringify(cursor, null, 2), claude: JSON.stringify(claude, null, 2), codex };
}

async function copyText(text: string, ok: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(ok);
  } catch {
    showToast('复制失败，请在对话框里手动选择', 'error');
  }
}

function renderMcpSyncResults(items: McpClientSyncItem[]): void {
  const box = document.getElementById('mcp-sync-results');
  if (!box) return;
  box.textContent = '';
  box.classList.remove('hidden');
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'mcp-sync-path';
    empty.textContent = '未在本机检测到 ~/.tiancode、~/.cursor、~/.claude 或 ~/.codex 目录，可手动复制下方配置。';
    box.appendChild(empty);
    return;
  }
  const labels: Record<string, string> = {
    created: '已创建',
    updated: '已更新',
    unchanged: '已是最新',
    error: '失败',
  };
  for (const item of items) {
    const row = document.createElement('div');
    row.className = `mcp-sync-row ${item.action === 'error' ? 'err' : 'ok'}`;
    const left = document.createElement('span');
    left.className = 'mcp-sync-path mono';
    left.textContent = `${item.client} · ${item.path}`;
    left.title = item.path;
    const badge = document.createElement('span');
    badge.className = 'mcp-sync-badge';
    badge.textContent = item.action === 'error' ? `失败：${item.error || '未知错误'}` : (labels[item.action] ?? item.action);
    row.append(left, badge);
    box.appendChild(row);
  }
}

async function writeCursorMcp(): Promise<void> {
  const btn = document.getElementById('write-cursor-mcp') as HTMLButtonElement | null;
  const origLabel = btn?.textContent ?? '一键同步全部已安装 AI 客户端';
  try {
    const ok = await confirmAction(
      '一键同步全部已安装的 AI 客户端 MCP 配置？',
      '将自动检测并原子更新本机 TianCode、Cursor、Claude Code (~/.claude.json) 与 Codex (~/.codex/config.toml) 中的 tianshell 配置，其余配置与注释保持原样。',
      '立即同步',
    );
    if (!ok) return;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '同步中…';
    }
    const { synced } = await webApi.syncAllMcp();
    renderMcpSyncResults(synced);
    if (!synced.length) {
      showToast('未检测到已安装的 AI 客户端目录，可手动复制配置');
      return;
    }
    const failed = synced.filter((s) => s.action === 'error');
    const summary = synced.map((s) => `${s.client}: ${s.action === 'error' ? '失败' : s.action === 'unchanged' ? '最新' : '已同步'}`).join('，');
    showToast(`同步完成 (${summary})`, failed.length ? 'error' : 'info');
  } catch (err) {
    showToast(err instanceof Error ? err.message : '同步 MCP 配置失败', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  }
}

async function showMcpDialog(): Promise<void> {
  const dlg = document.getElementById('mcp-dialog') as HTMLDialogElement;
  const info = await webApi.mcpInfo();
  const token = resolveClientToken();
  const configs = mcpConfigs(info.url, token);
  (document.getElementById('mcp-url') as HTMLInputElement).value = info.url;
  (document.getElementById('mcp-token') as HTMLInputElement).value = token;
  (document.getElementById('mcp-cursor') as HTMLTextAreaElement).value = configs.cursor;
  (document.getElementById('mcp-claude') as HTMLTextAreaElement).value = configs.claude;
  const codexEl = document.getElementById('mcp-codex') as HTMLTextAreaElement | null;
  if (codexEl) codexEl.value = configs.codex;
  document.getElementById('mcp-sync-results')?.classList.add('hidden');
  const status = document.getElementById('mcp-status');
  if (status) status.textContent = info.url.replace(/^https?:\/\//, '');
  dlg.showModal();
}

async function boot(): Promise<void> {
  bindGlobalUi();
  switchView('terminal');
  syncThemeToggle();
  updateSessionContext();
  document.getElementById('open-mcp')?.addEventListener('click', () => void showMcpDialog().catch((err: unknown) => {
    showToast(err instanceof Error ? err.message : '读不到 MCP 地址');
  }));
  document.getElementById('close-mcp')?.addEventListener('click', () => {
    (document.getElementById('mcp-dialog') as HTMLDialogElement).close();
  });
  document.getElementById('mcp-token-toggle')?.addEventListener('click', () => {
    const input = document.getElementById('mcp-token') as HTMLInputElement;
    const hidden = input.type === 'password';
    input.type = hidden ? 'text' : 'password';
    const btn = document.getElementById('mcp-token-toggle');
    if (btn) btn.textContent = hidden ? '隐藏' : '显示';
  });
  document.getElementById('mcp-token-copy')?.addEventListener('click', () => {
    void copyText((document.getElementById('mcp-token') as HTMLInputElement).value, '已复制令牌');
  });
  document.getElementById('copy-cursor')?.addEventListener('click', () => {
    void copyText((document.getElementById('mcp-cursor') as HTMLTextAreaElement).value, '已复制 Cursor 配置');
  });
  document.getElementById('write-cursor-mcp')?.addEventListener('click', () => {
    void writeCursorMcp();
  });
  document.getElementById('copy-claude')?.addEventListener('click', () => {
    void copyText((document.getElementById('mcp-claude') as HTMLTextAreaElement).value, '已复制 Claude Code 配置');
  });
  document.getElementById('copy-codex')?.addEventListener('click', () => {
    void copyText((document.getElementById('mcp-codex') as HTMLTextAreaElement).value, '已复制 Codex TOML 配置');
  });
  try {
    const info = await webApi.mcpInfo();
    const status = document.getElementById('mcp-status');
    if (status) status.textContent = info.url.replace(/^https?:\/\//, '');
  } catch {
    const status = document.getElementById('mcp-status');
    if (status) status.textContent = 'MCP 地址暂时读不到';
  }
  await refreshLive('disk');
  void renderQuickOpsBar();
  updateCtrl.scheduleStartupCheck();
}

void boot();
