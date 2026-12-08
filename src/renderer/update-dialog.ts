import type { UpdateState } from '../shared/types.js';
import { webApi } from './api-client.js';
import { formatSpeed } from './sftp-logic.js';
import { formatBytes } from './sftp-panel.js';
import {
  computeUpdatePercent,
  formatReleaseDate,
  formatVersionTag,
  parseReleaseNotesBlocks,
  shouldAutoShowUpdateDialog,
  type NoteInlineSegment,
} from './update-logic.js';

export interface UpdateDialogDeps {
  toast: (msg: string, kind?: 'info' | 'error') => void;
}

const STARTUP_CHECK_DELAY_MS = 2500;

/** 负责应用自动检查更新、更新内容展示、忽略持久化与一键下载安装的弹窗控制器。 */
export class UpdateDialogController {
  private readonly deps: UpdateDialogDeps;
  private state: UpdateState | null = null;
  private dismissedVersion: string | null = null;
  private manualChecking = false;
  private startupTimer: number | null = null;

  private readonly dialog: HTMLDialogElement | null;
  private readonly titleEl: HTMLElement | null;
  private readonly dateEl: HTMLElement | null;
  private readonly curVerEl: HTMLElement | null;
  private readonly newVerEl: HTMLElement | null;
  private readonly sizeEl: HTMLElement | null;
  private readonly releaseNameEl: HTMLElement | null;
  private readonly notesEl: HTMLElement | null;
  private readonly progressBox: HTMLElement | null;
  private readonly progressLabel: HTMLElement | null;
  private readonly progressMeta: HTMLElement | null;
  private readonly progressFill: HTMLElement | null;
  private readonly errorBox: HTMLElement | null;
  private readonly errorText: HTMLElement | null;
  private readonly manualLink: HTMLAnchorElement | null;
  private readonly closeBtn: HTMLButtonElement | null;
  private readonly ignoreBtn: HTMLButtonElement | null;
  private readonly actionBtn: HTMLButtonElement | null;
  private readonly moreDot: HTMLElement | null;
  private readonly menuDot: HTMLElement | null;
  private readonly menuLabel: HTMLElement | null;

  constructor(deps: UpdateDialogDeps) {
    this.deps = deps;
    this.dialog = document.getElementById('update-dialog') as HTMLDialogElement | null;
    this.titleEl = document.getElementById('update-dialog-title');
    this.dateEl = document.getElementById('update-date');
    this.curVerEl = document.getElementById('update-cur-ver');
    this.newVerEl = document.getElementById('update-new-ver');
    this.sizeEl = document.getElementById('update-asset-size');
    this.releaseNameEl = document.getElementById('update-release-name');
    this.notesEl = document.getElementById('update-notes');
    this.progressBox = document.getElementById('update-progress-box');
    this.progressLabel = document.getElementById('update-progress-label');
    this.progressMeta = document.getElementById('update-progress-meta');
    this.progressFill = document.getElementById('update-progress-fill');
    this.errorBox = document.getElementById('update-error-box');
    this.errorText = document.getElementById('update-error-text');
    this.manualLink = document.getElementById('update-manual-link') as HTMLAnchorElement | null;
    this.closeBtn = document.getElementById('update-close-btn') as HTMLButtonElement | null;
    this.ignoreBtn = document.getElementById('update-ignore-btn') as HTMLButtonElement | null;
    this.actionBtn = document.getElementById('update-action-btn') as HTMLButtonElement | null;
    this.moreDot = document.getElementById('nav-more-dot');
    this.menuDot = document.getElementById('nav-update-dot');
    this.menuLabel = document.getElementById('check-update-label');
    this.bindEvents();
  }

