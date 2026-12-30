import type { HostGroup, PublicHost } from '../shared/types.js';
import { webApi } from './api-client.js';
import {
  MAX_GROUP_DEPTH,
  buildGroupTree,
  computeGroupReorder,
  computeGroupSearchAutoExpand,
  computeHostSelection,
  hostsNeedingGroupMove,
  rectsIntersect,
  resolveBoxSelection,
  resolveEffectiveGroupId,
  sanitizeCollapsedKeys,
  type GroupDropPosition,
  type GroupTreeNode,
} from './session-logic.js';

const HOST_DRAG_MIME = 'application/x-tianshell-host-ids';
const GROUP_DRAG_MIME = 'application/x-tianshell-group-id';
const COLLAPSED_STORAGE_KEY = 'tianshell.hostTree.collapsed.v1';
const UNGROUP_KEY = '__none__';
const MARQUEE_THRESHOLD_PX = 4;
const UNGROUP_DROP_DEFAULT_TEXT = '拖到此处移回「未分组主机」';
const ROOT_GROUP_DROP_DEFAULT_TEXT = '拖到此处移回顶级分组';
const BATCH_CONNECT_CONFIRM_THRESHOLD = 5;

export interface HostUiState {
  connecting: boolean;
  cancelling: boolean;
  error: string | null;
  selected: boolean;
}

export interface HostTreeDeps {
  onOpenHost: (hostId: string) => void;
  onOpenAnother: (hostId: string) => void;
  onOpenHosts?: (hostIds: string[]) => void;
  onSelectHost?: (hostId: string | null) => void;
  onSelectionChange?: (hostIds: string[], primaryId: string | null) => void;
  onCancelConnect?: (hostId: string) => void;
  toast: (msg: string, kind?: 'info' | 'error') => void;
  promptText: (title: string, defaultVal?: string) => Promise<string | null>;
  confirm: (title: string, body: string) => Promise<boolean>;
  getActiveHostIds?: () => Set<string>;
  getHostUi?: (hostId: string) => HostUiState | undefined;
}

interface ContextMenuEntry {
  kind: 'item' | 'divider' | 'header';
  label?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onClick?: () => void;
  submenu?: ContextMenuEntry[];
}

export class HostTreeController {
  hosts: PublicHost[] = [];
  groups: HostGroup[] = [];
  private editingHost: PublicHost | null = null;
  private readonly collapsed = new Set<string>();
  private readonly selectedHostIds = new Set<string>();
  private selectionAnchorId: string | null = null;
  private visibleHostIds: string[] = [];
  private draggingHostIds: string[] = [];
  private draggingGroupId: string | null = null;
  private activeDropEl: HTMLElement | null = null;
  private activeGroupDrop: { el: HTMLElement; position: GroupDropPosition } | null = null;
  private readonly movingHostIds = new Set<string>();
  private dragBadgeEl: HTMLElement | null = null;
  private isBoxSelecting = false;
  private boxSelectMode = false;
  private suppressNextClick = false;
  private cleanupMarquee: (() => void) | null = null;
  private submenuTriggerEl: HTMLElement | null = null;
  private filterTimer: number | null = null;
  // 主机行按内容签名复用，刷新/切换连接状态时只重绘变化的行，避免整树重建节点和监听器。
  private readonly hostRowCache = new Map<string, { el: HTMLElement; sig: string }>();

  constructor(private readonly deps: HostTreeDeps) {
    this.loadCollapsedState();
    this.bindEvents();
  }

