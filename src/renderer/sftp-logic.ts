/** 文件视图里和 DOM 无关的决定，方便锁住编辑、上传和权限。 */

export const PARALLEL_UPLOAD_THRESHOLD_BYTES = 64 * 1024 * 1024;
export const DEFAULT_PARALLEL_UPLOAD_CONCURRENCY = 4;

export interface NamedSize {
  name: string;
  size: number;
  relativePath?: string;
}

export interface UploadItem {
  sourceIndex: number;
  name: string;
  path: string;
  relativePath: string;
  ensureParent: boolean;
}

export interface UploadSkip {
  name: string;
  reason: string;
}

export interface UploadPlan {
  send: UploadItem[];
  skipped: UploadSkip[];
  overwrite: string[];
}

/** 只打开了前面一段时，写回会用这段盖掉整个远端文件。 */
export function editorSaveBlock(truncated: boolean): string | null {
  return truncated ? '这个文件只打开了前面一段，写回会截掉后面的内容' : null;
}

/** 有未保存修改、又还没确认放弃时，编辑器必须留在打开状态。 */
export function keepEditorOpen(dirty: boolean, discardConfirmed: boolean): boolean {
  return dirty && !discardConfirmed;
}

/** 已经列出过目录时，跳转失败不能把这份列表和同名检查清掉。 */
export function failedLoadEffect(haveListing: boolean): 'keep' | 'show-error' {
  return haveListing ? 'keep' : 'show-error';
}

/** 把名字接到当前目录下。斜杠、空名和 .. 都不能出去。 */
export function remoteChildPath(dir: string, name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  if (/[/\\\0]/.test(trimmed)) return null;
  const base = !dir || dir === '/' ? '' : dir.replace(/\/+$/, '');
  return `${base}/${trimmed}`;
}

/** 解析含相对子目录的路径（用于文件夹上传），拒绝 `..`、`.`、空段与空字节逃逸。 */
export function remoteSubPath(dir: string, relativePath: string): string | null {
  if (!relativePath || relativePath.includes('\0')) return null;
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return null;
  const parts = normalized.split('/');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  }
  const base = !dir || dir === '/' ? '' : dir.replace(/\/+$/, '');
  return `${base}/${parts.join('/')}`;
}

/** 名字不合法或同一批里重名的文件不送出（支持单文件及带相对子路径的文件夹上传，不对文件大小设限）。 */
export function planUploads(dir: string, existingNames: readonly string[], files: readonly NamedSize[]): UploadPlan {
  const existing = new Set(existingNames);
  const seenPaths = new Set<string>();
  const overwriteSeen = new Set<string>();
  const send: UploadItem[] = [];
  const skipped: UploadSkip[] = [];
  const overwrite: string[] = [];
  for (const [sourceIndex, file] of files.entries()) {
    const relRaw = (file.relativePath ?? '').trim();
    const isSubPath = relRaw.includes('/') || relRaw.includes('\\');
    const label = relRaw || file.name.trim() || '未命名';
    const path = isSubPath ? remoteSubPath(dir, relRaw) : remoteChildPath(dir, file.name);
    if (!path) {
      skipped.push({ name: label, reason: `${label} 的路径包含非法字符或 ..` });
      continue;
    }
    if (seenPaths.has(path)) {
      skipped.push({ name: label, reason: `${label} 在这一批里重名，已跳过` });
      continue;
    }
    seenPaths.add(path);
    const topName = isSubPath ? relRaw.replace(/\\/g, '/').replace(/^\/+/, '').split('/')[0] : file.name;
    if (existing.has(topName) && !overwriteSeen.has(topName)) {
      overwriteSeen.add(topName);
      overwrite.push(topName);
    }
    send.push({
      sourceIndex,
      name: file.name,
      relativePath: isSubPath ? relRaw.replace(/\\/g, '/').replace(/^\/+/, '') : file.name,
      path,
      ensureParent: isSubPath,
    });
  }
  return { send, skipped, overwrite };
}

export interface ChunkSlice {
  offset: number;
  size: number;
}

/** 计算尚未完成的分片偏移计划（支持断点续传跳过已落盘分片）。 */
export function computeChunkPlan(
  totalBytes: number,
  chunkSize: number,
  completedOffsets: readonly number[] = [],
): ChunkSlice[] {
  if (totalBytes <= 0 || chunkSize <= 0) return [];
  const done = new Set(completedOffsets);
  const plan: ChunkSlice[] = [];
  for (let offset = 0; offset < totalBytes; offset += chunkSize) {
    if (done.has(offset)) continue;
    plan.push({ offset, size: Math.min(chunkSize, totalBytes - offset) });
  }
  return plan;
}

