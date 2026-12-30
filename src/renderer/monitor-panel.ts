import type { PublicHost, ServerMetrics } from '../shared/types.js';
import { webApi } from './api-client.js';
import { historyAfterFailedRefresh, historyEmptyText, isCurrentGeneration } from './session-logic.js';
import { formatBytes } from './sftp-panel.js';

export interface MonitorPanelDeps {
  onFillCommand: (cmd: string) => void;
  getHosts: () => PublicHost[];
  toast: (msg: string, kind?: 'info' | 'error') => void;
  confirm: (title: string, body: string) => Promise<boolean>;
  reloadQuickOps?: () => void;
  getSnippetCategories?: () => string[];
  getActiveSnippetCategory?: () => string;
}

export class MonitorAndToolsController {
  private readonly cpuEl = document.getElementById('mon-cpu') as HTMLElement;
  private readonly cpuBar = document.getElementById('mon-cpu-bar') as HTMLElement;
  private readonly memEl = document.getElementById('mon-mem') as HTMLElement;
  private readonly memBar = document.getElementById('mon-mem-bar') as HTMLElement;
  private readonly swapEl = document.getElementById('mon-swap') as HTMLElement;
  private readonly swapBar = document.getElementById('mon-swap-bar') as HTMLElement;
  private readonly rxEl = document.getElementById('mon-rx') as HTMLElement;
  private readonly txEl = document.getElementById('mon-tx') as HTMLElement;
  private readonly diskReadEl = document.getElementById('mon-disk-read') as HTMLElement | null;
  private readonly diskWriteEl = document.getElementById('mon-disk-write') as HTMLElement | null;
  private readonly loadEl = document.getElementById('mon-load') as HTMLElement;
  private readonly loadDetailEl = document.getElementById('mon-load-detail') as HTMLElement | null;
  private readonly hostEl = document.getElementById('mon-host') as HTMLElement;
  private readonly disksEl = document.getElementById('mon-disks') as HTMLElement;
  private readonly procsEl = document.getElementById('mon-procs') as HTMLElement;
  private readonly historyEl = document.getElementById('history-list') as HTMLElement;
  private historyQuery = '';
  private historyTicket = 0;
  private historyReady = false;
  // 监控刷新按槽位复用 DOM，避免每次采样重建磁盘/进程列表导致整页重排。
  private diskRows: Array<{ row: HTMLDivElement; name: HTMLSpanElement; num: HTMLSpanElement }> = [];
  private procRows: Array<{ row: HTMLDivElement; name: HTMLSpanElement; cpu: HTMLSpanElement; mem: HTMLSpanElement }> = [];
  private procHeadEl: HTMLDivElement | null = null;
  private procEmptyEl: HTMLDivElement | null = null;

  constructor(private readonly deps: MonitorPanelDeps) {
    this.bindDialogs();
  }

  private tunnelDialogOpen = false;

