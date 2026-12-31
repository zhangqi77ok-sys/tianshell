import type { SftpEntry, TransferTask } from '../shared/types.js';
import { webApi } from './api-client.js';
import { editorWriteGuard } from './session-logic.js';
import {
  chmodPrompt,
  computeChunkPlan,
  DEFAULT_PARALLEL_UPLOAD_CONCURRENCY,
  deletePrompt,
  editorSaveBlock,
  failedLoadEffect,
  filterTransferTasks,
  formatEta,
  formatSpeed,
  keepEditorOpen,
  PARALLEL_UPLOAD_THRESHOLD_BYTES,
  parseOctalMode,
  planUploads,
  shortenPathMiddle,
  shouldRefreshOnUploadDone,
  summarizeTransfers,
  type TransferFilter,
} from './sftp-logic.js';
import { resolveSftpHostState } from './sftp-split-logic.js';

interface TransferCardView {
  root: HTMLDivElement;
  sig: string;
  sub: HTMLDivElement;
  fill: HTMLDivElement;
  sizeSpan: HTMLSpanElement;
  statusSpan: HTMLSpanElement;
}

export interface SftpControllerDeps {
  getActiveSshId: () => string | null;
  getActiveSessionInfo?: () => {
    sessionId?: string;
    alias?: string;
    username?: string;
    host?: string;
    port?: number;
    closed?: boolean;
    kind?: string;
  } | null;
  onSyncTerminalPwd?: (dir: string) => void;
  toast: (msg: string, kind?: 'info' | 'error') => void;
  promptText: (title: string, defaultVal?: string) => Promise<string | null>;
  confirm: (title: string, body: string, okLabel?: string) => Promise<boolean>;
  onDirChange?: (dir: string) => void;
  onDownloadDirUpdated?: (downloadDir: string, effectiveDir: string) => void;
  onTransferPanelOpen?: () => void;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  return `${v.toFixed(1)} ${units[u]}`;
}

function getFileMeta(name: string, kind: 'dir' | 'file' | 'symlink'): { icon: string; cls: string } {
  if (kind === 'symlink') return { icon: '🔗', cls: 'file-link' };
  if (kind === 'dir') return { icon: '📁', cls: 'file-dir' };
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  switch (ext) {
    case 'sh': case 'bash': case 'zsh': case 'bat': case 'cmd': case 'ps1':
      return { icon: '⚡', cls: 'file-sh' };
    case 'conf': case 'config': case 'yaml': case 'yml': case 'json': case 'toml': case 'ini': case 'env': case 'xml':
      return { icon: '⚙️', cls: 'file-conf' };
    case 'tar': case 'gz': case 'zip': case 'tgz': case '7z': case 'rar': case 'xz': case 'bz2':
      return { icon: '📦', cls: 'file-archive' };
    case 'log': case 'out': case 'err':
      return { icon: '📝', cls: 'file-log' };
    case 'key': case 'pem': case 'pub': case 'crt': case 'cer': case 'p12':
      return { icon: '🔑', cls: 'file-key' };
    case 'py': case 'rs': case 'js': case 'ts': case 'go': case 'java': case 'c': case 'cpp': case 'h': case 'html': case 'css':
      return { icon: '💻', cls: 'file-code' };
    default:
      return { icon: '📄', cls: 'file-default' };
  }
}

export class SftpController {
  private currentDir = '/';
  private boundSession: string | null = null;
  private readonly sessionDirMap = new Map<string, string>();
  private showHidden = false;
  private lastSig = '';
  private loadTicket = 0;
  private editorTicket = 0;
  private readonly transfers = new Map<string, TransferTask>();
  private transferRenderScheduled = false;
  private editingPath: string | null = null;
  private editingSession: string | null = null;
  private editorSaving = false;
  private editorTruncated = false;
  private editorClosePending = false;
  private listedNames: string[] = [];
  private haveListing = false;
  private readonly dirCache = new Map<string, { list: SftpEntry[]; timestamp: number }>();
  private dirCacheEntries = 0;
  private static readonly CACHE_TTL_MS = 30_000;
  private static readonly MAX_CACHE_ENTRIES = 50;
  private static readonly MAX_CACHE_TOTAL_ENTRIES = 60_000;
  private static readonly FIRST_PAGE_SIZE = 200;
  private dataVersion = 0;
  private sortedCacheKey = '';
  private sortedCache: SftpEntry[] = [];
  private filterCacheKey = '';
  private filterCache: SftpEntry[] = [];
  private readonly nameLowerCache = new WeakMap<SftpEntry, string>();
  private static readonly NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

  private readonly filterInput = document.getElementById('sftp-filter') as HTMLInputElement | null;
  private readonly fileContextMenu = document.getElementById('sftp-file-context-menu') as HTMLDivElement | null;
  private readonly blankContextMenu = document.getElementById('sftp-blank-context-menu') as HTMLDivElement | null;
  private activeContextEntry: SftpEntry | null = null;
  private filterQuery = '';
  private filterTimer?: number;
  private currentEntries: SftpEntry[] = [];
  private sortField: 'name' | 'size' | 'mtime' = 'name';
  private sortOrder: 'asc' | 'desc' = 'asc';
  // 万项目录虚拟滚动：只渲染视口附近的行，其余用上下占位行撑起滚动条。
  private renderedEntries: SftpEntry[] = [];
  private virtualStart = -1;
  private virtualEnd = -1;
  private virtualScrollScheduled = false;
  private static readonly ROW_HEIGHT = 30;
  private static readonly OVERSCAN_ROWS = 6;
  private txCardCache = new Map<string, TransferCardView>();
  private txCardOrder: string[] = [];
  private txPills: Array<{ root: HTMLSpanElement; text: HTMLSpanElement; sig: string }> = [];

  private readonly pathInput = document.getElementById('sftp-path') as HTMLInputElement;
  private readonly breadcrumbsEl = document.getElementById('sftp-breadcrumbs') as HTMLDivElement;
  private readonly editPathBtn = document.getElementById('sftp-edit-path') as HTMLButtonElement;
  private readonly goBtn = document.getElementById('sftp-go') as HTMLButtonElement;
  private readonly archiveCurrentBtn = document.getElementById('sftp-archive-current') as HTMLButtonElement | null;
  private readonly archiveFastBtn = document.getElementById('sftp-archive-fast') as HTMLButtonElement | null;
  private readonly batchBar = document.getElementById('sftp-batch-bar') as HTMLDivElement | null;
  private readonly batchCountEl = document.getElementById('sftp-batch-count') as HTMLSpanElement | null;
  private readonly selectAllEl = document.getElementById('sftp-select-all') as HTMLInputElement | null;
  private readonly dragOverlay = document.getElementById('sftp-drag-overlay') as HTMLDivElement | null;
  private readonly dragTarget = document.getElementById('sftp-drag-target') as HTMLDivElement | null;
  private readonly bodyEl = document.getElementById('sftp-body') as HTMLTableSectionElement;
  private readonly tableEl = document.getElementById('sftp-table') as HTMLTableElement;
  private readonly emptyEl = document.getElementById('sftp-empty') as HTMLDivElement;
  private readonly wrapEl = document.getElementById('sftp-table-wrap') as HTMLDivElement;
  private readonly txListEl = document.getElementById('transfer-list') as HTMLDivElement;
  private readonly txSumEl = document.getElementById('transfer-summary') as HTMLElement;
  private readonly navTransferWrap = document.getElementById('nav-transfer-wrap') as HTMLDivElement | null;
  private readonly navTransferBtn = document.getElementById('nav-transfer-toggle') as HTMLButtonElement | null;
  private readonly navTransferBadge = document.getElementById('nav-transfer-badge') as HTMLSpanElement | null;
  private readonly transferPopover = document.getElementById('nav-transfer-panel') as HTMLDivElement | null;
  private readonly transferPopoverList = document.getElementById('transfer-popover-list') as HTMLDivElement | null;
  private readonly transferPopoverSpeed = document.getElementById('transfer-popover-speed') as HTMLSpanElement | null;
  private readonly transferDirPathEl = document.getElementById('transfer-dir-path') as HTMLSpanElement | null;
  private readonly selectedPaths = new Set<string>();
  private readonly activeUploads = new Map<string, { controller: AbortController; uploadId?: string; sid: string; path: string }>();
  private readonly retryableUploads = new Map<string, { sid: string; path: string; file: File; ensureParent: boolean; resumeId?: string }>();
  private readonly retryableDownloads = new Map<string, { sid: string; remotePath: string; kind: 'file' | 'archive'; opts?: { compress?: boolean; items?: string[] } }>();
  private batchCancelGen = 0;
  private refreshTimer: number | null = null;
  private hydrationPromise: Promise<void> | null = null;
  private pendingSelectAll: boolean | null = null;
  private transferPanelOpen = false;
  private transferFilter: TransferFilter = 'all';
  private effectiveDownloadDir = '';
  private readonly editorDlg = document.getElementById('editor-dialog') as HTMLDialogElement;
  private readonly editorContent = document.getElementById('editor-content') as HTMLTextAreaElement;
  private readonly editorPathEl = document.getElementById('editor-path') as HTMLParagraphElement;
  private readonly editorGutter = document.getElementById('editor-gutter') as HTMLDivElement | null;
  private readonly editorDirtyBadge = document.getElementById('editor-dirty-badge') as HTMLSpanElement | null;
  private readonly editorFileIcon = document.getElementById('editor-file-icon') as HTMLSpanElement | null;
  private readonly editorCursorPos = document.getElementById('editor-cursor-pos') as HTMLSpanElement | null;
  private readonly editorLineCount = document.getElementById('editor-line-count') as HTMLSpanElement | null;
  private readonly editorCharCount = document.getElementById('editor-char-count') as HTMLSpanElement | null;
  private readonly editorMaximizeBtn = document.getElementById('editor-maximize-btn') as HTMLButtonElement | null;
  private readonly editorReloadBtn = document.getElementById('editor-reload-btn') as HTMLButtonElement | null;
  private readonly closeEditorBtn = document.getElementById('close-editor-btn') as HTMLButtonElement | null;
  private editorOriginalContent = '';
  private isEditorDirty = false;
  private readonly deps: SftpControllerDeps;

  constructor(deps: SftpControllerDeps) {
    this.deps = deps;
    this.bindEvents();
  }

  setShowHidden(flag: boolean): void {
    if (this.showHidden === flag) return;
    this.showHidden = flag;
    if (this.deps.getActiveSshId()) void this.load(this.currentDir);
  }

  setDownloadDir(effectivePath: string): void {
    this.effectiveDownloadDir = effectivePath || '';
    if (this.transferDirPathEl) {
      this.transferDirPathEl.textContent = this.effectiveDownloadDir ? shortenPathMiddle(this.effectiveDownloadDir, 34) : '系统默认下载目录';
      this.transferDirPathEl.title = this.effectiveDownloadDir || '系统默认下载目录';
    }
  }

  setTransferPanelOpen(open: boolean): void {
    this.transferPanelOpen = open;
    this.transferPopover?.classList.toggle('hidden', !open);
    this.navTransferBtn?.setAttribute('aria-expanded', String(open));
    if (open) {
      this.deps.onTransferPanelOpen?.();
      this.renderTransfers();
    }
  }