  private loadCollapsedState(): void {
    try {
      const raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item) this.collapsed.add(item);
        }
      }
    } catch {
      // Ignore corrupt or inaccessible localStorage.
    }
  }

  private saveCollapsedState(): void {
    try {
      window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(Array.from(this.collapsed)));
    } catch {
      // Ignore storage quota or sandbox errors.
    }
  }

  private pruneCollapsedState(): void {
    const validGroupIds = new Set(this.groups.map((g) => g.id));
    const cleaned = sanitizeCollapsedKeys(Array.from(this.collapsed), validGroupIds);
    if (cleaned.length !== this.collapsed.size) {
      this.collapsed.clear();
      for (const k of cleaned) this.collapsed.add(k);
      this.saveCollapsedState();
    }
  }

  private expandAllGroups(): void {
    if (this.collapsed.size === 0) return;
    this.collapsed.clear();
    this.saveCollapsedState();
    this.render();
  }

  private collapseAllGroups(): void {
    for (const g of this.groups) this.collapsed.add(g.id);
    this.collapsed.add(UNGROUP_KEY);
    this.saveCollapsedState();
    this.render();
  }

  async refresh(): Promise<void> {
    const res = await webApi.getHosts();
    this.hosts = res.hosts;
    this.groups = res.groups;
    this.pruneCollapsedState();
    (document.getElementById('data-dir') as HTMLElement).textContent = res.dataDir;
    this.render();
  }

  /** 外部同步当前选中主机（如切换标签页或新开 SSH 时），保持单选高亮一致。 */
  setSelection(hostIds: readonly string[], anchorId: string | null = null): void {
    this.applySelection(hostIds, anchorId ?? hostIds[hostIds.length - 1] ?? null);
  }

  getSelectedHostIds(): string[] {
    return Array.from(this.selectedHostIds);
  }

  private applySelection(hostIds: readonly string[], anchorId: string | null): void {
    const validIds = new Set(this.hosts.map((h) => h.id));
    this.selectedHostIds.clear();
    for (const id of hostIds) {
      if (validIds.has(id)) this.selectedHostIds.add(id);
    }
    this.selectionAnchorId = anchorId && validIds.has(anchorId) ? anchorId : null;
    this.syncSelectionDom();
    const list = Array.from(this.selectedHostIds);
    const primary = this.selectionAnchorId && this.selectedHostIds.has(this.selectionAnchorId)
      ? this.selectionAnchorId
      : (list[list.length - 1] ?? null);
    this.deps.onSelectionChange?.(list, primary);
    this.deps.onSelectHost?.(primary);
  }

  private syncSelectionDom(): void {
    document.querySelectorAll<HTMLElement>('#host-tree .host-item').forEach((el) => {
      const id = el.dataset.hostId ?? '';
      const selected = Boolean(id && this.selectedHostIds.has(id));
      el.classList.toggle('selected', selected);
      el.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
    const bar = document.getElementById('host-selection-bar');
    const countEl = document.getElementById('host-selection-count');
    const count = this.selectedHostIds.size;
    if (bar && countEl) {
      bar.classList.toggle('hidden', count <= 1);
      if (count > 1) {
        countEl.textContent = `已选 ${count} 台`;
      }
    }
  }

  render(): void {
    this.closeContextMenus();
    const q = (document.getElementById('filter') as HTMLInputElement).value.trim().toLowerCase();
    const tree = document.getElementById('host-tree') as HTMLElement;
    tree.textContent = '';
    this.activeDropEl = null;
    this.activeGroupDrop = null;
    this.visibleHostIds = [];

    const validHostIds = new Set(this.hosts.map((h) => h.id));
    const canDragHost = this.groups.length > 0;
    this.draggingHostIds = canDragHost ? this.draggingHostIds.filter((id) => validHostIds.has(id)) : [];
    const { roots, byId } = buildGroupTree(this.groups);
    if (this.draggingGroupId && !byId.has(this.draggingGroupId)) {
      this.draggingGroupId = null;
    }
    const draggingSubgroup = Boolean(this.draggingGroupId && byId.get(this.draggingGroupId)?.parentId);
    tree.classList.toggle('is-dragging-host', this.draggingHostIds.length > 0);
    tree.classList.toggle('is-dragging-subgroup', draggingSubgroup);

    if (!q && this.hosts.length === 0 && this.groups.length === 0) {
      const note = document.createElement('p');
      note.className = 'tree-empty';
      note.textContent = '还没有主机。用「+ 主机」添加，列表会跟着变。';
      tree.appendChild(note);
      this.hostRowCache.clear();
      this.applySelection([], null);
      return;
    }

    const activeIds = this.deps.getActiveHostIds?.() ?? new Set<string>();
    const filtered = this.hosts.filter(
      (h) => !q || h.alias.toLowerCase().includes(q) || h.host.toLowerCase().includes(q) || (h.tags ?? []).some((t) => t.toLowerCase().includes(q)),
    );
    const directHostsByGroup = new Map<string | null, PublicHost[]>();
    for (const h of filtered) {
      const key = resolveEffectiveGroupId(h.groupId, this.groups);
      const list = directHostsByGroup.get(key);
      if (list) list.push(h);
      else directHostsByGroup.set(key, [h]);
    }

    const autoExpand = q
      ? computeGroupSearchAutoExpand(
        this.groups,
        Array.from(directHostsByGroup.keys()).filter((k): k is string => k !== null),
      )
      : new Set<string>();

    const subtreeHostIds = (node: GroupTreeNode<HostGroup>): string[] => {
      const ids = (directHostsByGroup.get(node.group.id) ?? []).map((h) => h.id);
      for (const child of node.children) {
        ids.push(...subtreeHostIds(child));
      }
      return ids;
    };

    const renderGroupNode = (node: GroupTreeNode<HostGroup>): HTMLElement | null => {
      const allIds = subtreeHostIds(node);
      if (q && allIds.length === 0) return null;
      const directHosts = directHostsByGroup.get(node.group.id) ?? [];
      const onlineCount = allIds.filter((id) => activeIds.has(id)).length;
      const isExpanded = q ? autoExpand.has(node.group.id) : !this.collapsed.has(node.group.id);

      const section = document.createElement('section');
      section.className = `group-section group-depth-${node.depth}`;
      section.dataset.groupId = node.group.id;
      this.bindSectionHostDrop(section, node.group.id);

      const hdr = this.buildGroupHeader({
        id: node.group.id,
        title: node.group.name,
        depth: node.depth,
        expanded: isExpanded,
        totalCount: allIds.length,
        onlineCount,
        subtreeHostIds: allIds,
        directHostCount: directHosts.length,
        childGroupCount: node.children.length,
      });
      section.appendChild(hdr);

      if (isExpanded && (directHosts.length > 0 || node.children.length > 0)) {
        const childrenWrap = document.createElement('div');
        childrenWrap.className = 'group-children';
        for (const h of directHosts) {
          this.visibleHostIds.push(h.id);
          childrenWrap.appendChild(this.getHostRow(h, activeIds));
        }
        for (const child of node.children) {
          const childEl = renderGroupNode(child);
          if (childEl) {
            childEl.classList.add('is-nested-group');
            childrenWrap.appendChild(childEl);
          }
        }
        section.appendChild(childrenWrap);
      }
      return section;
    };

    for (const root of roots) {
      const el = renderGroupNode(root);
      if (el) tree.appendChild(el);
    }

    const ungroupedHosts = directHostsByGroup.get(null) ?? [];
    const showUngrouped = ungroupedHosts.length > 0 || this.groups.length === 0;
    if (showUngrouped && (!q || ungroupedHosts.length > 0)) {
      const section = document.createElement('section');
      section.className = 'group-section group-depth-0';
      section.dataset.groupId = '';
      this.bindSectionHostDrop(section, null);
      const isExpanded = q ? true : !this.collapsed.has(UNGROUP_KEY);
      const ungroupedIds = ungroupedHosts.map((h) => h.id);
      const onlineCount = ungroupedIds.filter((id) => activeIds.has(id)).length;
      section.appendChild(this.buildGroupHeader({
        id: null,
        title: '未分组主机',
        depth: 0,
        expanded: isExpanded,
        totalCount: ungroupedHosts.length,
        onlineCount,
        subtreeHostIds: ungroupedIds,
        directHostCount: ungroupedHosts.length,
        childGroupCount: 0,
      }));
      if (isExpanded) {
        for (const h of ungroupedHosts) {
          this.visibleHostIds.push(h.id);
          section.appendChild(this.getHostRow(h, activeIds));
        }
      }
      tree.appendChild(section);
    }

    if (canDragHost && !showUngrouped) {
      const ungroupZone = document.createElement('div');
      ungroupZone.className = 'group-drop-ungroup host-ungroup-zone';
      ungroupZone.dataset.groupId = '';
      ungroupZone.textContent = UNGROUP_DROP_DEFAULT_TEXT;
      this.bindSectionHostDrop(ungroupZone, null);
      tree.appendChild(ungroupZone);
    }

    if (this.groups.some((g) => Boolean(g.parentId))) {
      const rootZone = document.createElement('div');
      rootZone.className = 'group-drop-ungroup group-root-zone';
      rootZone.textContent = ROOT_GROUP_DROP_DEFAULT_TEXT;
      this.bindRootGroupDrop(rootZone);
      tree.appendChild(rootZone);
    }

    if (q && this.visibleHostIds.length === 0) {
      const note = document.createElement('p');
      note.className = 'tree-empty';
      note.textContent = `没有匹配「${q}」的主机。`;
      tree.appendChild(note);
    }
    // 只清理已删除主机的缓存；折叠/过滤/搜索隐藏的行保留下来，展开或清空搜索时直接复用 DOM 与监听器。
    for (const id of Array.from(this.hostRowCache.keys())) {
      if (!validHostIds.has(id)) this.hostRowCache.delete(id);
    }
    const visible = new Set(this.visibleHostIds);
    const selected = Array.from(this.selectedHostIds).filter((id) => visible.has(id));
    const anchor = this.selectionAnchorId && visible.has(this.selectionAnchorId) ? this.selectionAnchorId : null;
    if (selected.length !== this.selectedHostIds.size || anchor !== this.selectionAnchorId) {
      this.applySelection(selected, anchor);
    } else {
      this.syncSelectionDom();
    }
  }

  private buildGroupHeader(meta: {
    id: string | null;
    title: string;
    depth: number;
    expanded: boolean;
    totalCount: number;
    onlineCount: number;
    subtreeHostIds: string[];
    directHostCount: number;
    childGroupCount: number;
  }): HTMLElement {
    const key = meta.id ?? UNGROUP_KEY;
    const hdr = document.createElement('div');
    hdr.className = 'group-hdr';
    if (meta.id) {
      hdr.classList.add('draggable-group');
      hdr.draggable = true;
      if (this.draggingGroupId === meta.id) hdr.classList.add('dragging-group');
      this.bindGroupDragAndDrop(hdr, meta.id);
    }

    const toggle = document.createElement('span');
    toggle.className = 'group-toggle';
    toggle.setAttribute('role', 'button');
    toggle.setAttribute('tabindex', '0');
    toggle.setAttribute('aria-expanded', meta.expanded ? 'true' : 'false');
    const arrow = document.createElement('span');
    arrow.textContent = meta.expanded ? '▾' : '▸';
    const titleText = document.createElement('span');
    titleText.className = 'group-title-text';
    titleText.textContent = meta.title;
    const count = document.createElement('span');
    count.className = 'group-count';
    if (meta.onlineCount > 0) {
      const online = document.createElement('span');
      online.className = 'group-count-online';
      online.textContent = String(meta.onlineCount);
      count.append('(', online, `/${meta.totalCount})`);
      count.title = `在线 ${meta.onlineCount} / 共 ${meta.totalCount} 台主机`;
    } else {
      count.textContent = `(${meta.totalCount})`;
    }
    toggle.append(arrow, titleText, count);

    const doToggle = () => {
      if (this.collapsed.has(key)) this.collapsed.delete(key);
      else this.collapsed.add(key);
      this.saveCollapsedState();
      this.render();
    };
    toggle.addEventListener('click', doToggle);
    toggle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        doToggle();
      }
    });
    hdr.appendChild(toggle);

    if (meta.id) {
      const groupId = meta.id;
      const currentName = meta.title;
      const groupOps = document.createElement('span');
      groupOps.className = 'group-ops';

      const rename = document.createElement('button');
      rename.type = 'button';
      rename.className = 'group-rename';
      rename.textContent = '重命名';
      rename.setAttribute('aria-label', `重命名分组 ${meta.title}`);
      rename.addEventListener('click', (event) => {
        event.stopPropagation();
        void this.renameGroup(groupId, currentName);
      });

      const delGroup = document.createElement('button');
      delGroup.type = 'button';
      delGroup.className = 'group-delete danger';
      delGroup.textContent = '删除';
      delGroup.setAttribute('aria-label', `删除分组 ${meta.title}`);
      delGroup.addEventListener('click', (event) => {
        event.stopPropagation();
        void this.deleteGroup(groupId, currentName, meta.directHostCount, meta.childGroupCount);
      });

      groupOps.append(rename, delGroup);
      hdr.appendChild(groupOps);
    }

    const dropHint = document.createElement('span');
    dropHint.className = 'group-drop-hint';
    dropHint.setAttribute('aria-hidden', 'true');
    dropHint.textContent = meta.id ? '移至此分组' : '移出分组';
    hdr.appendChild(dropHint);

    hdr.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.openGroupContextMenu(e.clientX, e.clientY, meta);
    });
    return hdr;
  }

  private hostRowSig(h: PublicHost, activeIds: ReadonlySet<string>, canDrag: boolean): string {
    const ui = this.deps.getHostUi?.(h.id);
    return [
      h.alias,
      h.host,
      h.port,
      h.username,
      h.jumpHostId ?? '',
      (h.tags ?? []).join(','),
      activeIds.has(h.id) ? '1' : '0',
      canDrag ? '1' : '0',
      this.draggingHostIds.includes(h.id) ? '1' : '0',
      ui?.connecting ? '1' : '0',
      ui?.cancelling ? '1' : '0',
      ui?.error ?? '',
    ].join('|');
  }

  private getHostRow(h: PublicHost, activeIds: ReadonlySet<string>): HTMLElement {
    const canDrag = this.groups.length > 0;
    const sig = this.hostRowSig(h, activeIds, canDrag);
    let cached = this.hostRowCache.get(h.id);
    if (!cached || cached.sig !== sig) {
      cached = { el: this.renderHostRow(h, activeIds), sig };
      this.hostRowCache.set(h.id, cached);
    }
    return cached.el;
  }

  private renderHostRow(h: PublicHost, activeIds: ReadonlySet<string>): HTMLElement {
    const item = document.createElement('div');
    item.className = 'host-item';
    item.id = `host-${h.id}`;
    item.dataset.hostId = h.id;
    const canDrag = this.groups.length > 0;
    item.draggable = canDrag;
    if (canDrag) item.classList.add('draggable');
    if (this.draggingHostIds.includes(h.id)) item.classList.add('dragging');
    item.addEventListener('dragstart', (e) => {
      const target = e.target as HTMLElement | null;
      if (e.altKey || this.isBoxSelecting || this.groups.length === 0 || target?.closest('.host-actions, button')) {
        e.preventDefault();
        return;
      }
      if (this.boxSelectMode && !this.selectedHostIds.has(h.id)) {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      this.closeContextMenus();
      if (!this.selectedHostIds.has(h.id)) {
        this.applySelection([h.id], h.id);
      }
      const visibleDrag = this.visibleHostIds.filter((id) => this.selectedHostIds.has(id));
      this.draggingHostIds = visibleDrag.includes(h.id) ? visibleDrag : [h.id];
      for (const id of this.draggingHostIds) {
        document.getElementById(`host-${id}`)?.classList.add('dragging');
      }
      document.getElementById('host-tree')?.classList.add('is-dragging-host');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(HOST_DRAG_MIME, JSON.stringify(this.draggingHostIds));
        if (this.draggingHostIds.length > 1) {
          this.showDragBadge(e.dataTransfer, `移动 ${this.draggingHostIds.length} 台主机`);
        }
      }
    });
    item.addEventListener('dragend', () => this.clearDragState());

    const ui = this.deps.getHostUi?.(h.id);
    const isOnline = activeIds.has(h.id);
    const isSelected = this.selectedHostIds.has(h.id);
    if (isSelected) item.classList.add('selected');
    if (ui?.connecting) item.classList.add('connecting');
    if (ui?.error) item.classList.add('failed');
    item.setAttribute('aria-selected', isSelected ? 'true' : 'false');

    const left = document.createElement('div');
    left.className = 'host-info';
    const alias = document.createElement('div');
    alias.className = 'host-alias';
    if (isOnline) {
      const dot = document.createElement('span');
      dot.className = 'online-dot';
      dot.title = '在线活跃连接中';
      alias.appendChild(dot);
    }
    const aliasText = document.createTextNode(`${h.jumpHostId ? '🔀 ' : ''}${h.alias}`);
    alias.appendChild(aliasText);
    const aiBadge = resolveHostAiBadge(h.tags);
    if (aiBadge) {
      const badge = document.createElement('span');
      badge.className = `host-ai-badge ${aiBadge.cls}`;
      badge.textContent = aiBadge.label;
      badge.title = aiBadge.title;
      alias.appendChild(badge);
    }
    const meta = document.createElement('div');
    meta.className = 'host-meta mono';
    meta.textContent = `${h.username}@${h.host}:${h.port}`;
    left.append(alias, meta);
    if (ui?.error) {
      const err = document.createElement('div');
      err.className = 'host-error';
      err.textContent = ui.error;
      left.append(err);
    }

    const ops = document.createElement('div');
    ops.className = 'host-actions';
    const connectBtn = document.createElement('button');
    connectBtn.type = 'button';
    connectBtn.className = 'host-connect-btn';
    if (ui?.cancelling) {
      connectBtn.textContent = '取消中';
      connectBtn.disabled = true;
    } else if (ui?.connecting) {
      connectBtn.textContent = '取消';
      connectBtn.title = '取消这次连接';
      connectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deps.onCancelConnect?.(h.id);
      });
    } else if (isOnline) {
      connectBtn.textContent = '切换';
      connectBtn.title = '切到这台主机已经打开的会话';
      connectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deps.onOpenHost(h.id);
      });
    } else {
      connectBtn.textContent = '连接';
      connectBtn.title = '连接此远程主机';
      connectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deps.onOpenHost(h.id);
      });
    }
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'host-btn-icon';
    editBtn.textContent = '✏️';
    editBtn.title = '编辑主机配置';
    editBtn.setAttribute('aria-label', '编辑主机');
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const current = this.hosts.find((item) => item.id === h.id) ?? h;
      this.openModal(current);
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'host-btn-icon';
    delBtn.textContent = '🗑️';
    delBtn.title = '删除主机';
    delBtn.setAttribute('aria-label', `删除主机 ${h.alias}`);
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.deleteHostsWithConfirm([h.id]);
    });
    ops.append(connectBtn);
    if (isOnline && !ui?.connecting) {
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'host-again-btn';
      again.textContent = '再开';
      again.title = '再开一个 SSH 会话，当前标签保留';
      again.setAttribute('aria-label', `再开一个到 ${h.alias} 的会话`);
      again.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deps.onOpenAnother(h.id);
      });
      ops.append(again);
    }
    ops.append(editBtn, delBtn);
    item.append(left, ops);
    item.addEventListener('click', (event) => {
      if ((event.target as HTMLElement | null)?.closest('.host-actions, button')) return;
      document.getElementById('host-tree')?.focus({ preventScroll: true });
      const next = computeHostSelection({
        visibleIds: this.visibleHostIds,
        currentSelected: Array.from(this.selectedHostIds),
        anchorId: this.selectionAnchorId,
        clickedId: h.id,
        ctrlKey: event.ctrlKey || event.metaKey,
        shiftKey: event.shiftKey,
      });
      this.applySelection(next.selected, next.anchorId);
    });
    item.addEventListener('dblclick', (event) => {
      if (event.ctrlKey || event.metaKey) return;
      if ((event.target as HTMLElement | null)?.closest('.host-actions, button')) return;
      if (event.shiftKey) this.deps.onOpenAnother(h.id);
      else this.deps.onOpenHost(h.id);
    });
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.selectedHostIds.has(h.id)) {
        this.applySelection([h.id], h.id);
      }
      const targetIds = this.visibleHostIds.filter((id) => this.selectedHostIds.has(id));
      this.openHostContextMenu(e.clientX, e.clientY, targetIds.length > 0 ? targetIds : [h.id]);
    });
    return item;
  }

  openModal(host: PublicHost | null, defaultGroupId?: string | null): void {
    this.editingHost = host;
    const dlg = document.getElementById('host-dialog') as HTMLDialogElement;
    (document.getElementById('dialog-title') as HTMLElement).textContent = host ? `编辑 ${host.alias}` : '添加主机';
    const { flat } = buildGroupTree(this.groups);
    this.fillSelect('field-group', '默认未分组', flat.map((item) => ({ value: item.group.id, label: item.label })));
    this.fillSelect(
      'field-jump',
      '直连 (无跳板机)',
      this.hosts.filter((c) => !host || c.id !== host.id).map((c) => ({ value: c.id, label: `${c.alias} (${c.host})` })),
    );
    (document.getElementById('field-alias') as HTMLInputElement).value = host?.alias ?? '';
    (document.getElementById('field-host') as HTMLInputElement).value = host?.host ?? '';
    (document.getElementById('field-port') as HTMLInputElement).value = String(host?.port ?? 22);
    (document.getElementById('field-user') as HTMLInputElement).value = host?.username ?? '';
    const initialGroupId = host ? (host.groupId ?? '') : (defaultGroupId ?? '');
    (document.getElementById('field-group') as HTMLSelectElement).value = initialGroupId;
    (document.getElementById('field-jump') as HTMLSelectElement).value = host?.jumpHostId ?? '';
    (document.getElementById('field-tags') as HTMLInputElement).value = (host?.tags ?? []).join(', ');
    (document.getElementById('field-notes') as HTMLInputElement).value = host?.notes ?? '';
    const password = document.getElementById('field-password') as HTMLInputElement;
    const key = document.getElementById('field-key') as HTMLTextAreaElement;
    const phrase = document.getElementById('field-passphrase') as HTMLInputElement;
    password.value = '';
    key.value = '';
    phrase.value = '';
    const pick = document.getElementById('pick-key-file') as HTMLInputElement | null;
    if (pick) pick.value = '';
    (document.getElementById('field-clear-fp') as HTMLInputElement).checked = false;
    password.placeholder = host?.authType === 'password' ? '留空则继续使用已保存的密码' : '登录密码';
    key.placeholder = host?.authType === 'privateKey'
      ? '留空则继续使用已保存的私钥'
      : '粘贴 OpenSSH ed25519、PKCS#8 或 PEM 私钥。加密私钥请填写下面的口令';
    phrase.placeholder = host?.hasPassphrase ? '留空则继续使用已保存的口令' : '私钥口令，没有就留空';
    this.fillSudo(host);
    this.setAuth(host?.authType ?? 'password');
    (document.getElementById('form-error') as HTMLElement).textContent = '';
    document.getElementById('clear-fp-row')?.classList.toggle('hidden', !host?.fingerprint);
    dlg.showModal();
  }

  /** 每次打开都重置敏感输入，防止上一台主机的授权沿用到下一台。 */
  private fillSudo(host?: PublicHost | null): void {
    sudoInput('sudo-user').value = host?.sudoUsername ?? '';
    const password = sudoInput('sudo-password');
    password.value = '';
    password.disabled = false;
    password.placeholder = host?.hasSudoPassword ? '留空保留已保存的密码' : '默认使用登录密码';
    sudoInput('clear-sudo').checked = false;
    document.getElementById('clear-sudo-row')?.classList.toggle('hidden', !host?.hasSudoPassword);
    sudoInput('auto-sudo').checked = host?.autoSudo ?? true;
    sudoInput('read-credentials').checked = host?.allowCredentialRead ?? false;
    sudoInput('read-credentials').disabled = !window.__TIANSHELL_DESKTOP__;
  }

  private setAuth(auth: 'password' | 'privateKey'): void {
    document.querySelectorAll<HTMLInputElement>('input[name="auth"]').forEach((radio) => {
      radio.checked = radio.value === auth;
    });
    document.getElementById('password-field')?.classList.toggle('hidden', auth === 'privateKey');
    document.getElementById('key-field')?.classList.toggle('hidden', auth !== 'privateKey');
  }

  private fillSelect(id: string, defaultLabel: string, opts: Array<{ value: string; label: string }>): void {
    const sel = document.getElementById(id) as HTMLSelectElement;
    sel.textContent = '';
    const def = document.createElement('option');
    def.value = '';
    def.textContent = defaultLabel;
    sel.appendChild(def);
    for (const o of opts) {
      const el = document.createElement('option');
      el.value = o.value;
      el.textContent = o.label;
      sel.appendChild(el);
    }
  }

  private showDragBadge(dt: DataTransfer, label: string): void {
    this.dragBadgeEl?.remove();
    const badge = document.createElement('div');
    badge.className = 'host-drag-badge';
    badge.textContent = label;
    document.body.appendChild(badge);
    this.dragBadgeEl = badge;
    dt.setDragImage(badge, 14, 14);
    window.setTimeout(() => {
      if (this.dragBadgeEl === badge) {
        badge.remove();
        this.dragBadgeEl = null;
      }
    }, 0);
  }

  private setDropTarget(el: HTMLElement | null, hintText?: string): void {
    if (this.activeDropEl && this.activeDropEl !== el) {
      this.resetDropElText(this.activeDropEl);
      this.activeDropEl.classList.remove('drop-target');
    }
    this.activeDropEl = el;
    if (el) {
      el.classList.add('drop-target');
      if (hintText !== undefined) {
        if (el.classList.contains('group-drop-ungroup')) {
          el.textContent = hintText;
        } else {
          const hint = el.querySelector(':scope > .group-hdr > .group-drop-hint');
          if (hint) hint.textContent = hintText;
        }
      }
    }
  }

  private setGroupDropIndicator(el: HTMLElement | null, position: GroupDropPosition | null, hintText?: string): void {
    if (this.activeGroupDrop && (this.activeGroupDrop.el !== el || this.activeGroupDrop.position !== position)) {
      this.clearGroupDropClasses(this.activeGroupDrop.el);
      this.activeGroupDrop = null;
    }
    if (!el || !position) return;
    el.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-target');
    if (el.classList.contains('group-root-zone')) {
      el.classList.add('drop-target');
    } else {
      el.classList.add(`drop-${position}`);
      if (position === 'into' && hintText) {
        const hint = el.querySelector('.group-drop-hint');
        if (hint) hint.textContent = hintText;
      }
    }
    this.activeGroupDrop = { el, position };
  }

  private clearGroupDropClasses(el: HTMLElement): void {
    el.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-target');
    if (el.classList.contains('group-root-zone')) {
      el.textContent = ROOT_GROUP_DROP_DEFAULT_TEXT;
    } else {
      const hint = el.querySelector('.group-drop-hint');
      const sec = el.closest<HTMLElement>('.group-section');
      if (hint) hint.textContent = sec?.dataset.groupId ? '移至此分组' : '移出分组';
    }
  }

  private resetDropElText(el: HTMLElement): void {
    if (el.classList.contains('group-root-zone')) {
      el.textContent = ROOT_GROUP_DROP_DEFAULT_TEXT;
    } else if (el.classList.contains('group-drop-ungroup')) {
      el.textContent = UNGROUP_DROP_DEFAULT_TEXT;
    } else {
      const hint = el.querySelector(':scope > .group-hdr > .group-drop-hint');
      if (hint) hint.textContent = el.dataset.groupId ? '移至此分组' : '移出分组';
    }
  }

  private clearDragState(): void {
    this.draggingHostIds = [];
    this.draggingGroupId = null;
    this.setDropTarget(null);
    this.setGroupDropIndicator(null, null);
    this.dragBadgeEl?.remove();
    this.dragBadgeEl = null;
    const tree = document.getElementById('host-tree');
    tree?.classList.remove('is-dragging-host', 'is-dragging-subgroup');
    document.querySelectorAll('.host-item.dragging').forEach((el) => el.classList.remove('dragging'));
    document.querySelectorAll('.group-hdr.dragging-group').forEach((el) => el.classList.remove('dragging-group'));
  }

  private parseDroppedHostIds(e: DragEvent): string[] {
    if (this.draggingHostIds.length > 0) return this.draggingHostIds.slice();
    const raw = e.dataTransfer?.getData(HOST_DRAG_MIME);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed.filter((id): id is string => typeof id === 'string' && Boolean(id));
    } catch {
      // Ignore malformed drag payloads.
    }
    return [];
  }

  private bindSectionHostDrop(el: HTMLElement, targetGroupId: string | null): void {
    const getPending = (): string[] =>
      hostsNeedingGroupMove(this.draggingHostIds, this.hosts, targetGroupId, this.groups);
    const buildHint = (count: number): string => {
      if (el.classList.contains('group-drop-ungroup')) {
        return count > 1 ? `移出 ${count} 台至「未分组主机」` : UNGROUP_DROP_DEFAULT_TEXT;
      }
      if (targetGroupId) return count > 1 ? `移入 ${count} 台` : '移至此分组';
      return count > 1 ? `移出 ${count} 台` : '移出分组';
    };
    el.addEventListener('dragenter', (e) => {
      if (this.draggingHostIds.length === 0) return;
      const pending = getPending();
      if (pending.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.setDropTarget(el, buildHint(pending.length));
    });
    el.addEventListener('dragover', (e) => {
      if (this.draggingHostIds.length === 0) return;
      const pending = getPending();
      if (pending.length === 0) {
        if (this.activeDropEl === el) this.setDropTarget(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.setDropTarget(el, buildHint(pending.length));
    });
    el.addEventListener('dragleave', (e) => {
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      if (this.activeDropEl === el) this.setDropTarget(null);
    });
    el.addEventListener('drop', (e) => {
      if (this.draggingGroupId) return;
      const hostIds = this.parseDroppedHostIds(e);
      if (hostIds.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.clearDragState();
      void this.moveHostsToGroup(hostIds, targetGroupId);
    });
  }

  private bindGroupDragAndDrop(hdr: HTMLElement, groupId: string): void {
    hdr.addEventListener('dragstart', (e) => {
      const target = e.target as HTMLElement | null;
      if (e.altKey || this.isBoxSelecting || target?.closest('.group-ops, button')) {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      this.closeContextMenus();
      this.draggingGroupId = groupId;
      hdr.classList.add('dragging-group');
      const group = this.groups.find((g) => g.id === groupId);
      if (group?.parentId) {
        document.getElementById('host-tree')?.classList.add('is-dragging-subgroup');
      }
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(GROUP_DRAG_MIME, groupId);
        if (group) this.showDragBadge(e.dataTransfer, `移动分组「${group.name}」`);
      }
    });
    hdr.addEventListener('dragend', () => this.clearDragState());

    const resolvePos = (e: DragEvent): GroupDropPosition => {
      const rect = hdr.getBoundingClientRect();
      const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
      if (ratio < 0.28) return 'before';
      if (ratio > 0.72) return 'after';
      return 'into';
    };

    const handleOver = (e: DragEvent) => {
      if (!this.draggingGroupId || this.draggingGroupId === groupId) return;
      const pos = resolvePos(e);
      const plan = computeGroupReorder(this.groups, this.draggingGroupId, groupId, pos, MAX_GROUP_DEPTH);
      if (!plan) {
        if (this.activeGroupDrop?.el === hdr) this.setGroupDropIndicator(null, null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.setGroupDropIndicator(hdr, pos, pos === 'into' ? '设为子分组' : undefined);
    };

    hdr.addEventListener('dragenter', handleOver);
    hdr.addEventListener('dragover', handleOver);
    hdr.addEventListener('dragleave', (e) => {
      if (e.relatedTarget instanceof Node && hdr.contains(e.relatedTarget)) return;
      if (this.activeGroupDrop?.el === hdr) this.setGroupDropIndicator(null, null);
    });
    hdr.addEventListener('drop', (e) => {
      const movedId = this.draggingGroupId || e.dataTransfer?.getData(GROUP_DRAG_MIME) || null;
      if (!movedId || movedId === groupId) return;
      const pos = resolvePos(e);
      const plan = computeGroupReorder(this.groups, movedId, groupId, pos, MAX_GROUP_DEPTH);
      e.preventDefault();
      e.stopPropagation();
      this.clearDragState();
      if (!plan) return;
      void this.applyGroupReorder(movedId, plan.ids, plan.parentId, pos === 'into');
    });
  }

  private bindRootGroupDrop(el: HTMLElement): void {
    el.addEventListener('dragover', (e) => {
      if (!this.draggingGroupId) return;
      const plan = computeGroupReorder(this.groups, this.draggingGroupId, null, 'after', MAX_GROUP_DEPTH);
      if (!plan) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.setGroupDropIndicator(el, 'after');
    });
    el.addEventListener('dragleave', (e) => {
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      if (this.activeGroupDrop?.el === el) this.setGroupDropIndicator(null, null);
    });
    el.addEventListener('drop', (e) => {
      const movedId = this.draggingGroupId || e.dataTransfer?.getData(GROUP_DRAG_MIME) || null;
      if (!movedId) return;
      const plan = computeGroupReorder(this.groups, movedId, null, 'after', MAX_GROUP_DEPTH);
      e.preventDefault();
      e.stopPropagation();
      this.clearDragState();
      if (!plan) return;
      void this.applyGroupReorder(movedId, plan.ids, null, false);
    });
  }

  private async applyGroupReorder(
    movedId: string,
    ids: string[],
    parentId: string | null,
    expandParent: boolean,
  ): Promise<void> {
    try {
      await webApi.reorderGroups({ ids, movedId, parentId });
      if (expandParent && parentId) {
        this.collapsed.delete(parentId);
        this.saveCollapsedState();
      }
      await this.refresh();
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '调整分组顺序失败', 'error');
    }
  }

  private async moveHostsToGroup(hostIds: string[], targetGroupId: string | null): Promise<void> {
    const toMove = hostsNeedingGroupMove(hostIds, this.hosts, targetGroupId, this.groups)
      .filter((id) => !this.movingHostIds.has(id));
    if (toMove.length === 0) return;
    for (const id of toMove) this.movingHostIds.add(id);
    try {
      const firstAlias = this.hosts.find((h) => h.id === toMove[0])?.alias ?? '';
      await webApi.moveHostsGroup(toMove, targetGroupId);
      if (targetGroupId) {
        let changed = false;
        const { byId } = buildGroupTree(this.groups);
        let curr: string | null = targetGroupId;
        while (curr) {
          if (this.collapsed.delete(curr)) changed = true;
          curr = byId.get(curr)?.parentId ?? null;
        }
        if (changed) this.saveCollapsedState();
      }
      await this.refresh();
      const targetName = targetGroupId
        ? (this.groups.find((g) => g.id === targetGroupId)?.name ?? '目标分组')
        : '未分组主机';
      if (toMove.length === 1) {
        this.deps.toast(`已将「${firstAlias}」移至「${targetName}」`);
      } else {
        this.deps.toast(`已将 ${toMove.length} 台主机移至「${targetName}」`);
      }
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '移动分组失败', 'error');
    } finally {
      for (const id of toMove) this.movingHostIds.delete(id);
    }
  }

  private async createGroupAndMoveHosts(hostIds: string[]): Promise<void> {
    const name = await this.deps.promptText('新建分组并移入所选主机');
    if (!name) return;
    try {
      const created = await webApi.saveGroup(name, undefined, null);
      await this.refresh();
      await this.moveHostsToGroup(hostIds, created.id);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '创建分组失败', 'error');
    }
  }

  private async createGroup(parentId: string | null = null): Promise<void> {
    const title = parentId ? '输入新子分组名称' : '输入新分组名称';
    const name = await this.deps.promptText(title);
    if (!name) return;
    try {
      await webApi.saveGroup(name, undefined, parentId);
      if (parentId) {
        this.collapsed.delete(parentId);
        this.saveCollapsedState();
      }
      await this.refresh();
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '添加分组失败', 'error');
    }
  }

  private async renameGroup(groupId: string, currentName: string): Promise<void> {
    const name = await this.deps.promptText('重命名分组', currentName);
    if (!name || name === currentName) return;
    try {
      await webApi.saveGroup(name, groupId);
      await this.refresh();
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '重命名分组失败', 'error');
    }
  }

  private async deleteGroup(
    groupId: string,
    name: string,
    hostCount: number,
    childGroupCount: number,
  ): Promise<void> {
    const parts: string[] = [];
    if (childGroupCount > 0) parts.push(`其下 ${childGroupCount} 个子分组将上移一级`);
    if (hostCount > 0) parts.push(`${hostCount} 台直属主机将移回「未分组主机」，凭据不受影响`);
    const detail = parts.length > 0 ? `${parts.join('，')}。` : '删除后该空分组将从左侧列表移除。';
    const ok = await this.deps.confirm(`删除分组「${name}」？`, detail);
    if (!ok) return;
    try {
      await webApi.deleteGroup(groupId);
      this.collapsed.delete(groupId);
      this.saveCollapsedState();
      await this.refresh();
      this.deps.toast(`已删除分组「${name}」`);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '删除分组失败', 'error');
    }
  }

  private async deleteHostsWithConfirm(ids: string[]): Promise<void> {
    const unique = Array.from(new Set(ids)).filter((id) => this.hosts.some((h) => h.id === id));
    if (unique.length === 0) return;
    if (unique.length === 1) {
      const host = this.hosts.find((h) => h.id === unique[0])!;
      const ok = await this.deps.confirm(
        `删除主机「${host.alias}」？`,
        '这台主机的配置会从本机移除，已保存的密码或私钥也会一起删掉。',
      );
      if (!ok) return;
      try {
        await webApi.deleteHost(host.id);
        await this.refresh();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : '删除主机失败', 'error');
      }
      return;
    }
    const aliases = unique
      .slice(0, 4)
      .map((id) => this.hosts.find((h) => h.id === id)?.alias ?? id)
      .join('、');
    const suffix = unique.length > 4 ? ` 等 ${unique.length} 台` : '';
    const ok = await this.deps.confirm(
      `批量删除选中的 ${unique.length} 台主机？`,
      `即将删除：${aliases}${suffix}。这些主机的配置和已保存凭据将一并移除，且无法撤销。`,
    );
    if (!ok) return;
    try {
      const res = await webApi.deleteHosts(unique);
      await this.refresh();
      this.deps.toast(`已删除 ${res.deleted} 台主机`);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '批量删除主机失败', 'error');
    }
  }

  private async connectHostsBatch(ids: string[]): Promise<void> {
    const unique = Array.from(new Set(ids)).filter((id) => this.hosts.some((h) => h.id === id));
    if (unique.length === 0) return;
    if (unique.length === 1) {
      this.deps.onOpenHost(unique[0]);
      return;
    }
    const activeIds = this.deps.getActiveHostIds?.() ?? new Set<string>();
    const toConnect = unique.filter((id) => !activeIds.has(id));
    if (toConnect.length === 0) {
      this.deps.toast('所选主机都已在线，无需重复连接');
      return;
    }
    if (toConnect.length > BATCH_CONNECT_CONFIRM_THRESHOLD) {
      const ok = await this.deps.confirm(
        `同时连接 ${toConnect.length} 台主机？`,
        `将同时打开 ${toConnect.length} 个 SSH 会话标签${unique.length > toConnect.length ? `（已跳过 ${unique.length - toConnect.length} 台在线主机）` : ''}。`,
      );
      if (!ok) return;
    }
    if (this.deps.onOpenHosts) {
      this.deps.onOpenHosts(toConnect);
    } else {
      for (const id of toConnect) this.deps.onOpenHost(id);
    }
    if (unique.length > toConnect.length) {
      this.deps.toast(`正在连接 ${toConnect.length} 台主机（已跳过 ${unique.length - toConnect.length} 台在线）`);
    } else {
      this.deps.toast(`正在连接 ${toConnect.length} 台主机`);
    }
  }

  private buildMoveToGroupSubmenu(hostIds: string[]): ContextMenuEntry[] {
    const { flat } = buildGroupTree(this.groups);
    const effectiveGroups = new Set(
      hostIds
        .map((id) => this.hosts.find((h) => h.id === id))
        .filter((h): h is PublicHost => Boolean(h))
        .map((h) => resolveEffectiveGroupId(h.groupId, this.groups)),
    );
    const allIn = (gid: string | null) => effectiveGroups.size === 1 && effectiveGroups.has(gid);
    const entries: ContextMenuEntry[] = [
      {
        kind: 'item',
        label: '未分组主机',
        checked: allIn(null),
        disabled: allIn(null),
        onClick: () => void this.moveHostsToGroup(hostIds, null),
      },
    ];
    if (flat.length > 0) entries.push({ kind: 'divider' });
    for (const item of flat) {
      const same = allIn(item.group.id);
      entries.push({
        kind: 'item',
        label: item.label,
        checked: same,
        disabled: same,
        onClick: () => void this.moveHostsToGroup(hostIds, item.group.id),
      });
    }
    entries.push(
      { kind: 'divider' },
      {
        kind: 'item',
        label: '+ 新建分组并移入…',
        onClick: () => void this.createGroupAndMoveHosts(hostIds),
      },
    );
    return entries;
  }

  private openHostContextMenu(x: number, y: number, hostIds: string[]): void {
    const activeIds = this.deps.getActiveHostIds?.() ?? new Set<string>();
    if (hostIds.length === 1) {
      const host = this.hosts.find((h) => h.id === hostIds[0]);
      if (!host) return;
      const isOnline = activeIds.has(host.id);
      const entries: ContextMenuEntry[] = [
        { kind: 'header', label: host.alias },
        { kind: 'item', label: isOnline ? '切换会话' : '连接主机', onClick: () => this.deps.onOpenHost(host.id) },
        ...(isOnline ? [{ kind: 'item' as const, label: '再开会话', onClick: () => this.deps.onOpenAnother(host.id) }] : []),
        { kind: 'item', label: '编辑主机', onClick: () => this.openModal(host) },
        { kind: 'item', label: '移动到分组', submenu: this.buildMoveToGroupSubmenu([host.id]) },
        { kind: 'divider' },
        { kind: 'item', label: '删除主机', danger: true, onClick: () => void this.deleteHostsWithConfirm([host.id]) },
      ];
      this.showContextMenu(x, y, entries);
      return;
    }
    const entries: ContextMenuEntry[] = [
      { kind: 'header', label: `已选 ${hostIds.length} 台主机` },
      { kind: 'item', label: `连接所选主机 (${hostIds.length} 台)`, onClick: () => void this.connectHostsBatch(hostIds) },
      { kind: 'item', label: '移动到分组', submenu: this.buildMoveToGroupSubmenu(hostIds) },
      { kind: 'divider' },
      { kind: 'item', label: `批量删除 (${hostIds.length} 台)`, danger: true, onClick: () => void this.deleteHostsWithConfirm(hostIds) },
    ];
    this.showContextMenu(x, y, entries);
  }

  private openGroupContextMenu(
    x: number,
    y: number,
    meta: {
      id: string | null;
      title: string;
      depth: number;
      subtreeHostIds: string[];
      directHostCount: number;
      childGroupCount: number;
    },
  ): void {
    const canNest = meta.id !== null && meta.depth + 1 < MAX_GROUP_DEPTH;
    const entries: ContextMenuEntry[] = [
      { kind: 'header', label: meta.title },
      {
        kind: 'item',
        label: meta.id ? '在此分组新建主机' : '新建主机',
        onClick: () => this.openModal(null, meta.id),
      },
      ...(meta.id
        ? [{
          kind: 'item' as const,
          label: canNest ? '新建子分组' : `新建子分组 (已达 ${MAX_GROUP_DEPTH} 层上限)`,
          disabled: !canNest,
          onClick: () => void this.createGroup(meta.id),
        }]
        : []),
      ...(meta.subtreeHostIds.length > 0
        ? [{
          kind: 'item' as const,
          label: `连接组内主机 (${meta.subtreeHostIds.length} 台)`,
          onClick: () => void this.connectHostsBatch(meta.subtreeHostIds),
        }]
        : []),
      { kind: 'divider' },
      { kind: 'item', label: '全部展开', onClick: () => this.expandAllGroups() },
      { kind: 'item', label: '全部收起', onClick: () => this.collapseAllGroups() },
    ];
    if (meta.id) {
      const groupId = meta.id;
      const title = meta.title;
      entries.push(
        { kind: 'divider' },
        { kind: 'item', label: '重命名分组', onClick: () => void this.renameGroup(groupId, title) },
        {
          kind: 'item',
          label: '删除分组',
          danger: true,
          onClick: () => void this.deleteGroup(groupId, title, meta.directHostCount, meta.childGroupCount),
        },
      );
    }
    this.showContextMenu(x, y, entries);
  }

  private openBlankContextMenu(x: number, y: number): void {
    const entries: ContextMenuEntry[] = [
      { kind: 'item', label: '新建主机', onClick: () => this.openModal(null, null) },
      { kind: 'item', label: '新建分组', onClick: () => void this.createGroup(null) },
      { kind: 'divider' },
      { kind: 'item', label: '全部展开', onClick: () => this.expandAllGroups() },
      { kind: 'item', label: '全部收起', onClick: () => this.collapseAllGroups() },
    ];
    this.showContextMenu(x, y, entries);
  }

  private showContextMenu(x: number, y: number, entries: ContextMenuEntry[]): void {
    const menu = document.getElementById('host-tree-context-menu');
    if (!menu) return;
    this.closeContextMenus();
    this.renderMenuEntries(menu, entries, false);
    this.positionFloatingMenu(menu, x, y);
    menu.classList.remove('hidden');
    this.clampFloatingMenu(menu, x, y);
  }

  private showSubmenu(anchorEl: HTMLElement, entries: ContextMenuEntry[]): void {
    const submenu = document.getElementById('host-tree-submenu');
    if (!submenu) return;
    this.submenuTriggerEl?.classList.remove('open');
    this.submenuTriggerEl = anchorEl;
    anchorEl.classList.add('open');
    this.renderMenuEntries(submenu, entries, true);
    submenu.classList.remove('hidden');
    const aRect = anchorEl.getBoundingClientRect();
    const sRect = submenu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = aRect.right + 2;
    if (left + sRect.width > vw - 8) left = Math.max(8, aRect.left - sRect.width - 2);
    let top = aRect.top - 4;
    if (top + sRect.height > vh - 8) top = Math.max(8, vh - sRect.height - 8);
    submenu.style.left = `${left}px`;
    submenu.style.top = `${top}px`;
  }

  private hideSubmenu(): void {
    document.getElementById('host-tree-submenu')?.classList.add('hidden');
    this.submenuTriggerEl?.classList.remove('open');
    this.submenuTriggerEl = null;
  }

  private closeContextMenus(): void {
    document.getElementById('host-tree-context-menu')?.classList.add('hidden');
    this.hideSubmenu();
  }

  private renderMenuEntries(container: HTMLElement, entries: ContextMenuEntry[], isSubmenu: boolean): void {
    container.textContent = '';
    for (const entry of entries) {
      if (entry.kind === 'divider') {
        const div = document.createElement('div');
        div.className = 'menu-divider';
        container.appendChild(div);
        continue;
      }
      if (entry.kind === 'header') {
        const hdr = document.createElement('div');
        hdr.className = 'menu-header';
        hdr.textContent = entry.label ?? '';
        container.appendChild(hdr);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item';
      btn.setAttribute('role', 'menuitem');
      if (entry.danger) btn.classList.add('danger');
      if (entry.disabled) {
        btn.classList.add('disabled');
        btn.disabled = true;
      }
      if (entry.checked !== undefined) {
        const check = document.createElement('span');
        check.className = 'menu-check';
        check.textContent = entry.checked ? '✓' : '';
        btn.appendChild(check);
      }
      const label = document.createElement('span');
      label.className = 'menu-label';
      label.textContent = entry.label ?? '';
      btn.appendChild(label);
      if (entry.submenu) {
        btn.classList.add('has-submenu');
        const arrow = document.createElement('span');
        arrow.className = 'menu-arrow';
        arrow.textContent = '▸';
        btn.appendChild(arrow);
        const subEntries = entry.submenu;
        btn.addEventListener('mouseenter', () => this.showSubmenu(btn, subEntries));
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.showSubmenu(btn, subEntries);
        });
      } else {
        if (!isSubmenu) {
          btn.addEventListener('mouseenter', () => this.hideSubmenu());
        }
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.closeContextMenus();
          entry.onClick?.();
        });
      }
      container.appendChild(btn);
    }
  }

  private positionFloatingMenu(el: HTMLElement, x: number, y: number): void {
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  private clampFloatingMenu(el: HTMLElement, x: number, y: number): void {
    const rect = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  private setBoxSelectMode(enabled: boolean): void {
    this.boxSelectMode = enabled;
    const btn = document.getElementById('host-box-select-toggle');
    if (btn) {
      btn.classList.toggle('active', enabled);
      btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      btn.title = enabled
        ? '框选模式已开启：在任意未选中主机或空白处拖出选框，拖动已选中主机可移动分组（Esc 退出）'
        : '开启框选模式（也可按住 Alt 随时在任意位置框选）';
    }
    document.getElementById('host-tree')?.classList.toggle('box-select-mode', enabled);
  }

  private bindMarqueeSelection(): void {
    const tree = document.getElementById('host-tree');
    const marquee = document.getElementById('host-marquee');
    if (!tree || !marquee) return;

    // 框选拖拽结束后吞掉紧随其后的 click，防止误收起分组或冲掉刚框选的选区
    tree.addEventListener('click', (e: MouseEvent) => {
      if (!this.suppressNextClick) return;
      this.suppressNextClick = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    tree.addEventListener('mousedown', (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('.host-actions, .group-ops, .group-drop-ungroup, input, a')) return;
      const forceMarquee = e.altKey;
      if (!forceMarquee && target?.closest('button')) return;
      const hitItem = target?.closest<HTMLElement>('.host-item') ?? null;
      const hitHeader = target?.closest('.group-hdr') ?? null;
      if (!forceMarquee) {
        if (this.boxSelectMode) {
          // 框选模式下，按住已选中主机仍可拖拽批量移分组；未选中主机与空白处直接框选
          if (hitItem?.dataset.hostId && this.selectedHostIds.has(hitItem.dataset.hostId)) return;
          if (hitHeader) return;
        } else if (hitItem || hitHeader) {
          return;
        }
      }
      const initialRect = tree.getBoundingClientRect();
      // 点击垂直或水平滚动条时不触发框选
      if (e.clientX >= initialRect.left + tree.clientWidth || e.clientY >= initialRect.top + tree.clientHeight) return;
      e.preventDefault();
      tree.focus({ preventScroll: true });

      this.cleanupMarquee?.();
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const startContentX = e.clientX - initialRect.left + tree.scrollLeft;
      const startContentY = e.clientY - initialRect.top + tree.scrollTop;
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      const baseSelected = additive ? Array.from(this.selectedHostIds) : [];
      let moved = false;

      const onMove = (ev: MouseEvent) => {
        if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < MARQUEE_THRESHOLD_PX) {
          return;
        }
        if (!moved) {
          moved = true;
          this.isBoxSelecting = true;
          tree.classList.add('is-box-selecting');
          marquee.classList.remove('hidden');
        }
        const rect = tree.getBoundingClientRect();
        const edge = 24;
        if (ev.clientY < rect.top + edge) tree.scrollTop -= Math.ceil((rect.top + edge - ev.clientY) / 2);
        else if (ev.clientY > rect.bottom - edge) tree.scrollTop += Math.ceil((ev.clientY - (rect.bottom - edge)) / 2);

        const curX = ev.clientX - rect.left + tree.scrollLeft;
        const curY = ev.clientY - rect.top + tree.scrollTop;
        const contentBox = {
          left: Math.min(startContentX, curX),
          top: Math.min(startContentY, curY),
          right: Math.max(startContentX, curX),
          bottom: Math.max(startContentY, curY),
        };
        const visLeft = Math.max(rect.left, contentBox.left - tree.scrollLeft + rect.left);
        const visTop = Math.max(rect.top, contentBox.top - tree.scrollTop + rect.top);
        const visRight = Math.min(rect.right, contentBox.right - tree.scrollLeft + rect.left);
        const visBottom = Math.min(rect.bottom, contentBox.bottom - tree.scrollTop + rect.top);
        marquee.style.left = `${visLeft}px`;
        marquee.style.top = `${visTop}px`;
        marquee.style.width = `${Math.max(0, visRight - visLeft)}px`;
        marquee.style.height = `${Math.max(0, visBottom - visTop)}px`;

        const hitIds: string[] = [];
        tree.querySelectorAll<HTMLElement>('.host-item').forEach((itemEl) => {
          const itemId = itemEl.dataset.hostId;
          if (!itemId) return;
          const r = itemEl.getBoundingClientRect();
          const itemBox = {
            left: r.left - rect.left + tree.scrollLeft,
            top: r.top - rect.top + tree.scrollTop,
            right: r.right - rect.left + tree.scrollLeft,
            bottom: r.bottom - rect.top + tree.scrollTop,
          };
          if (rectsIntersect(contentBox, itemBox)) hitIds.push(itemId);
        });
        const nextAnchor = hitIds.length > 0 ? hitIds[hitIds.length - 1] : this.selectionAnchorId;
        this.applySelection(resolveBoxSelection(baseSelected, hitIds, additive), nextAnchor);
      };

      const finish = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', finish);
        window.removeEventListener('blur', finish);
        this.cleanupMarquee = null;
        marquee.classList.add('hidden');
        tree.classList.remove('is-box-selecting');
        this.isBoxSelecting = false;
        if (moved) {
          this.suppressNextClick = true;
          window.setTimeout(() => { this.suppressNextClick = false; }, 0);
        } else if (!additive && !hitItem && !hitHeader) {
          this.applySelection([], null);
        }
      };

      this.cleanupMarquee = finish;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', finish);
      window.addEventListener('blur', finish);
    });
  }

  private bindEvents(): void {
    this.bindMarqueeSelection();
    const tree = document.getElementById('host-tree');
    tree?.addEventListener('contextmenu', (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.host-item, .group-hdr')) return;
      e.preventDefault();
      this.openBlankContextMenu(e.clientX, e.clientY);
    });
    tree?.addEventListener('scroll', () => this.closeContextMenus());
    document.addEventListener('mousedown', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('#host-tree-context-menu, #host-tree-submenu')) return;
      this.closeContextMenus();
    });
    window.addEventListener('resize', () => this.closeContextMenus());
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const menu = document.getElementById('host-tree-context-menu');
        if (menu && !menu.classList.contains('hidden')) {
          this.closeContextMenus();
        }
      }
    });

    document.getElementById('host-box-select-toggle')?.addEventListener('click', () => {
      this.setBoxSelectMode(!this.boxSelectMode);
      tree?.focus({ preventScroll: true });
    });
    document.getElementById('host-selection-connect')?.addEventListener('click', () => {
      void this.connectHostsBatch(Array.from(this.selectedHostIds));
    });
    document.getElementById('host-selection-delete')?.addEventListener('click', () => {
      void this.deleteHostsWithConfirm(Array.from(this.selectedHostIds));
    });
    document.getElementById('host-selection-clear')?.addEventListener('click', () => {
      this.applySelection([], null);
    });
    tree?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (this.filterTimer !== null) {
        window.clearTimeout(this.filterTimer);
        this.filterTimer = null;
        this.render();
      }
      if (e.key === 'Escape') {
        if (this.selectedHostIds.size > 0) {
          e.preventDefault();
          this.applySelection([], null);
        } else if (this.boxSelectMode) {
          e.preventDefault();
          this.setBoxSelectMode(false);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && this.visibleHostIds.length > 0) {
        e.preventDefault();
        this.applySelection(this.visibleHostIds, this.visibleHostIds[this.visibleHostIds.length - 1]);
      }
    });
    document.getElementById('filter')?.addEventListener('input', () => {
      if (this.filterTimer !== null) window.clearTimeout(this.filterTimer);
      this.filterTimer = window.setTimeout(() => {
        this.filterTimer = null;
        this.render();
      }, 90);
    });
    document.getElementById('add-host')?.addEventListener('click', () => this.openModal(null));
    sudoInput('clear-sudo').addEventListener('change', () => {
      sudoInput('sudo-password').disabled = sudoInput('clear-sudo').checked;
    });
    document.getElementById('host-dialog')?.addEventListener('close', () => {
      sudoInput('sudo-password').value = '';
    });
    document.getElementById('cancel-host')?.addEventListener('click', () => (document.getElementById('host-dialog') as HTMLDialogElement).close());
    document.getElementById('add-group')?.addEventListener('click', () => void this.createGroup(null));
    document.querySelectorAll<HTMLInputElement>('input[name="auth"]').forEach((r) => r.addEventListener('change', () => {
      const isKey = (document.querySelector('input[name="auth"]:checked') as HTMLInputElement).value === 'privateKey';
      document.getElementById('password-field')?.classList.toggle('hidden', isKey);
      document.getElementById('key-field')?.classList.toggle('hidden', !isKey);
    }));
    const pickFile = document.getElementById('pick-key-file') as HTMLInputElement;
    pickFile?.addEventListener('change', async () => {
      if (pickFile.files?.[0]) (document.getElementById('field-key') as HTMLTextAreaElement).value = await pickFile.files[0].text();
    });
    document.getElementById('host-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const auth = (document.querySelector('input[name="auth"]:checked') as HTMLInputElement).value as 'password' | 'privateKey';
      try {
        await webApi.saveHost({
          id: this.editingHost?.id,
          alias: (document.getElementById('field-alias') as HTMLInputElement).value,
          host: (document.getElementById('field-host') as HTMLInputElement).value,
          port: Number((document.getElementById('field-port') as HTMLInputElement).value),
          username: (document.getElementById('field-user') as HTMLInputElement).value,
          authType: auth,
          sudoUsername: sudoInput('sudo-user').value.trim(),
          sudoPassword: sudoInput('clear-sudo').checked ? '' : sudoInput('sudo-password').value,
          clearSudoPassword: sudoInput('clear-sudo').checked,
          autoSudo: sudoInput('auto-sudo').checked,
          allowCredentialRead: sudoInput('read-credentials').checked,
          secret: auth === 'password' ? (document.getElementById('field-password') as HTMLInputElement).value : (document.getElementById('field-key') as HTMLTextAreaElement).value,
          passphrase: (document.getElementById('field-passphrase') as HTMLInputElement).value,
          groupId: (document.getElementById('field-group') as HTMLSelectElement).value || null,
          jumpHostId: (document.getElementById('field-jump') as HTMLSelectElement).value || null,
          tags: (document.getElementById('field-tags') as HTMLInputElement).value.split(',').map((t) => t.trim()).filter(Boolean),
          notes: (document.getElementById('field-notes') as HTMLInputElement).value,
          clearFingerprint: (document.getElementById('field-clear-fp') as HTMLInputElement).checked,
        });
        (document.getElementById('host-dialog') as HTMLDialogElement).close();
        await this.refresh();
      } catch (err) {
        (document.getElementById('form-error') as HTMLElement).textContent = err instanceof Error ? err.message : '保存失败';
      }
    });
  }
}

/** 查找主机表单内的提权输入项。 */
function sudoInput(name: string): HTMLInputElement {
  return document.getElementById('field-' + name) as HTMLInputElement;
}

function resolveHostAiBadge(tags?: string[]): { label: string; cls: string; title: string } | null {
  if (!tags?.length) return null;
  if (tags.some((t) => t.toLowerCase() === 'ai:deny')) {
    return { label: 'AI 禁用', cls: 'deny', title: '主机带有 ai:deny 标签，已禁止所有 AI MCP 工具访问' };
  }
  if (tags.some((t) => t.toLowerCase() === 'ai:readonly')) {
    return { label: 'AI 只读', cls: 'readonly', title: '主机带有 ai:readonly 标签，仅允许 AI 执行只读查询' };
  }
  return null;
}