  renderMetrics(metrics: ServerMetrics | null, mode: 'idle' | 'sampling' | 'live' = metrics ? 'live' : 'idle'): void {
    const bento = document.getElementById('mon-bento');
    const note = document.getElementById('mon-note');
    const idle = mode !== 'live';
    bento?.classList.toggle('idle', idle);
    if (note) note.hidden = mode === 'live';
    if (mode === 'sampling' && note) note.textContent = '正在采样…';
    if (mode === 'idle' && note) note.textContent = '打开 SSH 会话后自动采样。';
    if (!metrics) {
      this.hostEl.textContent = mode === 'sampling' ? '采样中' : '空闲';
      this.cpuEl.textContent = '—';
      this.cpuBar.style.width = '0%';
      this.memEl.textContent = '—';
      this.memBar.style.width = '0%';
      this.swapEl.textContent = '—';
      this.swapBar.style.width = '0%';
      this.rxEl.textContent = '—';
      this.txEl.textContent = '—';
      if (this.diskReadEl) this.diskReadEl.textContent = '—';
      if (this.diskWriteEl) this.diskWriteEl.textContent = '—';
      this.loadEl.textContent = '—';
      if (this.loadDetailEl) this.loadDetailEl.textContent = '1m / 5m / 15m';
      this.disksEl.textContent = '';
      this.procsEl.textContent = '';
      this.diskRows = [];
      this.procRows = [];
      this.procHeadEl = null;
      this.procEmptyEl = null;
      return;
    }
    this.hostEl.textContent = metrics.hostname;
    this.setBar(this.cpuBar, metrics.cpuPercent);
    this.cpuEl.textContent = `${metrics.cpuPercent.toFixed(1)}%`;

    const memPct = metrics.memTotalKb > 0 ? (metrics.memUsedKb / metrics.memTotalKb) * 100 : 0;
    this.setBar(this.memBar, memPct);
    this.memEl.textContent = `${formatBytes(metrics.memUsedKb * 1024)} / ${formatBytes(metrics.memTotalKb * 1024)}`;

    const swPct = metrics.swapTotalKb > 0 ? (metrics.swapUsedKb / metrics.swapTotalKb) * 100 : 0;
    this.setBar(this.swapBar, swPct);
    this.swapEl.textContent = metrics.swapTotalKb > 0
      ? `${formatBytes(metrics.swapUsedKb * 1024)} / ${formatBytes(metrics.swapTotalKb * 1024)}`
      : '—';

    this.rxEl.textContent = `${formatBytes(metrics.net.rxBytesPerSec)}/s`;
    this.txEl.textContent = `${formatBytes(metrics.net.txBytesPerSec)}/s`;

    if (this.diskReadEl) {
      this.diskReadEl.textContent = metrics.diskIo ? `${formatBytes(metrics.diskIo.readBytesPerSec)}/s` : '0 B/s';
    }
    if (this.diskWriteEl) {
      this.diskWriteEl.textContent = metrics.diskIo ? `${formatBytes(metrics.diskIo.writeBytesPerSec)}/s` : '0 B/s';
    }

    this.loadEl.textContent = metrics.loadAvg[0].toFixed(2);
    if (this.loadDetailEl) {
      this.loadDetailEl.textContent = `5m: ${metrics.loadAvg[1].toFixed(2)}  15m: ${metrics.loadAvg[2].toFixed(2)}`;
    }

    this.renderDisks(metrics.disks.slice(0, 4));
    this.renderProcs(metrics.processes.slice(0, 8));
  }

  private setText(el: HTMLElement, text: string): void {
    if (el.textContent !== text) el.textContent = text;
  }

  private renderDisks(disks: ServerMetrics['disks']): void {
    for (let i = 0; i < disks.length; i += 1) {
      let view = this.diskRows[i];
      if (!view) {
        const row = document.createElement('div');
        row.className = 'metric-line';
        const name = document.createElement('span');
        name.className = 'metric-name';
        const num = document.createElement('span');
        num.className = 'metric-num mono';
        row.append(name, num);
        this.disksEl.appendChild(row);
        view = { row, name, num };
        this.diskRows[i] = view;
      }
      const d = disks[i];
      view.row.style.display = '';
      const title = `${d.mount} · ${formatBytes(d.usedKb * 1024)}`;
      if (view.name.textContent !== d.mount) view.name.textContent = d.mount;
      if (view.name.title !== title) view.name.title = title;
      this.setText(view.num, `${Math.round(d.usePercent)}%`);
    }
    for (let i = disks.length; i < this.diskRows.length; i += 1) {
      if (this.diskRows[i].row.style.display !== 'none') this.diskRows[i].row.style.display = 'none';
    }
  }

  private renderProcs(processes: ServerMetrics['processes']): void {
    if (!this.procHeadEl) {
      const head = document.createElement('div');
      head.className = 'proc-line proc-head';
      const headName = document.createElement('span');
      headName.className = 'metric-name';
      headName.textContent = '进程';
      const headCpu = document.createElement('span');
      headCpu.className = 'metric-num';
      headCpu.textContent = 'CPU';
      const headMem = document.createElement('span');
      headMem.className = 'metric-num';
      headMem.textContent = '内存';
      head.append(headName, headCpu, headMem);
      this.procHeadEl = head;
      this.procsEl.appendChild(head);
    }
    this.procHeadEl.style.display = processes.length ? '' : 'none';
    if (!processes.length) {
      if (!this.procEmptyEl) {
        const empty = document.createElement('div');
        empty.className = 'empty-muted';
        empty.textContent = '这一拍没有进程数据。';
        this.procEmptyEl = empty;
        this.procsEl.appendChild(empty);
      }
      this.procEmptyEl.style.display = '';
      for (const view of this.procRows) view.row.style.display = 'none';
      return;
    }
    if (this.procEmptyEl) this.procEmptyEl.style.display = 'none';
    for (let i = 0; i < processes.length; i += 1) {
      let view = this.procRows[i];
      if (!view) {
        const row = document.createElement('div');
        row.className = 'proc-line';
        const name = document.createElement('span');
        name.className = 'metric-name';
        const cpu = document.createElement('span');
        cpu.className = 'metric-num mono';
        const mem = document.createElement('span');
        mem.className = 'metric-num mono';
        row.append(name, cpu, mem);
        this.procsEl.appendChild(row);
        view = { row, name, cpu, mem };
        this.procRows[i] = view;
      }
      const p = processes[i];
      view.row.style.display = '';
      if (view.name.textContent !== p.command) view.name.textContent = p.command;
      if (view.name.title !== p.command) view.name.title = p.command;
      this.setText(view.cpu, `${p.cpuPercent.toFixed(1)}%`);
      this.setText(view.mem, `${p.memPercent.toFixed(1)}%`);
    }
    for (let i = processes.length; i < this.procRows.length; i += 1) {
      if (this.procRows[i].row.style.display !== 'none') this.procRows[i].row.style.display = 'none';
    }
  }