  currentPath(): string {
    return this.currentDir;
  }

  invalidateCache(dirPath?: string): void {
    const sid = this.deps.getActiveSshId();
    if (!sid) return;
    if (dirPath) {
      this.deleteCacheKey(this.getCacheKey(sid, dirPath));
    } else {
      this.clearSessionCache(sid);
    }
  }

  private deleteCacheKey(key: string): void {
    const existing = this.dirCache.get(key);
    if (!existing) return;
    this.dirCache.delete(key);
    this.dirCacheEntries = Math.max(0, this.dirCacheEntries - existing.list.length);
  }

  private clearSessionCache(sid: string): void {
    for (const key of Array.from(this.dirCache.keys())) {
      if (key.startsWith(`${sid}:`)) this.deleteCacheKey(key);
    }
  }

  /** 按目录数和总条目数双重预算做 LRU 缓存，避免打开多个大目录后常驻数百 MB。 */
  private cacheListing(sid: string, dirPath: string, list: SftpEntry[]): void {
    const key = this.getCacheKey(sid, dirPath);
    this.deleteCacheKey(key);
    if (list.length > SftpController.MAX_CACHE_TOTAL_ENTRIES) return;
    while (
      this.dirCache.size > 0 &&
      (this.dirCache.size >= SftpController.MAX_CACHE_ENTRIES ||
        this.dirCacheEntries + list.length > SftpController.MAX_CACHE_TOTAL_ENTRIES)
    ) {
      const oldest = this.dirCache.keys().next().value;
      if (oldest === undefined) break;
      this.deleteCacheKey(oldest);
    }
    this.dirCache.set(key, { list, timestamp: Date.now() });
    this.dirCacheEntries += list.length;
  }

  /** 轻量滚动哈希签名：避免万项目录每次刷新构造数 MB 的临时签名大字符串。 */
  private listingSignature(sid: string, dirPath: string, entries: SftpEntry[]): string {
    let hash = 2166136261 >>> 0;
    const mix = (value: number): void => {
      hash ^= value & 0xff;
      hash = Math.imul(hash, 16777619) >>> 0;
    };
    const mixNumber = (value: number): void => {
      const low = value >>> 0;
      mix(low);
      mix(low >>> 8);
      mix(low >>> 16);
      mix(low >>> 24);
      const high = Math.floor(value / 4294967296) >>> 0;
      mix(high);
      mix(high >>> 8);
    };
    for (const entry of entries) {
      const name = entry.name;
      for (let i = 0; i < name.length; i += 1) mix(name.charCodeAt(i));
      mix(0);
      mix(entry.kind.charCodeAt(0));
      mixNumber(entry.size);
      mixNumber(entry.mtimeMs || 0);
      mixNumber(entry.mode);
    }
    return `${sid}|${dirPath}|${entries.length}|${hash.toString(16)}`;
  }

  private invalidateDerivedCaches(): void {
    this.dataVersion += 1;
    this.sortedCacheKey = '';
    this.sortedCache = [];
    this.filterCacheKey = '';
    this.filterCache = [];
  }

  /** 列表内容变化时刷新排序/过滤缓存并重绘；签名相同则保持当前视图。 */
  private showLoadedEntries(sid: string, preserveScroll = false): void {
    const visible = this.currentEntries;
    const sig = this.listingSignature(sid, this.currentDir, visible);
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.invalidateDerivedCaches();
    this.applyFilter(!preserveScroll);
  }

  private getCacheKey(sid: string, dirPath: string): string {
    const norm = dirPath === '/' ? '/' : dirPath.replace(/\/+$/, '');
    return `${sid}:${norm}`;
  }

  syncSession(): void {
    const sid = this.deps.getActiveSshId();
    const sessionInfo = this.deps.getActiveSessionInfo ? this.deps.getActiveSessionInfo() : null;
    const hostState = resolveSftpHostState(sessionInfo as any);

    const hostBadge = document.getElementById('sftp-host-badge');
    if (hostBadge) {
      hostBadge.textContent = hostState.badgeText;
      hostBadge.className = `badge-host-link ${hostState.status === 'active' ? 'active' : hostState.status === 'closed' ? 'closed' : ''}`;
    }

    const switched = sid !== this.boundSession;
    if (switched) {
      this.loadTicket++;
      this.editorTicket++;
      if (this.boundSession) this.clearSessionCache(this.boundSession);
      this.currentEntries = [];
      this.invalidateDerivedCaches();
      this.tableEl.classList.remove('loading');
    }
    this.boundSession = sid;
    const active = Boolean(sid);
    for (const id of [
      'sftp-up', 'sftp-path', 'sftp-edit-path', 'sftp-go', 'sftp-mkdir',
      'sftp-upload', 'sftp-upload-folder', 'sftp-archive-current', 'sftp-archive-fast',
      'sftp-refresh', 'sftp-sync-term', 'sftp-filter',
    ]) {
      const el = document.getElementById(id) as HTMLButtonElement | HTMLInputElement | null;
      if (el) el.disabled = !active;
    }
    this.selectedPaths.clear();
    this.updateBatchBar();
    if (switched || !sid) window.clearTimeout(this.filterTimer);
    if (!sid) {
      this.currentDir = '/';
      this.listedNames = [];
      this.currentEntries = [];
      if (this.filterInput) this.filterInput.value = '';
      this.filterQuery = '';
      this.haveListing = false;
      this.showListingMessage(hostState.emptyMessage || '空闲。连上 SSH 会话后，这里显示该会话的当前目录。', true);
      if (this.breadcrumbsEl) this.breadcrumbsEl.textContent = '';
      this.deps.onDirChange?.('/');
      return;
    }
    if (switched) {
      const remembered = this.sessionDirMap.get(sid) || '~';
      this.currentDir = remembered === '~' ? '/' : remembered;
      this.listedNames = [];
      this.haveListing = false;
      const targetLabel = remembered === '~' ? '家目录 (~)' : `目录 ${remembered}`;
      this.showListingMessage(`正在读取 ${hostState.badgeText} 的${targetLabel} …`, true);
      this.deps.onDirChange?.(this.currentDir);
      void this.load(remembered);
      return;
    }
    void this.load(this.currentDir);
  }

  private showListingMessage(message: string, clearSig: boolean): void {
    if (clearSig) this.lastSig = '';
    this.invalidateDerivedCaches();
    this.renderedEntries = [];
    this.virtualStart = -1;
    this.virtualEnd = -1;
    this.bodyEl.textContent = '';
    this.tableEl.classList.add('hidden');
    this.emptyEl.classList.remove('hidden');
    this.emptyEl.textContent = message;
  }