/** 格式化实时传输速率。 */
export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  if (bps < 1024) return `${Math.round(bps)} B/s`;
  const units = ['KB/s', 'MB/s', 'GB/s'];
  let val = bps / 1024;
  let u = 0;
  while (val >= 1024 && u < units.length - 1) {
    val /= 1024;
    u += 1;
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[u]}`;
}

/** 计算并格式化预计剩余时间（ETA）。 */
export function formatEta(remainingBytes: number, bps: number): string {
  if (!Number.isFinite(remainingBytes) || !Number.isFinite(bps) || remainingBytes <= 0 || bps <= 0) return '';
  const sec = Math.ceil(remainingBytes / bps);
  if (sec < 60) return `剩余 ${sec}s`;
  const min = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (min < 60) return remSec > 0 ? `剩余 ${min}m${remSec}s` : `剩余 ${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `剩余 ${hr}h${remMin}m` : `剩余 ${hr}h`;
}

function normPosixDir(dir: string): string {
  if (!dir || dir === '/') return '/';
  const cleaned = dir.replace(/\/+$/, '');
  return cleaned || '/';
}

/** 仅当上传任务属于当前活跃会话，且目标落盘在当前浏览目录（或其直接子目录）时才触发列表刷新。 */
export function shouldRefreshOnUploadDone(
  task: { sessionId: string; direction: string; status: string; remotePath: string },
  boundSession: string | null,
  currentDir: string,
): boolean {
  if (!boundSession || task.direction !== 'upload' || task.status !== 'done') return false;
  if (task.sessionId !== boundSession) return false;
  const cur = normPosixDir(currentDir);
  const remote = task.remotePath || '';
  if (!remote.startsWith('/')) return false;
  if (cur === '/') return true;
  return remote === cur || remote.startsWith(`${cur}/`);
}

export type TransferFilter = 'all' | 'download' | 'upload';

/** 按「全部 / 下载 / 上传」标签过滤传输任务列表。 */
export function filterTransferTasks<T extends { direction: 'upload' | 'download' }>(
  tasks: readonly T[],
  filter: TransferFilter,
): T[] {
  if (filter === 'all') return [...tasks];
  return tasks.filter((t) => t.direction === filter);
}

/** 汇总传输中心徽章计数与聚合实时速率。 */
export function summarizeTransfers(
  tasks: readonly { direction: 'upload' | 'download'; status: string; speedBps?: number }[],
): { total: number; running: number; downloads: number; uploads: number; totalSpeedBps: number } {
  let running = 0;
  let downloads = 0;
  let uploads = 0;
  let totalSpeedBps = 0;
  for (const t of tasks) {
    if (t.direction === 'download') downloads += 1;
    else uploads += 1;
    if (t.status === 'running') {
      running += 1;
      totalSpeedBps += t.speedBps || 0;
    }
  }
  return { total: tasks.length, running, downloads, uploads, totalSpeedBps };
}

/** 中间省略过长的本地下载路径，同时保留盘符前缀与末尾文件夹名称以便辨识。 */
export function shortenPathMiddle(raw: string, maxLen = 40): string {
  const text = raw.trim();
  if (text.length <= maxLen) return text;
  const keepHead = Math.max(8, Math.floor((maxLen - 3) * 0.42));
  const keepTail = Math.max(10, maxLen - 3 - keepHead);
  return `${text.slice(0, keepHead)}...${text.slice(-keepTail)}`;
}

export interface DeletePrompt {
  title: string;
  body: string;
}

/** 符号链接只去掉链接。目录才递归。不能把指向目录的链接说成要删掉目标。 */
export function deletePrompt(kind: 'dir' | 'file' | 'symlink', name: string): DeletePrompt {
  if (kind === 'symlink') {
    return {
      title: `删除链接「${name}」？`,
      body: '只会去掉这个符号链接，不会删除它指向的文件或目录。',
    };
  }
  if (kind === 'dir') {
    return {
      title: `删除目录「${name}」？`,
      body: '这个目录会递归删除，里面的文件和子目录都会去掉，而且不能恢复。',
    };
  }
  return {
    title: `删除「${name}」？`,
    body: '这个文件会从远端删除，不能恢复。',
  };
}

/** 符号链接在列表里几乎总是 0777。权限框要说明改的是目标，默认值用目标的权限位。 */
export function chmodPrompt(kind: 'dir' | 'file' | 'symlink'): string {
  if (kind === 'symlink') {
    return '这会修改链接指向的文件，不是链接本身。输入它的八进制权限';
  }
  return '输入八进制权限 (例如 755 或 644)';
}

/** 三位或四位八进制。755、0644 可以，999 和空字符串不行。 */
export function parseOctalMode(raw: string): number | null {
  const text = raw.trim();
  if (!/^[0-7]{3,4}$/.test(text)) return null;
  return Number.parseInt(text, 8);
}