  private setBar(bar: HTMLElement, pct: number): void {
    const safe = Math.max(0, Math.min(100, pct));
    bar.style.width = `${safe}%`;
    bar.classList.toggle('danger', safe >= 85);
  }

  async refreshHistory(): Promise<void> {
    if (!this.historyEl) return;
    const ticket = ++this.historyTicket;
    try {
      const rows = await webApi.listHistory(this.historyQuery);
      if (!isCurrentGeneration(ticket, this.historyTicket)) return;
      this.historyReady = true;
      this.historyEl.textContent = '';
      if (!rows.length) {
        this.showHistoryNote(historyEmptyText(this.historyQuery));
        return;
      }
      for (const row of rows) {
        const card = document.createElement('div');
        card.className = 'history-item';
        card.tabIndex = 0;
        card.title = '填入当前终端，不会直接执行';
        card.setAttribute('role', 'button');

        const meta = document.createElement('div');
        meta.className = 'history-meta';

        const metaLeft = document.createElement('div');
        metaLeft.className = 'history-meta-left';

        const timeSpan = document.createElement('span');
        timeSpan.className = 'history-time';
        timeSpan.textContent = formatHistoryTime(row.at);

        const whereSpan = document.createElement('span');
        whereSpan.className = 'history-tag';
        whereSpan.textContent = row.alias || (row.sessionKind === 'local' ? '本机' : row.sessionKind);

        metaLeft.append(timeSpan, whereSpan);

        const statusSpan = document.createElement('span');
        if (row.exitCode !== undefined) {
          statusSpan.className = `history-status ${row.exitCode === 0 ? 'ok' : 'err'}`;
          statusSpan.textContent = row.exitCode === 0 ? '成功' : `退出 ${row.exitCode}`;
        }

        meta.append(metaLeft, statusSpan);

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'history-copy-btn';
        copyBtn.title = '复制命令到剪贴板';
        copyBtn.textContent = '📋 复制';
        copyBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            await navigator.clipboard.writeText(row.command);
            this.deps.toast('已复制命令到剪贴板');
          } catch {
            this.deps.toast('复制失败', 'error');
          }
        });

        const cmd = document.createElement('div');
        cmd.className = 'history-cmd';
        cmd.textContent = row.command;