  private renderBreadcrumbs(dirPath: string): void {
    if (!this.breadcrumbsEl) return;
    this.breadcrumbsEl.textContent = '';
    const norm = dirPath === '/' ? '/' : dirPath.replace(/\/+$/, '');
    const parts = norm.split('/').filter(Boolean);

    const rootChip = document.createElement('span');
    rootChip.className = `breadcrumb-chip ${parts.length === 0 ? 'active' : ''}`;
    rootChip.textContent = '🏠 /';
    rootChip.title = '根目录 (/)';
    rootChip.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.load('/');
    });
    this.breadcrumbsEl.appendChild(rootChip);

    let accum = '';
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      accum += `/${seg}`;
      const targetPath = accum;
      const isLast = i === parts.length - 1;

      const sep = document.createElement('span');
      sep.className = 'breadcrumb-sep';
      sep.textContent = '›';
      this.breadcrumbsEl.appendChild(sep);

      const chip = document.createElement('span');
      chip.className = `breadcrumb-chip ${isLast ? 'active' : ''}`;
      chip.textContent = seg;
      chip.title = targetPath;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.load(targetPath);
      });
      this.breadcrumbsEl.appendChild(chip);
    }
  }

  private showPathInput(show: boolean): void {
    if (!this.breadcrumbsEl || !this.pathInput) return;
    if (show) {
      this.breadcrumbsEl.classList.add('hidden');
      this.editPathBtn?.classList.add('hidden');
      this.pathInput.classList.remove('hidden');
      this.goBtn?.classList.remove('hidden');
      this.pathInput.focus();
      this.pathInput.select();
    } else {
      this.breadcrumbsEl.classList.remove('hidden');
      this.editPathBtn?.classList.remove('hidden');
      this.pathInput.classList.add('hidden');
      this.goBtn?.classList.add('hidden');
    }
  }

  /**
   * `notify`：跳转失败时提示，并留下已经列出的目录。
   * `defer`：这次失败不提示、不换列表，把结果交回调用方。
   * 符号链接需要后者。`load` 自己接住列表错误后会正常返回，调用方的 catch 接不到。
   */
  async load(dirPath: string, failure: 'notify' | 'defer' = 'notify', force = false): Promise<'shown' | 'failed' | 'idle'> {
    const sid = this.deps.getActiveSshId();
    if (!sid) return 'idle';
    const requested = dirPath || '/';
    const cacheKey = this.getCacheKey(sid, requested);
    const now = Date.now();
    const ticket = ++this.loadTicket;
    // 新的目录请求作废上一轮的“后台补齐”状态与延迟全选动作。
    this.hydrationPromise = null;
    this.pendingSelectAll = null;
    delete this.tableEl.dataset.hydrating;
    const cached = !force ? this.dirCache.get(cacheKey) : undefined;

    if (cached && (now - cached.timestamp < SftpController.CACHE_TTL_MS)) {
      // LRU：命中后移到队尾，避免刚访问的大目录被淘汰。
      this.dirCache.delete(cacheKey);
      this.dirCache.set(cacheKey, cached);
      this.tableEl.classList.remove('loading');
      this.currentDir = requested;
      this.sessionDirMap.set(sid, this.currentDir);
      this.pathInput.value = this.currentDir;
      this.renderBreadcrumbs(this.currentDir);
      this.haveListing = true;
      this.showPathInput(false);
      this.deps.onDirChange?.(this.currentDir);
      this.listedNames = cached.list.map((entry) => entry.name);
      this.currentEntries = cached.list.filter((e) => this.showHidden || !e.name.startsWith('.'));
      this.showLoadedEntries(sid);
      return 'shown';
    }

    this.tableEl.classList.add('loading');
    try {
      const needsResolve = requested === '~' || requested.startsWith('~/');
      // 首屏只取第一页并立即绘制；小目录 hasMore=false 时这就是全部数据，大目录再从同一次
      // 服务端快照缓存补齐完整列表（零远端往返、零重复 JSON 序列化）。
      const page = await webApi.sftpListPage(sid, requested, {
        offset: 0,
        limit: SftpController.FIRST_PAGE_SIZE,
        sort: this.sortField,
        order: this.sortOrder,
        showHidden: this.showHidden,
        refresh: force,
      });
      if (!this.listingCurrent(sid, ticket)) return 'idle';
      const resolvedDir = page.dir || requested;
      const firstEntries = page.entries;
      if (!page.hasMore) {
        this.cacheListing(sid, resolvedDir, firstEntries);
        this.currentDir = resolvedDir;
        this.sessionDirMap.set(sid, this.currentDir);
        this.pathInput.value = this.currentDir;
        this.renderBreadcrumbs(this.currentDir);
        this.haveListing = true;
        this.showPathInput(false);
        this.deps.onDirChange?.(this.currentDir);
        this.listedNames = firstEntries.map((entry) => entry.name);
        this.currentEntries = firstEntries.filter((e) => this.showHidden || !e.name.startsWith('.'));
        this.showLoadedEntries(sid);
        return 'shown';
      }

      this.currentDir = resolvedDir;
      this.sessionDirMap.set(sid, this.currentDir);
      this.pathInput.value = this.currentDir;
      this.renderBreadcrumbs(this.currentDir);
      this.haveListing = true;
      this.showPathInput(false);
      this.deps.onDirChange?.(this.currentDir);
      this.listedNames = firstEntries.map((entry) => entry.name);
      this.currentEntries = firstEntries.filter((e) => this.showHidden || !e.name.startsWith('.'));
      this.showLoadedEntries(sid);
      // 让浏览器在后台补齐前就把首屏画出来：loading 状态在此结束，后续补齐不阻塞首屏。
      this.tableEl.classList.remove('loading');
      this.tableEl.dataset.hydrating = '1';
      let resolveHydration!: () => void;
      const hydration = new Promise<void>((resolve) => {
        resolveHydration = resolve;
      });
      this.hydrationPromise = hydration;

      let fullResolved = resolvedDir;
      let fullList: SftpEntry[];
      try {
        try {
          if (needsResolve) {
            const res = await webApi.sftpListResolved(sid, requested, false);
            fullResolved = res.dir || fullResolved;
            fullList = res.entries;
          } else {
            fullList = await webApi.sftpList(sid, requested, false);
          }
        } catch (err) {
          if (!this.listingCurrent(sid, ticket)) return 'idle';
          this.pendingSelectAll = null;
          this.updateBatchBar();
          const message = err instanceof Error ? err.message : 'SFTP 读取失败';
          this.deps.toast(`完整目录加载失败：${message}`, 'error');
          return 'shown';
        }
        if (!this.listingCurrent(sid, ticket)) return 'idle';
        this.cacheListing(sid, fullResolved, fullList);
        this.currentDir = fullResolved;
        this.sessionDirMap.set(sid, this.currentDir);
        this.pathInput.value = this.currentDir;
        this.renderBreadcrumbs(this.currentDir);
        this.deps.onDirChange?.(this.currentDir);
        this.listedNames = fullList.map((entry) => entry.name);
        this.currentEntries = fullList.filter((e) => this.showHidden || !e.name.startsWith('.'));
        // 补齐时保持用户当前滚动位置，不把正在浏览的列表弹回顶部。
        this.showLoadedEntries(sid, true);
        if (this.pendingSelectAll !== null) {
          const wantSelectAll = this.pendingSelectAll;
          this.pendingSelectAll = null;
          this.applySelectAll(wantSelectAll);
        }
        return 'shown';
      } finally {
        resolveHydration();
        if (this.hydrationPromise === hydration) this.hydrationPromise = null;
        if (this.listingCurrent(sid, ticket)) delete this.tableEl.dataset.hydrating;
      }
    } catch (err) {
      if (!this.listingCurrent(sid, ticket)) return 'idle';
      if (failure === 'defer') return 'failed';
      const message = err instanceof Error ? err.message : 'SFTP 读取失败';
      if (failedLoadEffect(this.haveListing) === 'keep') {
        this.deps.toast(message, 'error');
        if (!this.pathInput.classList.contains('hidden')) this.pathInput.focus();
        return 'failed';
      }
      this.listedNames = [];
      this.showListingMessage(message, true);
      return 'failed';
    } finally {
      if (this.listingCurrent(sid, ticket)) this.tableEl.classList.remove('loading');
    }
  }

  /** 后发出的请求，以及仍是这个会话的请求，才允许改列表。 */
  private listingCurrent(sessionId: string, ticket: number): boolean {
    return this.deps.getActiveSshId() === sessionId && ticket === this.loadTicket;
  }

  onTransferProgress(task: TransferTask): void {
    // 若先前由前端兜底生成了同路径的本地报错占位卡，收到后端正式 WS 事件后自动合并并迁移重试信息，杜绝重复卡片
    if (task.direction === 'upload') {
      for (const [id, existing] of Array.from(this.transfers.entries())) {
        if (
          id !== task.id &&
          id.startsWith('upload-err-') &&
          existing.sessionId === task.sessionId &&
          existing.remotePath === task.remotePath
        ) {
          this.transfers.delete(id);
          const retry = this.retryableUploads.get(id);
          if (retry) {
            this.retryableUploads.delete(id);
            this.retryableUploads.set(task.id, retry);
          }
        }
      }
    }
    this.transfers.set(task.id, task);
    if (this.transfers.size > 100) {
      const oldest = this.transfers.keys().next().value;
      if (oldest) this.transfers.delete(oldest);
    }
    if (task.status === 'done') {
      this.retryableUploads.delete(task.id);
      this.retryableDownloads.delete(task.id);
    }
    this.scheduleTransferRender();
    // 仅在当前活跃会话且目标位于当前目录（或子目录）时防抖刷新，防止后台标签误刷或百文件风暴。
    if (shouldRefreshOnUploadDone(task, this.boundSession, this.currentDir)) {
      this.scheduleCurrentDirRefresh();
    }
  }

  /** 传输进度最多每帧合并一次，避免并发任务时几十次/秒全量重绘浮层。 */
  private scheduleTransferRender(): void {
    if (this.transferRenderScheduled) return;
    this.transferRenderScheduled = true;
    const flush = () => {
      this.transferRenderScheduled = false;
      this.renderTransfers();
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(flush);
    } else {
      window.setTimeout(flush, 16);
    }
  }

  private scheduleCurrentDirRefresh(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      if (!this.deps.getActiveSshId()) return;
      this.invalidateCache(this.currentDir);
      void this.load(this.currentDir, 'notify', true);
    }, 300);
  }

  private sortEntries(entries: SftpEntry[]): SftpEntry[] {
    const isAsc = this.sortOrder === 'asc';
    return [...entries].sort((a, b) => {
      // 目录项始终优先置顶展示
      const aIsDir = a.kind === 'dir';
      const bIsDir = b.kind === 'dir';
      if (aIsDir && !bIsDir) return -1;
      if (!aIsDir && bIsDir) return 1;

      let cmp = 0;
      if (this.sortField === 'name') {
        cmp = SftpController.NAME_COLLATOR.compare(a.name, b.name);
      } else if (this.sortField === 'size') {
        cmp = a.size - b.size;
      } else if (this.sortField === 'mtime') {
        cmp = (a.mtimeMs || 0) - (b.mtimeMs || 0);
      }
      return isAsc ? cmp : -cmp;
    });
  }

  private updateSortIndicators(): void {
    for (const field of ['name', 'size', 'mtime'] as const) {
      const th = document.getElementById(`th-sort-${field}`);
      const indicator = th?.querySelector('.sort-indicator');
      if (indicator) {
        if (this.sortField === field) {
          indicator.textContent = this.sortOrder === 'asc' ? ' ▲' : ' ▼';
        } else {
          indicator.textContent = '';
        }
      }
    }
  }

  private setSort(field: 'name' | 'size' | 'mtime'): void {
    if (this.sortField === field) {
      this.sortOrder = this.sortOrder === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortOrder = field === 'mtime' || field === 'size' ? 'desc' : 'asc';
    }
    this.applyFilter();
  }

  private lowerName(entry: SftpEntry): string {
    let lowered = this.nameLowerCache.get(entry);
    if (lowered === undefined) {
      lowered = entry.name.toLowerCase();
      this.nameLowerCache.set(entry, lowered);
    }
    return lowered;
  }

  private visibleEntries(): SftpEntry[] {
    const key = `${this.filterQuery}|${this.dataVersion}`;
    if (key === this.filterCacheKey) return this.filterCache;
    let filtered: SftpEntry[];
    if (!this.filterQuery) {
      filtered = this.currentEntries;
    } else {
      const q = this.filterQuery.toLowerCase();
      filtered = this.currentEntries.filter((e) => this.lowerName(e).includes(q));
    }
    this.filterCacheKey = key;
    this.filterCache = filtered;
    return filtered;
  }

  private applyFilter(resetScroll = true, selectionOnly = false): void {
    if (selectionOnly) {
      // 仅勾选状态变化时列表顺序/过滤未变，跳过高成本排序，只重绘视口与批量条。
      this.renderEntries(this.renderedEntries, false, true);
      return;
    }
    const key = `${this.sortField}|${this.sortOrder}|${this.filterQuery}|${this.dataVersion}`;
    let sorted: SftpEntry[];
    if (key === this.sortedCacheKey) {
      sorted = this.sortedCache;
    } else {
      sorted = this.sortEntries(this.visibleEntries());
      this.sortedCache = sorted;
      this.sortedCacheKey = key;
    }
    this.updateSortIndicators();
    this.renderEntries(sorted, resetScroll);
  }

  private applySelectAll(checked: boolean): void {
    if (checked) {
      for (const e of this.visibleEntries()) this.selectedPaths.add(e.path);
    } else {
      this.selectedPaths.clear();
    }
    this.applyFilter(false, true);
  }

  private updateBatchBar(): void {
    const count = this.selectedPaths.size;
    if (this.batchBar) this.batchBar.classList.toggle('hidden', count === 0);
    if (this.batchCountEl) this.batchCountEl.textContent = `已选 ${count} 项`;
    if (this.selectAllEl) {
      const total = this.visibleEntries().length;
      this.selectAllEl.checked = total > 0 && count === total;
      this.selectAllEl.indeterminate = count > 0 && count < total;
    }
  }

  private renderEntries(entries: SftpEntry[], resetScroll = true, skipPrune = false): void {
    // 清理已不在当前目录中的勾选状态
    if (!skipPrune) {
      const visibleSet = new Set(entries.map((e) => e.path));
      for (const p of Array.from(this.selectedPaths)) {
        if (!visibleSet.has(p)) this.selectedPaths.delete(p);
      }
    }
    this.updateBatchBar();
    this.renderedEntries = entries;
    this.virtualStart = -1;
    this.virtualEnd = -1;
    if (!entries.length) {
      this.bodyEl.textContent = '';
      this.tableEl.classList.add('hidden');
      this.emptyEl.classList.remove('hidden');
      this.emptyEl.textContent = this.filterQuery ? '未找到匹配的文件或目录。' : '这个目录是空的。';
      return;
    }
    this.tableEl.classList.remove('hidden');
    this.emptyEl.classList.add('hidden');
    if (resetScroll) {
      this.wrapEl.scrollTop = 0;
    } else {
      // 选择状态变化时行数不变，只需重绘视口内的复选框状态。
      this.renderVisibleRows(true);
      return;
    }
    this.renderVisibleRows(true);
  }

  /** 只创建视口附近的行，万项目录也只保留几十个 DOM 节点。 */
  private renderVisibleRows(force: boolean): void {
    const entries = this.renderedEntries;
    if (!entries.length) return;
    const rowHeight = SftpController.ROW_HEIGHT;
    const viewportHeight = this.wrapEl.clientHeight || 480;
    const scrollTop = Math.max(0, this.wrapEl.scrollTop);
    const start = Math.max(0, Math.floor(scrollTop / rowHeight) - SftpController.OVERSCAN_ROWS);
    const count = Math.ceil(viewportHeight / rowHeight) + SftpController.OVERSCAN_ROWS * 2;
    const end = Math.min(entries.length, start + count);
    if (!force && start === this.virtualStart && end === this.virtualEnd) return;
    this.virtualStart = start;
    this.virtualEnd = end;

    const frag = document.createDocumentFragment();
    if (start > 0) frag.appendChild(this.createSpacerRow(start * rowHeight));
    for (let i = start; i < end; i += 1) {
      frag.appendChild(this.createEntryRow(entries[i]));
    }
    if (end < entries.length) frag.appendChild(this.createSpacerRow((entries.length - end) * rowHeight));
    this.bodyEl.replaceChildren(frag);
  }

  private createSpacerRow(height: number): HTMLTableRowElement {
    const tr = document.createElement('tr');
    tr.className = 'sftp-spacer-row';
    tr.style.height = `${height}px`;
    const td = document.createElement('td');
    td.colSpan = 6;
    td.style.height = `${height}px`;
    td.style.padding = '0';
    td.style.border = '0';
    tr.appendChild(td);
    return tr;
  }

  private scheduleVirtualScroll(): void {
    if (this.virtualScrollScheduled) return;
    this.virtualScrollScheduled = true;
    const flush = () => {
      this.virtualScrollScheduled = false;
      this.renderVisibleRows(false);
    };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(flush);
    } else {
      globalThis.setTimeout(flush, 16);
    }
  }

  private createEntryRow(entry: SftpEntry): HTMLTableRowElement {
    const tr = document.createElement('tr');
    tr.className = 'sftp-row';
    tr.dataset.path = entry.path;
    const checkTd = document.createElement('td');
    checkTd.className = 'col-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = this.selectedPaths.has(entry.path);
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) this.selectedPaths.add(entry.path);
      else this.selectedPaths.delete(entry.path);
      this.updateBatchBar();
    });
    checkTd.appendChild(cb);
    tr.appendChild(checkTd);

    const nameTd = document.createElement('td');
    const nameBtn = document.createElement('span');
    const isDir = entry.kind === 'dir';
    const meta = getFileMeta(entry.name, entry.kind);
    nameBtn.textContent = `${meta.icon} ${entry.name}`;
    nameBtn.style.cursor = 'pointer';
    nameBtn.className = `sftp-item-name ${meta.cls}`;
    nameTd.appendChild(nameBtn);
    tr.appendChild(nameTd);

    const cols: Array<{ val: string; cls: string }> = [
      { val: entry.permissions, cls: 'mono col-perm' },
      { val: isDir ? '--' : formatBytes(entry.size), cls: 'mono' },
      { val: entry.mtimeMs ? new Date(entry.mtimeMs).toLocaleString() : '--', cls: 'mono col-mtime' },
    ];
    for (const col of cols) {
      const td = document.createElement('td');
      td.className = col.cls;
      td.textContent = col.val;
      tr.appendChild(td);
    }

    const opsTd = document.createElement('td');
    opsTd.className = 'sftp-ops-cell';
    if (!isDir) {
      this.addOpBtn(opsTd, '编辑', '在线编辑', () => void this.openEditor(entry.path));
      this.addOpBtn(opsTd, '下载', '下载到本地', () => this.triggerDownload(entry.path));
    } else {
      this.addOpBtn(opsTd, '打包', '打包下载 (.tar.gz)', () => this.triggerArchiveDownload(entry.path));
    }
    this.addOpBtn(opsTd, '改名', '重命名', () => void this.renameItem(entry));
    this.addOpBtn(opsTd, '权限', '修改权限位 (chmod)', () => void this.chmodItem(entry));
    this.addOpBtn(opsTd, '删除', '删除文件或目录', () => void this.deleteItem(entry), true);
    tr.appendChild(opsTd);

    const handleOpen = () => {
      if (isDir) {
        void this.load(entry.path);
      } else if (entry.kind === 'file') {
        void this.openEditor(entry.path);
      } else {
        void this.openSymlink(entry.path);
      }
    };

    nameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleOpen();
    });
    tr.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      handleOpen();
    });
    tr.addEventListener('contextmenu', (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.openFileContextMenu(e.clientX, e.clientY, entry);
    });
    return tr;
  }

  private addOpBtn(parent: HTMLElement, label: string, title: string, onClick: () => void, isDanger = false): void {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn-op${isDanger ? ' btn-op-danger' : ''}`;
    b.title = title;
    b.textContent = label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    parent.appendChild(b);
  }

  private openFileContextMenu(x: number, y: number, entry: SftpEntry): void {
    this.closeContextMenus();
    if (!this.fileContextMenu || !this.deps.getActiveSshId()) return;
    this.activeContextEntry = entry;
    const isDir = entry.kind === 'dir';

    const openLabel = document.getElementById('ctx-open-label');
    const openIcon = document.getElementById('ctx-open-icon');
    const downloadLabel = document.getElementById('ctx-download-label');
    if (openLabel) openLabel.textContent = isDir ? '打开目录' : '在线编辑';
    if (openIcon) openIcon.textContent = isDir ? '📂' : '📄';
    if (downloadLabel) downloadLabel.textContent = isDir ? '打包下载 (.tar.gz)' : '下载文件';

    this.positionMenu(this.fileContextMenu, x, y);
    this.fileContextMenu.classList.remove('hidden');
  }

  private openBlankContextMenu(x: number, y: number): void {
    this.closeContextMenus();
    if (!this.blankContextMenu || !this.deps.getActiveSshId()) return;
    this.positionMenu(this.blankContextMenu, x, y);
    this.blankContextMenu.classList.remove('hidden');
  }

  private closeContextMenus(): void {
    this.fileContextMenu?.classList.add('hidden');
    this.blankContextMenu?.classList.add('hidden');
    this.activeContextEntry = null;
  }

  private positionMenu(menu: HTMLElement, x: number, y: number): void {
    const pad = 10;
    const maxX = window.innerWidth - 180;
    const maxY = window.innerHeight - 260;
    menu.style.left = `${Math.min(x, maxX - pad)}px`;
    menu.style.top = `${Math.min(y, maxY - pad)}px`;
  }

  /** 先列目录。列开了就是指向目录的链接。列不开再按文件打开，当前列表留着。 */
  private async openSymlink(path: string): Promise<void> {
    const outcome = await this.load(path, 'defer');
    if (outcome === 'failed') await this.openEditor(path);
  }

  private async openEditor(remotePath: string): Promise<void> {
    const sid = this.deps.getActiveSshId();
    if (!sid) {
      this.deps.toast('没有仍连接的 SSH 会话，读不了这个文件', 'error');
      return;
    }
    const ticket = ++this.editorTicket;
    try {
      const res = await webApi.sftpReadText(sid, remotePath);
      if (ticket !== this.editorTicket || this.deps.getActiveSshId() !== sid) return;
      this.editingPath = remotePath;
      this.editingSession = sid;
      this.editorTruncated = res.truncated;
      this.setSaveEnabled(!res.truncated);
      const fileName = remotePath.split('/').pop() || '文件';
      const meta = getFileMeta(fileName, 'file');
      if (this.editorFileIcon) this.editorFileIcon.textContent = meta.icon;
      this.editorPathEl.textContent = res.truncated ? `${remotePath}（仅预览前 256KB）` : remotePath;
      this.editorPathEl.title = remotePath;
      this.editorContent.value = res.content;
      this.editorOriginalContent = res.content;
      this.checkEditorDirty();
      this.updateEditorGutter();
      this.updateEditorCursorInfo();
      this.editorDlg.showModal();
      requestAnimationFrame(() => this.editorContent.focus());
    } catch (err) {
      if (ticket === this.editorTicket) this.deps.toast(err instanceof Error ? err.message : '读取文件失败', 'error');
    }
  }

  private updateEditorGutter(): void {
    if (!this.editorGutter) return;
    const lines = this.editorContent.value.split('\n');
    const count = lines.length;
    let nums = '';
    for (let i = 1; i <= count; i++) {
      nums += (i === 1 ? '' : '\n') + i;
    }
    this.editorGutter.textContent = nums;
    if (this.editorLineCount) this.editorLineCount.textContent = `共 ${count} 行`;
    if (this.editorCharCount) this.editorCharCount.textContent = `${this.editorContent.value.length} 字符`;
  }

  private updateEditorCursorInfo(): void {
    if (!this.editorCursorPos) return;
    const pos = this.editorContent.selectionStart ?? 0;
    const textBefore = this.editorContent.value.substring(0, pos);
    const lines = textBefore.split('\n');
    const lineNum = lines.length;
    const colNum = lines[lines.length - 1].length + 1;
    this.editorCursorPos.textContent = `行 ${lineNum}, 列 ${colNum}`;
  }

  private checkEditorDirty(): void {
    if (!this.editorDirtyBadge) return;
    const dirty = this.editorContent.value !== this.editorOriginalContent;
    this.isEditorDirty = dirty;
    this.editorDirtyBadge.className = `editor-dirty-badge ${dirty ? 'dirty' : 'clean'}`;
    this.editorDirtyBadge.textContent = dirty ? '● 未保存' : '✓ 已保存';
  }

  private setSaveEnabled(enabled: boolean): void {
    const saveBtn = document.getElementById('save-editor-btn') as HTMLButtonElement | null;
    if (!saveBtn) return;
    saveBtn.disabled = !enabled;
    saveBtn.textContent = enabled ? '保存写回 (Ctrl+S)' : '不能写回';
  }

  private async saveEditorContent(): Promise<boolean> {
    const blocked = editorSaveBlock(this.editorTruncated);
    if (blocked) {
      this.deps.toast(blocked, 'error');
      return false;
    }
    const decision = editorWriteGuard(this.editingSession, this.deps.getActiveSshId(), this.editorSaving);
    if (decision === 'idle' || decision === 'busy' || !this.editingPath || !this.editingSession) return false;
    if (decision === 'disconnected') {
      this.deps.toast('这个会话已经断开，修改还留在编辑器里', 'error');
      return false;
    }
    const sid = this.editingSession;
    const path = this.editingPath;
    this.editorSaving = true;
    try {
      const submitted = this.editorContent.value;
      const ticket = this.editorTicket;
      await webApi.sftpWriteText(sid, path, submitted);
      if (ticket !== this.editorTicket || sid !== this.editingSession || path !== this.editingPath) return false;
      this.editorOriginalContent = submitted;
      this.checkEditorDirty();
      this.deps.toast(`已写回远端文件: ${path.split('/').pop()}`);
      this.invalidateCache(this.currentDir);
      void this.load(this.currentDir, 'notify', true);
      return !this.isEditorDirty;
    } catch (err) {
      this.deps.toast(err instanceof Error ? `保存失败: ${err.message}` : '保存失败', 'error');
      return false;
    } finally {
      this.editorSaving = false;
    }
  }

  private finishEditor(): void {
    this.editingPath = null;
    this.editingSession = null;
    this.editorTruncated = false;
    this.isEditorDirty = false;
    this.setSaveEnabled(true);
    this.editorDlg.close();
  }

  private async handleCloseEditor(): Promise<void> {
    if (this.editorClosePending || this.editorSaving) return;
    if (this.isEditorDirty) {
      this.editorClosePending = true;
      let discard = false;
      try {
        discard = await this.deps.confirm('放弃未保存的修改？', '关闭后，这次编辑不会写回远端。', '放弃修改');
      } finally {
        this.editorClosePending = false;
      }
      if (keepEditorOpen(true, discard)) return;
    }
    this.finishEditor();
  }

  private async triggerDownload(remotePath: string): Promise<void> {
    const name = remotePath.split('/').pop() || 'file';
    await this.startGrantedDownload(remotePath, 'file', name);
  }

  private async triggerArchiveDownload(remotePath: string, compress = true): Promise<void> {
    const name = remotePath === '/' ? 'root' : (remotePath.split('/').filter(Boolean).pop() || 'archive');
    const ext = compress ? 'tar.gz' : 'tar';
    const started = await this.startGrantedDownload(remotePath, 'archive', `${name}.${ext}`, { compress });
    if (started) this.deps.toast(compress ? `开始流式打包下载 ${name}.${ext}` : `开始免压缩高速直出 ${name}.${ext}`);
  }

  private async downloadSelectedItems(compress: boolean): Promise<void> {
    const items = this.currentEntries.filter((e) => this.selectedPaths.has(e.path)).map((e) => e.name);
    if (!items.length) return;
    const base = this.currentDir === '/' ? 'root' : (this.currentDir.split('/').filter(Boolean).pop() || 'selection');
    const ext = compress ? 'tar.gz' : 'tar';
    const filename = `${base}-${items.length}items.${ext}`;
    const started = await this.startGrantedDownload(this.currentDir, 'archive', filename, { compress, items });
    if (started) this.deps.toast(`开始批量下载 ${items.length} 项 (${filename})`);
  }

  private async deleteSelectedItems(): Promise<void> {
    const sid = this.deps.getActiveSshId();
    const targets = this.currentEntries.filter((e) => this.selectedPaths.has(e.path));
    if (!sid || !targets.length) return;
    const preview = targets.slice(0, 6).map((e) => e.name).join('、');
    const more = targets.length > 6 ? ` 等 ${targets.length} 项` : '';
    const ok = await this.deps.confirm(
      `删除已选的 ${targets.length} 个文件/目录？`,
      `将永久删除（目录递归删除，软链仅删链接）：${preview}${more}`,
      '确认删除',
    );
    if (!ok) return;
    let deleted = 0;
    let failed = 0;
    let firstErr = '';
    for (const entry of targets) {
      try {
        await webApi.sftpDelete(sid, entry.path);
        deleted += 1;
      } catch (err) {
        failed += 1;
        if (!firstErr) firstErr = err instanceof Error ? err.message : '删除失败';
      }
    }
    this.selectedPaths.clear();
    this.updateBatchBar();
    this.invalidateCache(this.currentDir);
    await this.load(this.currentDir, 'notify', true);
    if (failed === 0) this.deps.toast(`已删除 ${deleted} 项`);
    else this.deps.toast(`${firstErr}（已删 ${deleted} 项，失败 ${failed} 项）`, 'error');
  }

  private async startGrantedDownload(
    remotePath: string,
    kind: 'file' | 'archive',
    _filename: string,
    opts?: { compress?: boolean; items?: string[] },
  ): Promise<boolean> {
    const sid = this.deps.getActiveSshId();
    if (!sid) return false;
    try {
      // 直接由本地后端写入已配置的下载存放目录，彻底避免 WebView2 弹出白色原生浏览器下载框
      const started = await webApi.sftpDownloadToDisk(sid, remotePath, kind, opts);
      this.retryableDownloads.set(started.tid, { sid, remotePath, kind, opts });
      if (started.downloadDir) this.setDownloadDir(started.downloadDir);
      this.setTransferPanelOpen(true);
      return true;
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '下载没有开始', 'error');
      return false;
    }
  }

  private async renameItem(entry: SftpEntry): Promise<void> {
    const sid = this.deps.getActiveSshId();
    if (!sid) return;
    const nextName = await this.deps.promptText(`重命名 ${entry.name}`, entry.name);
    if (!nextName || nextName === entry.name) return;
    if (nextName.includes('/') || nextName.includes('\\')) {
      this.deps.toast('名字里不能带斜杠', 'error');
      return;
    }
    const slash = entry.path.lastIndexOf('/');
    const parent = slash <= 0 ? '' : entry.path.slice(0, slash);
    try {
      await webApi.sftpRename(sid, entry.path, `${parent}/${nextName}`);
      this.invalidateCache(parent || '/');
      await this.load(parent || '/', 'notify', true);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '重命名失败', 'error');
    }
  }

  private async chmodItem(entry: SftpEntry): Promise<void> {
    const sid = this.deps.getActiveSshId();
    if (!sid) return;
    let initialMode = entry.mode;
    if (entry.kind === 'symlink') {
      try {
        const res = await webApi.sftpStat(sid, entry.path);
        initialMode = res.mode;
      } catch (err) {
        // 链接自身通常为 0777，不能把它当成目标的当前权限。
        const reason = err instanceof Error ? err.message : String(err);
        this.deps.toast('无法读取链接目标权限，请检查目标或重新连接后再试。' + reason, 'error');
        return;
      }
    }
    if (sid !== this.deps.getActiveSshId()) return;
    const raw = await this.deps.promptText(chmodPrompt(entry.kind), initialMode.toString(8));
    if (sid !== this.deps.getActiveSshId()) return;
    if (!raw) return;
    const mode = parseOctalMode(raw);
    if (mode === null) return this.deps.toast('权限格式无效，请用三位或四位八进制', 'error');
    try {
      await webApi.sftpChmod(sid, entry.path, mode);
      this.invalidateCache(this.currentDir);
      await this.load(this.currentDir, 'notify', true);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '修改权限失败', 'error');
    }
  }

  private async deleteItem(entry: SftpEntry): Promise<void> {
    const sid = this.deps.getActiveSshId();
    if (!sid) return;
    const prompt = deletePrompt(entry.kind, entry.name);
    const ok = await this.deps.confirm(prompt.title, prompt.body);
    if (!ok) return;
    try {
      await webApi.sftpDelete(sid, entry.path);
      this.invalidateCache(this.currentDir);
      await this.load(this.currentDir, 'notify', true);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  }

  private async uploadFiles(files: FileList | null): Promise<void> {
    if (!files?.length) return;
    const prepared = Array.from(files).map((file) => ({
      file,
      relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || undefined,
    }));
    await this.uploadPreparedFiles(prepared);
  }

  private async uploadPreparedFiles(entries: Array<{ file: File; relativePath?: string }>): Promise<void> {
    // 大目录首屏补齐期间上传先等同一次完整列表，避免冲突检测漏掉首屏之外的同名文件。
    if (this.hydrationPromise) await this.hydrationPromise;
    const sid = this.deps.getActiveSshId();
    if (!sid || !entries.length) return;
    const dir = this.currentDir;
    const plan = planUploads(
      dir,
      this.listedNames,
      entries.map(({ file, relativePath }) => ({ name: file.name, size: file.size, relativePath })),
    );
    for (const item of plan.skipped) this.deps.toast(item.reason, 'error');
    let send = plan.send;
    if (plan.overwrite.length) {
      const preview = plan.overwrite.slice(0, 6).join('、');
      const more = plan.overwrite.length > 6 ? ` 等 ${plan.overwrite.length} 个` : '';
      const ok = await this.deps.confirm(
        `覆盖 ${plan.overwrite.length} 个同名文件/目录？`,
        `以下目标已存在将被替换或合并写入：${preview}${more}`,
        '覆盖',
      );
      if (!ok) {
        const skip = new Set(plan.overwrite);
        send = send.filter((item) => !skip.has(item.relativePath.split('/')[0]));
        if (!send.length) {
          this.deps.toast('没有上传，同名文件保持原样');
          return;
        }
      }
    }
    if (!send.length) return;
    this.setTransferPanelOpen(true);
    const batchGen = this.batchCancelGen;
    let failed = 0;
    let cancelled = 0;
    let firstError = '';
    let uploaded = 0;
    let cursor = 0;
    // 普通文件 3 路并发，大文件 (>=64MB) 自动切换 4 路分片并行+断点续传
    const workerCount = Math.min(3, send.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < send.length) {
        if (this.batchCancelGen !== batchGen) break;
        const item = send[cursor++];
        const { file } = entries[item.sourceIndex];
        const res = await this.executeOneUpload(sid, item.path, file, item.ensureParent, undefined, batchGen);
        if (res === 'done') uploaded += 1;
        else if (res === 'cancelled') cancelled += 1;
        else {
          failed += 1;
          if (!firstError) firstError = res;
        }
      }
    });
    await Promise.all(workers);
    cancelled += send.length - cursor;
    if (failed === 0 && cancelled === 0) {
      this.deps.toast(`已上传 ${uploaded} 个文件`);
      return;
    }
    if (failed === 0 && cancelled > 0) {
      this.deps.toast(uploaded > 0 ? `已上传 ${uploaded} 个，已取消 ${cancelled} 个` : '上传已取消');
      return;
    }
    this.deps.toast(uploaded > 0 ? `${firstError}（${uploaded} 个已上传，${failed} 个失败）` : firstError, 'error');
  }

  private async executeOneUpload(
    sid: string,
    remotePath: string,
    file: File,
    ensureParent: boolean,
    resumeId: string | undefined,
    batchGen: number,
  ): Promise<'done' | 'cancelled' | string> {
    if (file.size >= PARALLEL_UPLOAD_THRESHOLD_BYTES) {
      return this.uploadLargeChunked(sid, remotePath, file, ensureParent, resumeId, batchGen);
    }
    const localKey = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    this.activeUploads.set(localKey, { controller, sid, path: remotePath });
    try {
      await webApi.sftpUploadFile(sid, remotePath, file, { signal: controller.signal, ensureParent });
      return 'done';
    } catch (err) {
      if (controller.signal.aborted || this.batchCancelGen !== batchGen) {
        return 'cancelled';
      }
      const msg = err instanceof Error ? err.message : '上传失败';
      this.recordFailedUploadFallback(sid, remotePath, file, ensureParent, msg, undefined);
      return msg;
    } finally {
      this.activeUploads.delete(localKey);
    }
  }

  private async uploadLargeChunked(
    sid: string,
    remotePath: string,
    file: File,
    ensureParent: boolean,
    resumeId: string | undefined,
    batchGen: number,
  ): Promise<'done' | 'cancelled' | string> {
    const controller = new AbortController();
    let uploadId = resumeId;
    try {
      const init = await webApi.sftpUploadInit(sid, {
        path: remotePath,
        total: file.size,
        ensureParent,
        resumeId,
      });
      uploadId = init.uploadId;
      this.activeUploads.set(uploadId, { controller, uploadId, sid, path: remotePath });
      const plan = computeChunkPlan(file.size, init.chunkSize, init.completedOffsets);
      let idx = 0;
      let chunkErr: Error | null = null;
      const runWorker = async () => {
        while (idx < plan.length && !chunkErr && !controller.signal.aborted && this.batchCancelGen === batchGen) {
          const slice = plan[idx++];
          const blob = file.slice(slice.offset, slice.offset + slice.size);
          let lastErr: Error | null = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            if (controller.signal.aborted || this.batchCancelGen !== batchGen) return;
            try {
              await webApi.sftpUploadChunk(sid, uploadId!, slice.offset, blob, controller.signal);
              lastErr = null;
              break;
            } catch (err) {
              lastErr = err instanceof Error ? err : new Error('分片上传失败');
              if (controller.signal.aborted) return;
              await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
            }
          }
          if (lastErr) {
            chunkErr = lastErr;
            return;
          }
        }
      };
      const concurrency = Math.min(DEFAULT_PARALLEL_UPLOAD_CONCURRENCY, Math.max(1, plan.length));
      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
      if (controller.signal.aborted || this.batchCancelGen !== batchGen) {
        if (uploadId) void webApi.sftpUploadAbort(sid, uploadId);
        return 'cancelled';
      }
      if (chunkErr) throw chunkErr;
      await webApi.sftpUploadComplete(sid, uploadId);
      this.retryableUploads.delete(uploadId);
      return 'done';
    } catch (err) {
      if (controller.signal.aborted || this.batchCancelGen !== batchGen) {
        if (uploadId) void webApi.sftpUploadAbort(sid, uploadId);
        return 'cancelled';
      }
      const msg = err instanceof Error ? err.message : '大文件上传失败';
      this.recordFailedUploadFallback(sid, remotePath, file, ensureParent, msg, uploadId);
      return msg;
    } finally {
      if (uploadId) this.activeUploads.delete(uploadId);
    }
  }

  /** 确保即使在初始化或网络阶段提前失败，传输中心也一定展示明确错误卡片与可重试入口。 */
  private recordFailedUploadFallback(
    sid: string,
    remotePath: string,
    file: File,
    ensureParent: boolean,
    errorMsg: string,
    resumeId?: string,
  ): void {
    if (resumeId) {
      const existing = this.transfers.get(resumeId);
      if (existing) {
        this.transfers.set(resumeId, { ...existing, status: 'error', error: errorMsg });
      } else {
        this.transfers.set(resumeId, {
          id: resumeId,
          sessionId: sid,
          direction: 'upload',
          filename: file.name,
          remotePath,
          transferred: 0,
          total: file.size,
          status: 'error',
          error: errorMsg,
        });
      }
      this.retryableUploads.set(resumeId, { sid, path: remotePath, file, ensureParent, resumeId });
      this.renderTransfers();
      return;
    }
    for (const [id, task] of Array.from(this.transfers.entries()).reverse()) {
      if (task.direction === 'upload' && task.sessionId === sid && task.remotePath === remotePath) {
        if (task.status !== 'error') {
          this.transfers.set(id, { ...task, status: 'error', error: errorMsg });
        }
        this.retryableUploads.set(id, { sid, path: remotePath, file, ensureParent });
        this.renderTransfers();
        return;
      }
    }
    const localId = `upload-err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.transfers.set(localId, {
      id: localId,
      sessionId: sid,
      direction: 'upload',
      filename: file.name,
      remotePath,
      transferred: 0,
      total: file.size,
      status: 'error',
      error: errorMsg,
    });
    this.retryableUploads.set(localId, { sid, path: remotePath, file, ensureParent });
    this.renderTransfers();
  }

  private cancelOneTransfer(taskId: string): void {
    const task = this.transfers.get(taskId);
    void webApi.cancelTransfer(taskId);
    const activeById = this.activeUploads.get(taskId);
    if (activeById) {
      activeById.controller.abort();
      if (activeById.uploadId) void webApi.sftpUploadAbort(activeById.sid, activeById.uploadId);
      return;
    }
    if (task && task.direction === 'upload') {
      for (const entry of this.activeUploads.values()) {
        if (entry.sid === task.sessionId && entry.path === task.remotePath) {
          entry.controller.abort();
        }
      }
    }
  }

  private cancelAllTransfers(): void {
    this.batchCancelGen += 1;
    for (const entry of this.activeUploads.values()) {
      entry.controller.abort();
      if (entry.uploadId) void webApi.sftpUploadAbort(entry.sid, entry.uploadId);
    }
    for (const task of this.transfers.values()) {
      if (task.status === 'running') void webApi.cancelTransfer(task.id);
    }
  }

  private async retryTransferTask(taskId: string): Promise<void> {
    const up = this.retryableUploads.get(taskId);
    if (up) {
      const res = await this.executeOneUpload(up.sid, up.path, up.file, up.ensureParent, up.resumeId, this.batchCancelGen);
      if (res === 'done') this.deps.toast(`重试上传成功: ${up.file.name}`);
      else if (res !== 'cancelled') this.deps.toast(res, 'error');
      return;
    }
    const dl = this.retryableDownloads.get(taskId);
    if (dl) {
      try {
        const started = await webApi.sftpDownloadToDisk(dl.sid, dl.remotePath, dl.kind, dl.opts);
        this.retryableDownloads.delete(taskId);
        this.retryableDownloads.set(started.tid, dl);
        this.transfers.delete(taskId);
        this.renderTransfers();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : '重试下载失败', 'error');
      }
    }
  }

  private async pickAndSaveDownloadDir(): Promise<void> {
    try {
      const picked = await webApi.pickLocalDir(this.effectiveDownloadDir || undefined);
      if (picked.cancelled || !picked.path) return;
      const saved = await webApi.updateSettings({ downloadDir: picked.path });
      const eff = saved.effectiveDownloadDir || saved.downloadDir || picked.path;
      this.setDownloadDir(eff);
      this.deps.onDownloadDirUpdated?.(saved.downloadDir ?? picked.path, eff);
      this.deps.toast(`下载目录已设为: ${eff}`);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '修改下载目录失败', 'error');
    }
  }

  private async openLocalTarget(filePath: string, reveal: boolean): Promise<void> {
    try {
      await webApi.openLocalFile(filePath, reveal);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '无法打开本地路径', 'error');
    }
  }

  private formatTaskStatus(t: TransferTask): string {
    if (t.status === 'done') return '已完成';
    if (t.status === 'cancelled') return '已取消';
    if (t.status === 'error') return t.error ? `失败: ${t.error.slice(0, 26)}` : '失败';
    const parts: string[] = [];
    if (t.total > 0) {
      const pct = Math.min(100, Math.round((t.transferred / t.total) * 100));
      parts.push(`${pct}%`);
    } else {
      parts.push(formatBytes(t.transferred || 0));
    }
    if (t.speedBps && t.speedBps > 0) {
      parts.push(formatSpeed(t.speedBps));
      if (t.total > t.transferred) {
        const eta = formatEta(t.total - t.transferred, t.speedBps);
        if (eta) parts.push(eta);
      }
    }
    return parts.join(' · ');
  }

  private renderTransfers(): void {
    const all = Array.from(this.transfers.values()).reverse();
    const summary = summarizeTransfers(all);
    // 更新顶栏右上角传输中心按钮徽章与脉冲态
    if (this.navTransferBtn) {
      this.navTransferBtn.classList.toggle('has-active', summary.running > 0);
    }
    if (this.navTransferBadge) {
      const showCount = summary.running > 0 ? summary.running : summary.total;
      this.navTransferBadge.classList.toggle('hidden', showCount === 0);
      this.navTransferBadge.classList.toggle('idle', summary.running === 0);
      this.navTransferBadge.textContent = String(showCount);
    }
    if (this.transferPopoverSpeed) {
      const showSpd = summary.running > 0 && summary.totalSpeedBps > 0;
      this.transferPopoverSpeed.classList.toggle('hidden', !showSpd);
      if (showSpd) this.transferPopoverSpeed.textContent = formatSpeed(summary.totalSpeedBps);
    }
    const setCount = (id: string, val: number) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    setCount('tx-count-all', summary.total);
    setCount('tx-count-download', summary.downloads);
    setCount('tx-count-upload', summary.uploads);

    // 同步底部 SFTP 状态条
    if (summary.running > 0) {
      const spd = summary.totalSpeedBps > 0 ? ` · ${formatSpeed(summary.totalSpeedBps)}` : '';
      this.txSumEl.textContent = `⇅ 传输中 (${summary.running})${spd}`;
    } else if (summary.total > 0) {
      this.txSumEl.textContent = `⇅ 最近传输 (${summary.total})`;
    } else {
      this.txSumEl.textContent = '没有正在传输的文件';
    }
    const pills = all.slice(0, 4);
    let pillsDirty = pills.length !== this.txPills.length;
    const pillViews = pills.map((t, index) => {
      const sig = `${t.id}|${this.txCardSig(t)}`;
      let view = this.txPills[index];
      if (!view || view.sig !== sig) {
        const pill = document.createElement('span');
        pill.className = `tx-pill mono status-${t.status}`;
        pill.title = t.error || t.localPath || t.remotePath;
        pill.addEventListener('click', () => this.setTransferPanelOpen(true));
        const text = document.createElement('span');
        pill.appendChild(text);
        if (t.parallel && t.parallel > 1 && t.status === 'running') {
          const badge = document.createElement('span');
          badge.className = 'tx-badge-parallel';
          badge.textContent = `×${t.parallel}`;
          pill.appendChild(badge);
        }
        if (t.status === 'running') {
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.className = 'tx-action-btn tx-action-danger';
          cancel.textContent = '×';
          cancel.title = '取消传输';
          cancel.addEventListener('click', (e) => {
            e.stopPropagation();
            this.cancelOneTransfer(t.id);
          });
          pill.appendChild(cancel);
        } else if (t.status === 'done' && t.direction === 'download' && t.localPath) {
          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'tx-action-btn tx-action-primary';
          openBtn.textContent = '打开';
          openBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const current = this.transfers.get(t.id) ?? t;
            void this.openLocalTarget(current.localPath!, false);
          });
          pill.appendChild(openBtn);
        }
        view = { root: pill, text, sig };
        pillsDirty = true;
      }
      const textValue = `${t.direction === 'upload' ? '↑' : '↓'} ${t.filename} · ${this.formatTaskStatus(t)}`;
      if (view.text.textContent !== textValue) view.text.textContent = textValue;
      view.root.className = `tx-pill mono status-${t.status}`;
      view.root.title = t.error || t.localPath || t.remotePath;
      return view;
    });
    this.txPills = pillViews;
    if (pillsDirty) {
      this.txListEl.replaceChildren(...pillViews.map((v) => v.root));
    }
    // 传输中心浮层关闭时只更新徽章/摘要，不重建至多 100 张卡片。
    if (this.transferPanelOpen) this.renderTransferPopoverList(all);
  }

  private txCardSig(t: TransferTask): string {
    const retryable = this.retryableUploads.has(t.id) || this.retryableDownloads.has(t.id);
    return `${t.status}|${t.direction}|${t.parallel ?? 0}|${t.filename}|${t.localPath ? '1' : '0'}|${retryable ? '1' : '0'}`;
  }

  private createTransferCard(t: TransferTask): TransferCardView {
    const card = document.createElement('div');
    card.className = `tx-card status-${t.status}`;

    const top = document.createElement('div');
    top.className = 'tx-card-top';
    const dirBadge = document.createElement('span');
    dirBadge.className = `tx-dir-badge ${t.direction}`;
    dirBadge.textContent = t.direction === 'download' ? '↓' : '↑';

    const info = document.createElement('div');
    info.className = 'tx-card-info';
    const nameRow = document.createElement('div');
    nameRow.className = 'tx-card-name-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'tx-card-name mono';
    nameEl.textContent = t.filename;
    nameEl.title = t.filename;
    nameRow.appendChild(nameEl);
    if (t.parallel && t.parallel > 1) {
      const pBadge = document.createElement('span');
      pBadge.className = 'tx-badge-parallel mono';
      pBadge.textContent = `×${t.parallel}`;
      nameRow.appendChild(pBadge);
    }
    const sub = document.createElement('div');
    sub.className = `tx-card-sub mono${t.error ? ' is-error' : ''}`;
    const displayPath = t.error ? t.error : (t.localPath || t.remotePath);
    sub.textContent = displayPath;
    sub.title = displayPath;
    info.append(nameRow, sub);

    const ops = document.createElement('div');
    ops.className = 'tx-card-ops';
    if (t.status === 'running') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'tx-action-btn tx-action-danger';
      cancelBtn.textContent = '取消';
      cancelBtn.addEventListener('click', () => this.cancelOneTransfer(t.id));
      ops.appendChild(cancelBtn);
    } else if (t.status === 'done' && t.direction === 'download' && t.localPath) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'tx-action-btn tx-action-primary';
      openBtn.textContent = '打开文件';
      openBtn.addEventListener('click', () => {
        const current = this.transfers.get(t.id) ?? t;
        void this.openLocalTarget(current.localPath!, false);
      });
      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'tx-action-btn';
      revealBtn.textContent = '定位';
      revealBtn.title = '在文件资源管理器中定位该文件';
      revealBtn.addEventListener('click', () => {
        const current = this.transfers.get(t.id) ?? t;
        void this.openLocalTarget(current.localPath!, true);
      });
      ops.append(openBtn, revealBtn);
    } else if ((t.status === 'error' || t.status === 'cancelled') && (this.retryableUploads.has(t.id) || this.retryableDownloads.has(t.id))) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'tx-action-btn tx-action-primary';
      retryBtn.textContent = '重试';
      retryBtn.addEventListener('click', () => void this.retryTransferTask(t.id));
      ops.appendChild(retryBtn);
    }
    top.append(dirBadge, info, ops);

    const track = document.createElement('div');
    track.className = 'tx-progress-track';
    const fill = document.createElement('div');
    const pct = t.status === 'done' ? 100 : (t.total > 0 ? Math.min(100, Math.round((t.transferred / t.total) * 100)) : 0);
    fill.className = `tx-progress-fill ${t.status}`;
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    const meta = document.createElement('div');
    meta.className = 'tx-card-meta mono';
    const sizeSpan = document.createElement('span');
    sizeSpan.textContent = t.total > 0 ? `${formatBytes(t.transferred)} / ${formatBytes(t.total)}` : formatBytes(t.transferred || 0);
    const statusSpan = document.createElement('span');
    statusSpan.className = t.status === 'done' ? 'tx-status-done' : t.status === 'error' ? 'tx-status-error' : '';
    statusSpan.textContent = this.formatTaskStatus(t);
    meta.append(sizeSpan, statusSpan);

    card.append(top, track, meta);
    return { root: card, sig: this.txCardSig(t), sub, fill, sizeSpan, statusSpan };
  }

  private updateTransferCard(view: TransferCardView, t: TransferTask): TransferCardView {
    if (view.sig !== this.txCardSig(t)) return this.createTransferCard(t);
    if (view.root.className !== `tx-card status-${t.status}`) {
      view.root.className = `tx-card status-${t.status}`;
    }
    const subClass = `tx-card-sub mono${t.error ? ' is-error' : ''}`;
    if (view.sub.className !== subClass) view.sub.className = subClass;
    const displayPath = t.error ? t.error : (t.localPath || t.remotePath);
    if (view.sub.textContent !== displayPath) {
      view.sub.textContent = displayPath;
      view.sub.title = displayPath;
    }
    const pct = t.status === 'done' ? 100 : (t.total > 0 ? Math.min(100, Math.round((t.transferred / t.total) * 100)) : 0);
    const fillClass = `tx-progress-fill ${t.status}`;
    if (view.fill.className !== fillClass) view.fill.className = fillClass;
    view.fill.style.width = `${pct}%`;
    const sizeText = t.total > 0 ? `${formatBytes(t.transferred)} / ${formatBytes(t.total)}` : formatBytes(t.transferred || 0);
    if (view.sizeSpan.textContent !== sizeText) view.sizeSpan.textContent = sizeText;
    const statusClass = t.status === 'done' ? 'tx-status-done' : t.status === 'error' ? 'tx-status-error' : '';
    if (view.statusSpan.className !== statusClass) view.statusSpan.className = statusClass;
    const statusText = this.formatTaskStatus(t);
    if (view.statusSpan.textContent !== statusText) view.statusSpan.textContent = statusText;
    return view;
  }

  private renderTransferPopoverList(all: TransferTask[]): void {
    if (!this.transferPopoverList) return;
    const filtered = filterTransferTasks(all, this.transferFilter);
    if (!filtered.length) {
      this.txCardCache.clear();
      this.txCardOrder = [];
      const empty = document.createElement('div');
      empty.className = 'tx-empty';
      empty.textContent = this.transferFilter === 'download'
        ? '暂无下载记录'
        : this.transferFilter === 'upload'
          ? '暂无上传记录'
          : '暂无上传或下载记录，拖拽文件或点击下载即可开始。';
      this.transferPopoverList.replaceChildren(empty);
      return;
    }
    const ids = filtered.map((t) => t.id);
    let dirty = ids.length !== this.txCardOrder.length
      || ids.some((id, i) => id !== this.txCardOrder[i])
      || Boolean(this.transferPopoverList.querySelector('.tx-empty'));
    const views: TransferCardView[] = [];
    for (const t of filtered) {
      let view = this.txCardCache.get(t.id);
      if (!view) {
        view = this.createTransferCard(t);
        this.txCardCache.set(t.id, view);
        dirty = true;
      } else {
        const next = this.updateTransferCard(view, t);
        if (next !== view) {
          view = next;
          this.txCardCache.set(t.id, view);
          dirty = true;
        }
      }
      views.push(view);
    }
    const seen = new Set(ids);
    for (const id of Array.from(this.txCardCache.keys())) {
      if (!seen.has(id)) this.txCardCache.delete(id);
    }
    this.txCardOrder = ids;
    // 顺序未变且没有卡片重建时，只原地更新文字/进度条，不触碰 DOM 结构。
    if (dirty) {
      const frag = document.createDocumentFragment();
      for (const view of views) frag.appendChild(view.root);
      this.transferPopoverList.replaceChildren(frag);
    }
  }

  private async collectDroppedFiles(dt: DataTransfer | null): Promise<Array<{ file: File; relativePath?: string }>> {
    if (!dt) return [];
    const items = dt.items;
    const withEntry = items && Array.from(items).filter((i) => typeof (i as DataTransferItem & { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry === 'function');
    if (!withEntry || !withEntry.length) {
      return Array.from(dt.files ?? []).map((file) => ({ file }));
    }
    type FsEntry = { isFile: boolean; isDirectory: boolean; name: string; file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void; createReader?: () => { readEntries: (cb: (list: FsEntry[]) => void, err?: (e: unknown) => void) => void } };
    const out: Array<{ file: File; relativePath?: string }> = [];
    const walk = async (entry: FsEntry, prefix: string): Promise<void> => {
      if (entry.isFile && entry.file) {
        const file = await new Promise<File | null>((resolve) => {
          entry.file!((f) => resolve(f), () => resolve(null));
        });
        if (file) out.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : undefined });
      } else if (entry.isDirectory && entry.createReader) {
        const reader = entry.createReader();
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        while (true) {
          const batch = await new Promise<FsEntry[]>((resolve) => {
            reader.readEntries((list) => resolve(list), () => resolve([]));
          });
          if (!batch.length) break;
          for (const child of batch) await walk(child, nextPrefix);
        }
      }
    };
    const roots: FsEntry[] = [];
    for (const item of withEntry) {
      const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => FsEntry | null }).webkitGetAsEntry?.();
      if (entry) roots.push(entry);
    }
    for (const root of roots) await walk(root, '');
    return out;
  }

  private bindEvents(): void {
    document.getElementById('sftp-sync-term')?.addEventListener('click', () => {
      this.deps.onSyncTerminalPwd?.(this.currentDir);
    });
    document.getElementById('sftp-up')?.addEventListener('click', () => {
      const parts = this.currentDir.split('/').filter(Boolean);
      parts.pop();
      void this.load(`/${parts.join('/')}`);
    });
    this.editPathBtn?.addEventListener('click', () => this.showPathInput(true));
    this.breadcrumbsEl?.addEventListener('dblclick', () => this.showPathInput(true));
    this.pathInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.load(this.pathInput.value);
      } else if (e.key === 'Escape') {
        this.pathInput.value = this.currentDir;
        this.showPathInput(false);
      }
    });
    this.goBtn?.addEventListener('click', () => {
      void this.load(this.pathInput.value);
    });
    document.getElementById('sftp-refresh')?.addEventListener('click', () => {
      this.invalidateCache(this.currentDir);
      void this.load(this.currentDir, 'notify', true);
    });
    document.getElementById('sftp-mkdir')?.addEventListener('click', async () => {
      const sid = this.deps.getActiveSshId();
      const dir = this.currentDir;
      const name = await this.deps.promptText('新建远程目录名');
      if (!sid || !name) return;
      if (name.includes('/') || name.includes('\\')) {
        this.deps.toast('目录名里不能带斜杠', 'error');
        return;
      }
      try {
        await webApi.sftpMkdir(sid, `${dir === '/' ? '' : dir}/${name}`);
        this.invalidateCache(dir);
        await this.load(dir, 'notify', true);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : '新建目录失败', 'error');
      }
    });
    this.archiveCurrentBtn?.addEventListener('click', () => void this.triggerArchiveDownload(this.currentDir, true));
    this.archiveFastBtn?.addEventListener('click', () => void this.triggerArchiveDownload(this.currentDir, false));
    this.selectAllEl?.addEventListener('change', () => {
      const checked = Boolean(this.selectAllEl?.checked);
      if (this.hydrationPromise) {
        // 完整列表尚未到齐：记录意图，待补齐完成后对全量可见项执行，不误选成首屏 200 项。
        this.pendingSelectAll = checked;
        return;
      }
      this.applySelectAll(checked);
    });
    document.getElementById('sftp-batch-targz')?.addEventListener('click', () => void this.downloadSelectedItems(true));
    document.getElementById('sftp-batch-tar')?.addEventListener('click', () => void this.downloadSelectedItems(false));
    document.getElementById('sftp-batch-delete')?.addEventListener('click', () => void this.deleteSelectedItems());
    document.getElementById('sftp-batch-clear')?.addEventListener('click', () => {
      this.selectedPaths.clear();
      this.applyFilter(false, true);
    });
    this.txSumEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setTransferPanelOpen(!this.transferPanelOpen);
    });
    this.navTransferBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setTransferPanelOpen(!this.transferPanelOpen);
    });
    this.transferPopover?.addEventListener('click', (e) => e.stopPropagation());
    document.getElementById('transfer-popover-close')?.addEventListener('click', () => this.setTransferPanelOpen(false));
    document.getElementById('transfer-dir-change')?.addEventListener('click', () => void this.pickAndSaveDownloadDir());
    document.getElementById('transfer-dir-open')?.addEventListener('click', () => {
      void webApi.openDownloadDir().catch((err) => this.deps.toast(err instanceof Error ? err.message : '无法打开下载目录', 'error'));
    });
    for (const tabId of ['tx-tab-all', 'tx-tab-download', 'tx-tab-upload']) {
      document.getElementById(tabId)?.addEventListener('click', () => {
        const btn = document.getElementById(tabId);
        const filter = (btn?.dataset.txFilter as TransferFilter | undefined) || 'all';
        this.transferFilter = filter;
        for (const id of ['tx-tab-all', 'tx-tab-download', 'tx-tab-upload']) {
          const el = document.getElementById(id);
          const active = id === tabId;
          el?.classList.toggle('active', active);
          el?.setAttribute('aria-selected', String(active));
        }
        this.renderTransfers();
      });
    }
    document.getElementById('transfer-cancel-all')?.addEventListener('click', () => this.cancelAllTransfers());
    document.getElementById('transfer-clear-done')?.addEventListener('click', () => {
      for (const [id, task] of Array.from(this.transfers.entries())) {
        if (task.status !== 'running') {
          this.transfers.delete(id);
          this.retryableUploads.delete(id);
          this.retryableDownloads.delete(id);
        }
      }
      this.renderTransfers();
    });
    const fileInput = document.getElementById('sftp-file-input') as HTMLInputElement;
    const folderInput = document.getElementById('sftp-folder-input') as HTMLInputElement | null;
    document.getElementById('sftp-upload')?.addEventListener('click', () => fileInput.click());
    document.getElementById('sftp-upload-folder')?.addEventListener('click', () => folderInput?.click());
    fileInput.addEventListener('change', () => {
      void this.uploadFiles(fileInput.files);
      fileInput.value = '';
    });
    folderInput?.addEventListener('change', () => {
      void this.uploadFiles(folderInput.files);
      folderInput.value = '';
    });
    let dragCounter = 0;
    this.wrapEl.addEventListener('scroll', () => this.scheduleVirtualScroll(), { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.renderVisibleRows(true)).observe(this.wrapEl);
    } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => this.renderVisibleRows(true));
    }
    this.wrapEl.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCounter++;
      if (this.dragOverlay) {
        if (this.dragTarget) this.dragTarget.textContent = this.currentDir;
        this.dragOverlay.classList.remove('hidden');
      }
    });
    this.wrapEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (this.dragOverlay && this.dragOverlay.classList.contains('hidden')) {
        if (this.dragTarget) this.dragTarget.textContent = this.currentDir;
        this.dragOverlay.classList.remove('hidden');
      }
    });
    this.wrapEl.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        this.dragOverlay?.classList.add('hidden');
      }
    });
    this.wrapEl.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      this.dragOverlay?.classList.add('hidden');
      void (async () => {
        const dropped = await this.collectDroppedFiles(e.dataTransfer);
        if (dropped.length) await this.uploadPreparedFiles(dropped);
      })();
    });
    this.editorContent.addEventListener('input', () => {
      this.updateEditorGutter();
      this.checkEditorDirty();
      this.updateEditorCursorInfo();
    });
    this.editorContent.addEventListener('scroll', () => {
      if (this.editorGutter) this.editorGutter.scrollTop = this.editorContent.scrollTop;
    });
    this.editorContent.addEventListener('click', () => this.updateEditorCursorInfo());
    this.editorContent.addEventListener('keyup', () => this.updateEditorCursorInfo());
    this.editorContent.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void this.saveEditorContent();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const start = this.editorContent.selectionStart;
        const end = this.editorContent.selectionEnd;
        const val = this.editorContent.value;
        if (start === end) {
          this.editorContent.value = val.substring(0, start) + '  ' + val.substring(end);
          this.editorContent.selectionStart = this.editorContent.selectionEnd = start + 2;
        } else {
          const before = val.substring(0, start);
          const after = val.substring(end);
          const lineStart = before.lastIndexOf('\n') + 1;
          const fullBlock = val.substring(lineStart, end);
          const lines = fullBlock.split('\n');
          if (e.shiftKey) {
            const outdented = lines.map((l) => (l.startsWith('  ') ? l.slice(2) : l.startsWith(' ') ? l.slice(1) : l)).join('\n');
            this.editorContent.value = val.substring(0, lineStart) + outdented + after;
            this.editorContent.selectionStart = start;
            this.editorContent.selectionEnd = lineStart + outdented.length;
          } else {
            const indented = lines.map((l) => '  ' + l).join('\n');
            this.editorContent.value = val.substring(0, lineStart) + indented + after;
            this.editorContent.selectionStart = start + 2;
            this.editorContent.selectionEnd = lineStart + indented.length;
          }
        }
        this.updateEditorGutter();
        this.checkEditorDirty();
        this.updateEditorCursorInfo();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        void this.handleCloseEditor();
      }
    });

    this.editorMaximizeBtn?.addEventListener('click', () => {
      const isMax = this.editorDlg.classList.toggle('maximized');
      if (this.editorMaximizeBtn) {
        this.editorMaximizeBtn.textContent = isMax ? '❐ 还原' : '⛶ 最大化';
      }
    });

    this.editorReloadBtn?.addEventListener('click', () => {
      if (!this.editingPath) return;
      const path = this.editingPath;
      void (async () => {
        if (this.isEditorDirty) {
          const ok = await this.deps.confirm('重新载入这个文件？', '未保存的修改会被远端内容覆盖。', '重新载入');
          if (!ok) return;
        }
        await this.openEditor(path);
      })();
    });

    this.editorDlg.addEventListener('cancel', (event) => {
      event.preventDefault();
      void this.handleCloseEditor();
    });
    document.getElementById('cancel-editor')?.addEventListener('click', () => void this.handleCloseEditor());
    this.closeEditorBtn?.addEventListener('click', () => void this.handleCloseEditor());
    document.getElementById('editor-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = await this.saveEditorContent();
      if (ok) this.finishEditor();
    });

    // 内存极速过滤搜索（0 网络开销）
    this.filterInput?.addEventListener('input', () => {
      this.filterQuery = this.filterInput?.value.trim() ?? '';
      // 连续键入时只重建最后一次过滤结果，Esc 仍同步清空。
      window.clearTimeout(this.filterTimer);
      const filterDelayMs = 100;
      this.filterTimer = window.setTimeout(() => this.applyFilter(), filterDelayMs);
    });
    this.filterInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.filterInput) this.filterInput.value = '';
        window.clearTimeout(this.filterTimer);
        this.filterQuery = '';
        this.applyFilter();
        this.filterInput?.blur();
      }
    });

    // 表头多维排序（名称、大小、时间）
    document.getElementById('th-sort-name')?.addEventListener('click', () => this.setSort('name'));
    document.getElementById('th-sort-size')?.addEventListener('click', () => this.setSort('size'));
    document.getElementById('th-sort-mtime')?.addEventListener('click', () => this.setSort('mtime'));

    // 右键上下文菜单与空白处菜单
    this.wrapEl.addEventListener('contextmenu', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('thead')) return;
      e.preventDefault();
      this.openBlankContextMenu(e.clientX, e.clientY);
    });

    document.getElementById('ctx-file-open')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (!entry) return;
      if (entry.kind === 'dir') {
        void this.load(entry.path);
      } else if (entry.kind === 'file') {
        void this.openEditor(entry.path);
      } else {
        void this.openSymlink(entry.path);
      }
    });

    document.getElementById('ctx-file-download')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (!entry) return;
      if (entry.kind === 'dir') {
        void this.triggerArchiveDownload(entry.path);
      } else {
        void this.triggerDownload(entry.path);
      }
    });

    document.getElementById('ctx-file-copy-path')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (!entry) return;
      void navigator.clipboard.writeText(entry.path);
      this.deps.toast(`已复制路径: ${entry.path}`);
    });

    document.getElementById('ctx-file-copy-name')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (!entry) return;
      void navigator.clipboard.writeText(entry.name);
      this.deps.toast(`已复制文件名: ${entry.name}`);
    });

    document.getElementById('ctx-file-rename')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (entry) void this.renameItem(entry);
    });

    document.getElementById('ctx-file-chmod')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (entry) void this.chmodItem(entry);
    });

    document.getElementById('ctx-file-delete')?.addEventListener('click', () => {
      const entry = this.activeContextEntry;
      this.closeContextMenus();
      if (entry) void this.deleteItem(entry);
    });

    document.getElementById('ctx-blank-mkdir')?.addEventListener('click', () => {
      this.closeContextMenus();
      document.getElementById('sftp-mkdir')?.click();
    });

    document.getElementById('ctx-blank-upload')?.addEventListener('click', () => {
      this.closeContextMenus();
      fileInput.click();
    });

    document.getElementById('ctx-blank-refresh')?.addEventListener('click', () => {
      this.closeContextMenus();
      this.invalidateCache(this.currentDir);
      void this.load(this.currentDir, 'notify', true);
    });

    document.getElementById('ctx-blank-copy-path')?.addEventListener('click', () => {
      this.closeContextMenus();
      void navigator.clipboard.writeText(this.currentDir);
      this.deps.toast(`已复制当前路径: ${this.currentDir}`);
    });

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('click', (e) => {
        this.closeContextMenus();
        const target = e.target as Node | null;
        if (this.transferPanelOpen && target && !this.navTransferWrap?.contains(target)) {
          this.setTransferPanelOpen(false);
        }
      });

      // SFTP 快捷键支持 (Backspace 返回上一级, F5 刷新, Ctrl+F 搜索过滤)
      document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          this.closeContextMenus();
          if (this.transferPanelOpen) this.setTransferPanelOpen(false);
          return;
        }

        const sftpPanel = document.getElementById('view-sftp');
        const activeEl = document.activeElement as HTMLElement | null;
        const inTerminal = Boolean(activeEl?.closest('#view-terminal, .xterm'));
        const isSftpVisible = Boolean(
          sftpPanel && (sftpPanel.offsetParent !== null || document.querySelector('.app')?.getAttribute('data-view') === 'sftp')
        );
        if (!isSftpVisible || inTerminal) return;

        const isInputActive = activeEl && (
          activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          Boolean(activeEl.closest('dialog[open]'))
        );

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
          if (!activeEl?.closest('dialog[open]') && this.filterInput && !this.filterInput.disabled) {
            e.preventDefault();
            this.filterInput.focus();
            this.filterInput.select();
          }
          return;
        }

        if (!isInputActive) {
          if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) {
            e.preventDefault();
            const parts = this.currentDir.split('/').filter(Boolean);
            parts.pop();
            void this.load(`/${parts.join('/')}`);
          } else if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) {
            e.preventDefault();
            this.invalidateCache(this.currentDir);
            void this.load(this.currentDir, 'notify', true);
          }
        }
      });
    }
  }
}