  private bindEvents(): void {
    this.closeBtn?.addEventListener('click', () => this.dismissForSession());
    this.dialog?.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.dismissForSession();
    });
    this.ignoreBtn?.addEventListener('click', () => void this.handleIgnore());
    this.actionBtn?.addEventListener('click', () => void this.handlePrimaryAction());
  }

  /** 启动后延迟后台静默检查更新，不阻塞终端首屏渲染。 */
  scheduleStartupCheck(): void {
    void webApi.getUpdateStatus().then((snap) => {
      this.applyState(snap, false);
    }).catch(() => {});
    if (this.startupTimer !== null) window.clearTimeout(this.startupTimer);
    this.startupTimer = window.setTimeout(() => {
      this.startupTimer = null;
      void this.runCheck(false);
    }, STARTUP_CHECK_DELAY_MS);
  }

  /** 用户手动点击「检查更新」时触发，无论该版本是否被忽略都会展示更新弹窗或结果提示。 */
  async checkManually(): Promise<void> {
    if (this.manualChecking) return;
    this.manualChecking = true;
    try {
      await this.runCheck(true);
    } finally {
      this.manualChecking = false;
    }
  }

  /** 接收后端 WebSocket 推送的实时下载进度与安装阶段状态。 */
  onUpdateEvent(next: UpdateState): void {
    this.applyState(next, false);
  }

  private async runCheck(manual: boolean): Promise<void> {
    if (manual) this.deps.toast('正在检查新版本…');
    try {
      const snap = await webApi.checkUpdate();
      this.applyState(snap, manual);
      if (manual) {
        if (snap.hasUpdate) {
          this.openDialog();
        } else {
          this.deps.toast(`当前已是最新版本 (${formatVersionTag(snap.currentVersion)})`);
        }
      } else if (shouldAutoShowUpdateDialog(snap, this.dismissedVersion)) {
        this.openDialog();
      }
    } catch (err) {
      if (manual) {
        this.deps.toast(err instanceof Error ? err.message : '检查更新失败，请检查网络连接', 'error');
      }
    }
  }

  private applyState(next: UpdateState, forceRender: boolean): void {
    this.state = next;
    const showDot = Boolean(next.hasUpdate);
    this.moreDot?.classList.toggle('hidden', !showDot);
    this.menuDot?.classList.toggle('hidden', !showDot);
    if (this.menuLabel) {
      const curTag = formatVersionTag(next.currentVersion);
      this.menuLabel.textContent = next.hasUpdate && next.latestVersion
        ? `发现新版本 ${formatVersionTag(next.latestVersion)}`
        : `检查更新 (${curTag})`;
    }
    if (this.dialog?.open || forceRender) {
      this.renderDialog(next);
    }
  }

  private openDialog(): void {
    if (!this.dialog || !this.state) return;
    this.renderDialog(this.state);
    if (!this.dialog.open) this.dialog.showModal();
  }

  private dismissForSession(): void {
    const phase = this.state?.phase;
    // 校验或正在启动覆盖安装期间禁止关闭窗口，防止误操作
    if (phase === 'verifying' || phase === 'installing') return;
    if (phase === 'downloading') {
      this.deps.toast('安装包正在下载中，如需退出请先点击「取消下载」');
      return;
    }
    if (this.state?.latestVersion) {
      this.dismissedVersion = this.state.latestVersion;
    }
    if (this.dialog?.open) this.dialog.close();
  }

  private async handleIgnore(): Promise<void> {
    const ver = this.state?.latestVersion;
    if (!ver) {
      if (this.dialog?.open) this.dialog.close();
      return;
    }
    if (this.ignoreBtn) this.ignoreBtn.disabled = true;
    try {
      const snap = await webApi.ignoreUpdate(ver);
      this.state = snap;
      this.dismissedVersion = ver;
      if (this.dialog?.open) this.dialog.close();
      this.deps.toast(`已忽略 ${formatVersionTag(ver)}，将继续使用当前版本`);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '保存忽略状态失败', 'error');
    } finally {
      if (this.ignoreBtn) this.ignoreBtn.disabled = false;
    }
  }

  private async handlePrimaryAction(): Promise<void> {
    if (!this.state) return;
    if (this.state.phase === 'downloading') {
      try {
        await webApi.cancelUpdate();
        this.deps.toast('已取消安装包下载');
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : '取消下载失败', 'error');
      }
      return;
    }
    if (!this.state.canAutoInstall) {
      if (this.state.htmlUrl) window.open(this.state.htmlUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (this.actionBtn) this.actionBtn.disabled = true;
    try {
      const snap = await webApi.installUpdate();
      this.applyState(snap, true);
    } catch (err) {
      this.deps.toast(err instanceof Error ? err.message : '启动自动更新失败', 'error');
      if (this.state) this.renderDialog(this.state);
    }
  }

  private renderDialog(s: UpdateState): void {
    if (this.titleEl) {
      this.titleEl.textContent = s.phase === 'installing'
        ? '正在安装更新'
        : s.phase === 'downloading' || s.phase === 'verifying'
          ? '正在下载新版本'
          : '发现新版本';
    }
    if (this.curVerEl) this.curVerEl.textContent = formatVersionTag(s.currentVersion);
    if (this.newVerEl) this.newVerEl.textContent = formatVersionTag(s.latestVersion);
    const dateStr = formatReleaseDate(s.publishedAt);
    if (this.dateEl) {
      this.dateEl.textContent = dateStr ? `发布于 ${dateStr}` : '';
      this.dateEl.classList.toggle('hidden', !dateStr);
    }
    if (this.sizeEl) {
      const hasSize = s.assetSize > 0;
      this.sizeEl.textContent = hasSize ? formatBytes(s.assetSize) : '';
      this.sizeEl.classList.toggle('hidden', !hasSize);
    }
    if (this.releaseNameEl) {
      const title = (s.releaseName || '').trim();
      this.releaseNameEl.textContent = title;
      this.releaseNameEl.classList.toggle('hidden', !title);
    }
    this.renderNotes(s.notes);
    this.renderProgressAndButtons(s);
    if (this.manualLink) {
      const url = (s.htmlUrl || '').trim();
      const safe = url.startsWith('https://github.com/zhangqi77ok-sys/tianshell/releases');
      this.manualLink.classList.toggle('hidden', !safe);
      if (safe) this.manualLink.href = url;
    }
  }

  private renderNotes(markdown: string): void {
    if (!this.notesEl) return;
    this.notesEl.textContent = '';
    const blocks = parseReleaseNotesBlocks(markdown);
    if (!blocks.length) {
      const empty = document.createElement('p');
      empty.className = 'update-notes-empty';
      empty.textContent = '该版本未填写详细更新说明，可直接点击「立即更新」体验最新功能与修复。';
      this.notesEl.appendChild(empty);
      return;
    }
    let activeList: HTMLUListElement | null = null;
    for (const block of blocks) {
      if (block.kind === 'list-item') {
        if (!activeList) {
          activeList = document.createElement('ul');
          activeList.className = 'update-notes-list';
          this.notesEl.appendChild(activeList);
        }
        const li = document.createElement('li');
        appendInlineSegments(li, block.segments);
        activeList.appendChild(li);
        continue;
      }
      activeList = null;
      if (block.kind === 'heading') {
        const h = document.createElement('div');
        h.className = `update-notes-h level-${Math.min(3, block.level)}`;
        h.textContent = block.text;
        this.notesEl.appendChild(h);
      } else {
        const p = document.createElement('p');
        p.className = 'update-notes-p';
        appendInlineSegments(p, block.segments);
        this.notesEl.appendChild(p);
      }
    }
  }

  private renderProgressAndButtons(s: UpdateState): void {
    const busy = s.phase === 'downloading' || s.phase === 'verifying' || s.phase === 'installing';
    this.progressBox?.classList.toggle('hidden', !busy);
    if (busy) {
      const pct = computeUpdatePercent(s.downloaded, s.assetSize);
      if (this.progressLabel) {
        this.progressLabel.textContent = s.phase === 'verifying'
          ? '正在校验安装包完整性 (SHA-256)…'
          : s.phase === 'installing'
            ? '校验通过，正在启动静默覆盖安装并自动重启…'
            : `正在下载 ${s.assetName || '安装包'}…`;
      }
      if (this.progressMeta) {
        if (s.phase === 'downloading') {
          const parts: string[] = [];
          if (pct !== null) parts.push(`${pct}%`);
          parts.push(s.assetSize > 0 ? `${formatBytes(s.downloaded)} / ${formatBytes(s.assetSize)}` : formatBytes(s.downloaded));
          if (s.speedBps > 0) parts.push(formatSpeed(s.speedBps));
          this.progressMeta.textContent = parts.join(' · ');
        } else {
          this.progressMeta.textContent = s.phase === 'installing' ? '即将重启' : '校验中';
        }
      }
      if (this.progressFill) {
        const indeterminate = s.phase !== 'downloading' || pct === null;
        this.progressFill.classList.toggle('indeterminate', indeterminate);
        this.progressFill.style.width = indeterminate ? '100%' : `${pct}%`;
      }
    }

    const hasErr = s.phase === 'error' && Boolean(s.error);
    this.errorBox?.classList.toggle('hidden', !hasErr);
    if (this.errorText) this.errorText.textContent = hasErr ? (s.error || '') : '';

    if (this.closeBtn) this.closeBtn.disabled = s.phase === 'verifying' || s.phase === 'installing';
    if (this.ignoreBtn) {
      this.ignoreBtn.disabled = busy;
      this.ignoreBtn.classList.toggle('hidden', s.phase === 'installing');
    }
    if (this.actionBtn) {
      this.actionBtn.classList.remove('primary', 'danger');
      if (s.phase === 'downloading') {
        this.actionBtn.disabled = false;
        this.actionBtn.classList.add('danger');
        this.actionBtn.textContent = '取消下载';
      } else if (s.phase === 'verifying') {
        this.actionBtn.disabled = true;
        this.actionBtn.classList.add('primary');
        this.actionBtn.textContent = '校验中…';
      } else if (s.phase === 'installing') {
        this.actionBtn.disabled = true;
        this.actionBtn.classList.add('primary');
        this.actionBtn.textContent = '正在安装并重启…';
      } else if (!s.canAutoInstall) {
        this.actionBtn.disabled = false;
        this.actionBtn.classList.add('primary');
        this.actionBtn.textContent = '前往下载页';
      } else if (s.phase === 'error') {
        this.actionBtn.disabled = false;
        this.actionBtn.classList.add('primary');
        this.actionBtn.textContent = '重试更新';
      } else {
        this.actionBtn.disabled = false;
        this.actionBtn.classList.add('primary');
        this.actionBtn.textContent = '立即更新';
      }
    }
  }
}

function appendInlineSegments(parent: HTMLElement, segments: NoteInlineSegment[]): void {
  for (const seg of segments) {
    if (seg.kind === 'bold') {
      const strong = document.createElement('strong');
      strong.textContent = seg.text;
      parent.appendChild(strong);
    } else if (seg.kind === 'code') {
      const code = document.createElement('code');
      code.textContent = seg.text;
      parent.appendChild(code);
    } else {
      parent.appendChild(document.createTextNode(seg.text));
    }
  }
}