        card.append(meta, cmd, copyBtn);
        const fill = () => {
          card.classList.add('card-activated');
          setTimeout(() => card.classList.remove('card-activated'), 250);
          this.deps.onFillCommand(row.command);
        };
        card.addEventListener('click', fill);
        card.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && event.target === card) fill();
        });
        this.historyEl.appendChild(card);
      }
    } catch (err) {
      if (!isCurrentGeneration(ticket, this.historyTicket)) return;
      const message = err instanceof Error ? err.message : '命令历史没有读出来';
      if (historyAfterFailedRefresh(this.historyReady) === 'keep') {
        this.deps.toast(message, 'error');
        return;
      }
      this.showHistoryNote(message);
    }
  }

  private showHistoryNote(message: string): void {
    if (!this.historyEl) return;
    this.historyEl.textContent = '';
    const empty = document.createElement('div');
    empty.className = 'empty-muted';
    empty.textContent = message;
    this.historyEl.appendChild(empty);
  }

  refreshTunnelsIfOpen(): void {
    if (this.tunnelDialogOpen) void this.renderTunnels();
  }

  async openTunnelModal(): Promise<void> {
    const dlg = document.getElementById('tunnel-dialog') as HTMLDialogElement;
    const hostSel = document.getElementById('tun-host') as HTMLSelectElement;
    hostSel.textContent = '';
    for (const h of this.deps.getHosts()) {
      const opt = document.createElement('option');
      opt.value = h.id;
      opt.textContent = `${h.alias} (${h.host})`;
      hostSel.appendChild(opt);
    }
    await this.renderTunnels();
    this.tunnelDialogOpen = true;
    dlg.addEventListener('close', () => { this.tunnelDialogOpen = false; }, { once: true });
    dlg.showModal();
  }

  private async renderTunnels(): Promise<void> {
    const rowsEl = document.getElementById('tunnel-rows') as HTMLElement;
    const runtimes = await webApi.listTunnels();
    rowsEl.textContent = '';
    if (!runtimes.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-muted';
      empty.textContent = '暂无端口转发规则。支持 -L 本地转发、-R 远程映射、-D 动态 SOCKS5。';
      rowsEl.appendChild(empty);
      return;
    }
    for (const r of runtimes) {
      const row = document.createElement('div');
      row.className = 'tunnel-row';
      const infoWrap = document.createElement('div');
      infoWrap.className = 'tunnel-info-wrap';
      const mainLine = document.createElement('div');
      mainLine.className = 'tunnel-main-line mono';
      const dst = r.mode === 'socks5' ? 'SOCKS5 动态代理' : `${r.remoteHost}:${r.remotePort}`;
      const label = document.createElement('span');
      label.textContent = `${r.active ? '🟢' : '⚪'} [${r.mode}] ${r.name} · ${r.localHost}:${r.localPort} → ${dst}`;
      mainLine.appendChild(label);
      if (r.ephemeral) {
        const badge = document.createElement('span');
        badge.className = 'tunnel-badge-ephemeral';
        badge.textContent = 'AI 临时';
        badge.title = '由 MCP open_ephemeral_tunnel 建立，进程退出时自动关闭，不写入持久化规则';
        mainLine.appendChild(badge);
      }
      if (r.active) {
        const conns = document.createElement('span');
        conns.className = 'tunnel-conn-count';
        conns.textContent = `${r.connections ?? 0} 个连接`;
        mainLine.appendChild(conns);
      }
      infoWrap.appendChild(mainLine);
      if (r.error) {
        const errLine = document.createElement('div');
        errLine.className = 'tunnel-error-line';
        errLine.textContent = `异常：${r.error}`;
        infoWrap.appendChild(errLine);
      }

      const ops = document.createElement('div');
      ops.style.display = 'flex';
      ops.style.gap = '6px';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.textContent = r.active ? '停止' : '启动';
      toggle.addEventListener('click', async () => {
        try {
          if (r.active) await webApi.stopTunnel(r.id);
          else await webApi.startTunnel(r.id);
          await this.renderTunnels();
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : '隧道操作失败', 'error');
        }
      });
      ops.append(toggle);
      // 临时隧道不属于持久化规则，仅提供「停止」，避免用户误以为在删除持久化配置。
      if (!r.ephemeral) {
        const del = document.createElement('button');
        del.type = 'button';
        del.textContent = '删除';
        del.addEventListener('click', async () => {
          const ok = await this.deps.confirm(
            `删除隧道「${r.name}」？`,
            r.active ? '这条转发还在运行，删除后会停掉。' : '这条转发规则会从本机移除。',
          );
          if (!ok) return;
          try {
            await webApi.deleteTunnel(r.id);
            await this.renderTunnels();
          } catch (err) {
            this.deps.toast(err instanceof Error ? err.message : '删除隧道失败', 'error');
          }
        });
        ops.append(del);
      }
      row.append(infoWrap, ops);
      rowsEl.appendChild(row);
    }
  }

  private bindDialogs(): void {
    const snipDlg = document.getElementById('snippet-dialog') as HTMLDialogElement;
    const snipName = document.getElementById('snip-name') as HTMLInputElement | null;
    const snipCat = document.getElementById('snip-cat') as HTMLInputElement | null;
    const snipCmd = document.getElementById('snip-cmd') as HTMLTextAreaElement | null;
    const catCombo = document.getElementById('snip-cat-combobox');
    const catMenu = document.getElementById('snip-cat-menu');
    const catList = document.getElementById('snip-cat-list');
    const catClear = document.getElementById('clear-snip-cat');
    const catToggle = document.getElementById('toggle-snip-cat');

    let catMenuOpen = false;
    let catQueryActive = false;
    let catActiveIdx = -1;
    let catVisible: string[] = [];

    const syncCatClear = () => {
      if (!snipCat || !catClear) return;
      catClear.classList.toggle('hidden', snipCat.value.length === 0);
    };

    const getCatPool = (): string[] => this.deps.getSnippetCategories?.() ?? ['常用'];

    const renderCatMenu = (scrollToSelected = false) => {
      if (!catList || !snipCat) return;
      const pool = getCatPool();
      const q = catQueryActive ? snipCat.value.trim().toLowerCase() : '';
      catVisible = q ? pool.filter((c) => c.toLowerCase().includes(q)) : pool;

      const exactExists = pool.some((c) => c.toLowerCase() === snipCat.value.trim().toLowerCase());
      if (catVisible.length === 0) {
        catActiveIdx = -1;
        const empty = document.createElement('div');
        empty.className = 'font-combo-empty';
        empty.textContent = snipCat.value.trim()
          ? `保存时将新建分类「${snipCat.value.trim()}」`
          : '暂无已有分类，可直接输入创建';
        catList.replaceChildren(empty);
        return;
      }

      const curLower = snipCat.value.trim().toLowerCase();
      if (scrollToSelected) {
        catActiveIdx = catVisible.findIndex((c) => c.toLowerCase() === curLower);
      } else if (catActiveIdx >= catVisible.length) {
        catActiveIdx = catVisible.length - 1;
      }

      const nodes = catVisible.map((cat, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'font-combo-item';
        btn.setAttribute('role', 'option');
        const selected = cat.toLowerCase() === curLower;
        if (selected) btn.classList.add('selected');
        if (idx === catActiveIdx) btn.classList.add('active');
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        btn.dataset.index = String(idx);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'font-combo-name';
        nameSpan.textContent = cat;
        btn.appendChild(nameSpan);

        if (selected) {
          const check = document.createElement('span');
          check.className = 'font-combo-check';
          check.textContent = '✓';
          btn.appendChild(check);
        }
        return btn;
      });
      if (catQueryActive && snipCat.value.trim() && !exactExists) {
        const tip = document.createElement('div');
        tip.className = 'font-combo-empty';
        tip.textContent = `保存时将新建分类「${snipCat.value.trim()}」`;
        catList.replaceChildren(...nodes, tip);
      } else {
        catList.replaceChildren(...nodes);
      }
      if (scrollToSelected && catActiveIdx >= 0) {
        nodes[catActiveIdx]?.scrollIntoView({ block: 'nearest' });
      }
    };

    const openCatMenu = (scrollToSelected = true) => {
      if (!catMenu || !snipCat) return;
      catMenuOpen = true;
      catMenu.classList.remove('hidden');
      snipCat.setAttribute('aria-expanded', 'true');
      renderCatMenu(scrollToSelected);
    };

    const closeCatMenu = () => {
      catMenuOpen = false;
      catQueryActive = false;
      catActiveIdx = -1;
      catMenu?.classList.add('hidden');
      snipCat?.setAttribute('aria-expanded', 'false');
    };

    const chooseCat = (cat: string) => {
      if (!snipCat) return;
      snipCat.value = cat;
      syncCatClear();
      closeCatMenu();
      snipCat.focus();
    };

    const updateCatActive = (nextIdx: number, scroll = true) => {
      if (!catList || catVisible.length === 0) return;
      const wrapped = ((nextIdx % catVisible.length) + catVisible.length) % catVisible.length;
      catActiveIdx = wrapped;
      const items = catList.querySelectorAll<HTMLButtonElement>('.font-combo-item');
      items.forEach((el, idx) => {
        const active = idx === wrapped;
        el.classList.toggle('active', active);
        if (active && scroll) el.scrollIntoView({ block: 'nearest' });
      });
    };

    document.getElementById('history-refresh')?.addEventListener('click', () => void this.refreshHistory());
    document.getElementById('history-filter')?.addEventListener('input', (event) => {
      this.historyQuery = (event.target as HTMLInputElement).value;
      void this.refreshHistory();
    });
    document.getElementById('add-snippet')?.addEventListener('click', () => {
      if (snipName) snipName.value = '';
      if (snipCmd) snipCmd.value = '';
      const activeCat = this.deps.getActiveSnippetCategory?.();
      if (snipCat) snipCat.value = activeCat || '常用';
      closeCatMenu();
      syncCatClear();
      snipDlg.showModal();
    });
    document.getElementById('cancel-snippet')?.addEventListener('click', () => snipDlg.close());
    snipDlg.addEventListener('cancel', (e) => {
      if (catMenuOpen) {
        e.preventDefault();
        closeCatMenu();
      }
    });
    snipDlg.addEventListener('close', () => closeCatMenu());
    snipDlg.addEventListener('mousedown', (e) => {
      if (catMenuOpen && catCombo && !catCombo.contains(e.target as Node)) {
        closeCatMenu();
      }
    });
    snipCat?.addEventListener('click', () => {
      if (!catMenuOpen) {
        catQueryActive = false;
        openCatMenu(true);
      }
    });
    snipCat?.addEventListener('input', () => {
      catQueryActive = true;
      syncCatClear();
      if (!catMenuOpen) openCatMenu(false);
      else {
        catActiveIdx = -1;
        renderCatMenu(false);
      }
    });
    snipCat?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!catMenuOpen) {
          catQueryActive = false;
          openCatMenu(true);
        } else {
          updateCatActive(catActiveIdx + 1);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!catMenuOpen) {
          catQueryActive = false;
          openCatMenu(true);
        } else {
          updateCatActive(catActiveIdx < 0 ? catVisible.length - 1 : catActiveIdx - 1);
        }
        return;
      }
      if (e.key === 'Enter' && catMenuOpen && catActiveIdx >= 0 && catVisible[catActiveIdx]) {
        e.preventDefault();
        chooseCat(catVisible[catActiveIdx]);
        return;
      }
      if (e.key === 'Escape' && catMenuOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeCatMenu();
      }
    });
    catToggle?.addEventListener('mousedown', (e) => e.preventDefault());
    catToggle?.addEventListener('click', () => {
      if (catMenuOpen) closeCatMenu();
      else {
        catQueryActive = false;
        openCatMenu(true);
        snipCat?.focus();
      }
    });
    catClear?.addEventListener('mousedown', (e) => e.preventDefault());
    catClear?.addEventListener('click', () => {
      if (!snipCat) return;
      snipCat.value = '';
      catQueryActive = false;
      syncCatClear();
      openCatMenu(false);
      snipCat.focus();
    });
    catList?.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('.font-combo-item')) e.preventDefault();
    });
    catList?.addEventListener('mousemove', (e) => {
      const item = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.font-combo-item');
      if (!item) return;
      const idx = Number(item.dataset.index);
      if (Number.isInteger(idx) && idx !== catActiveIdx && catVisible[idx]) {
        updateCatActive(idx, false);
      }
    });
    catList?.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.font-combo-item');
      if (!item) return;
      const idx = Number(item.dataset.index);
      const chosen = catVisible[idx];
      if (chosen) chooseCat(chosen);
    });
    document.getElementById('snippet-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await webApi.saveSnippet({
          name: snipName ? snipName.value : '',
          category: snipCat ? snipCat.value.trim() || '常用' : '常用',
          command: snipCmd ? snipCmd.value : '',
        });
        snipDlg.close();
        this.deps.reloadQuickOps?.();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : '快捷命令没有保存', 'error');
      }
    });

    const tunDlg = document.getElementById('tunnel-dialog') as HTMLDialogElement;
    const tunMode = document.getElementById('tun-mode') as HTMLSelectElement;
    const syncMode = () => {
      const isSocks = tunMode.value === 'socks5';
      document.getElementById('tun-rhost-wrap')?.classList.toggle('hidden', isSocks);
      document.getElementById('tun-rport-wrap')?.classList.toggle('hidden', isSocks);
    };
    tunMode.addEventListener('change', syncMode);
    document.getElementById('close-tunnels')?.addEventListener('click', () => tunDlg.close());
    document.getElementById('tunnel-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await webApi.saveTunnel({
          name: (document.getElementById('tun-name') as HTMLInputElement).value,
          hostId: (document.getElementById('tun-host') as HTMLSelectElement).value,
          mode: tunMode.value as 'local' | 'remote' | 'socks5',
          localHost: '127.0.0.1',
          localPort: Number((document.getElementById('tun-lport') as HTMLInputElement).value),
          remoteHost: (document.getElementById('tun-rhost') as HTMLInputElement).value,
          remotePort: Number((document.getElementById('tun-rport') as HTMLInputElement).value),
        });
        await this.renderTunnels();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : '隧道规则没有保存', 'error');
      }
    });
  }
}

function formatHistoryTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso.slice(5, 16).replace('T', ' ');
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${m}-${day} ${h}:${min}`;
  } catch {
    return iso.slice(5, 16).replace('T', ' ');
  }
}
