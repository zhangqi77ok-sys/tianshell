import type {
  AppSettings,
  CommandSnippet,
  ConnectInfo,
  HostDraft,
  HostGroup,
  McpClientSyncItem,
  PublicHost,
  SftpEntry,
  SftpListPage,
  TunnelRule,
  TunnelRuntime,
  UpdateState,
} from '../shared/types.js';

declare global {
  interface Window {
    __TIANSHELL_TOKEN__?: string;
    __TIANSHELL_DESKTOP__?: string;
  }
}

export function resolveClientToken(): string {
  if (typeof window !== 'undefined') {
    if (window.__TIANSHELL_TOKEN__) return window.__TIANSHELL_TOKEN__;
    const q = new URLSearchParams(window.location.search).get('token');
    if (q) return q;
  }
  return '';
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = resolveClientToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('x-tianshell-token', token);
  if (init.body && typeof init.body === 'string' && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const resp = await fetch(path, { ...init, headers });
  return readApiResult<T>(resp.status, await resp.text());
}

/** 把工作台响应收成数据或一句能直接给人看的错误。非 JSON 的 413 兜底返回可读提示。 */
export function readApiResult<T>(status: number, raw: string): T {
  const body = raw.trim();
  if (body.startsWith('{')) {
    try {
      const parsed = JSON.parse(body) as { ok?: unknown; error?: unknown; data?: T };
      if (parsed && typeof parsed === 'object' && typeof parsed.ok === 'boolean') {
        if (!parsed.ok) {
          const message = typeof parsed.error === 'string' && parsed.error ? parsed.error : `请求失败 (${status})`;
          throw new Error(message);
        }
        return parsed.data as T;
      }
    } catch (err) {
      if (err instanceof Error && !(err instanceof SyntaxError)) throw err;
    }
  }
  if (status === 413) throw new Error('请求体过大 (413)');
  throw new Error(body || `请求失败 (${status})`);
}

export interface HistoryEntry {
  id: string;
  at: string;
  hostId?: string;
  alias?: string;
  sessionKind: string;
  command: string;
  cwd?: string;
  exitCode?: number;
  ok?: boolean;
  source: string;
}

export const webApi = {
  getHosts: () => apiRequest<{ hosts: PublicHost[]; groups: HostGroup[]; dataDir: string }>('/api/hosts'),
  // 桌面授权只随保存主机的请求发送，不能交给 MCP 或外部链接。
  saveHost: (draft: HostDraft) => {
    const grant = window.__TIANSHELL_DESKTOP__;
    return apiRequest<PublicHost>('/api/hosts', {
      method: 'POST', body: JSON.stringify(draft),
      headers: grant ? { Authorization: 'Bearer ' + grant } : undefined,
      redirect: 'error',
    });
  },
  deleteHost: (id: string) => apiRequest<boolean>(`/api/hosts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  deleteHosts: (ids: string[]) =>
    apiRequest<{ deleted: number }>('/api/hosts/batch-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  moveHostGroup: (id: string, groupId: string | null) =>
    apiRequest<PublicHost>(`/api/hosts/${encodeURIComponent(id)}/group`, {
      method: 'PUT',
      body: JSON.stringify({ groupId }),
    }),
  moveHostsGroup: (ids: string[], groupId: string | null) =>
    apiRequest<PublicHost[]>('/api/hosts/group', {
      method: 'PUT',
      body: JSON.stringify({ ids, groupId }),
    }),
  saveGroup: (name: string, id?: string, parentId?: string | null) =>
    apiRequest<HostGroup>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(parentId === undefined ? { name, id } : { name, id, parentId }),
    }),
  reorderGroups: (payload: { ids: string[]; movedId?: string; parentId?: string | null }) =>
    apiRequest<HostGroup[]>('/api/groups/order', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteGroup: (id: string) => apiRequest<boolean>(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listHistory: (query = '') => {
    const params = new URLSearchParams({ limit: '80' });
    if (query.trim()) params.set('q', query.trim());
    return apiRequest<HistoryEntry[]>(`/api/history?${params.toString()}`);
  },
  listSnippets: () => apiRequest<CommandSnippet[]>('/api/snippets'),
  saveSnippet: (draft: Omit<CommandSnippet, 'id'> & { id?: string }) =>
    apiRequest<CommandSnippet>('/api/snippets', { method: 'POST', body: JSON.stringify(draft) }),
  deleteSnippet: (id: string) => apiRequest<boolean>(`/api/snippets/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listTunnels: () => apiRequest<TunnelRuntime[]>('/api/tunnels'),
  saveTunnel: (rule: Omit<TunnelRule, 'id'> & { id?: string }) =>
    apiRequest<TunnelRule>('/api/tunnels', { method: 'POST', body: JSON.stringify(rule) }),
  deleteTunnel: (id: string) => apiRequest<boolean>(`/api/tunnels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  startTunnel: (id: string) => apiRequest<{ port: number }>('/api/tunnels/start', { method: 'POST', body: JSON.stringify({ id }) }),
  stopTunnel: (id: string) => apiRequest<boolean>('/api/tunnels/stop', { method: 'POST', body: JSON.stringify({ id }) }),

  getSettings: () => apiRequest<AppSettings>('/api/settings'),
  updateSettings: (patch: Partial<AppSettings>) =>
    apiRequest<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),

  openSession: (payload: { kind: 'ssh' | 'local'; hostId?: string; cols?: number; rows?: number }, signal?: AbortSignal) =>
    apiRequest<ConnectInfo>('/api/sessions', { method: 'POST', body: JSON.stringify(payload), signal }),
  closeSession: (sessionId: string) =>
    apiRequest<boolean>(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),

  sftpList: (sid: string, dirPath: string, refresh = false) =>
    apiRequest<SftpEntry[]>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/list?path=${encodeURIComponent(dirPath)}${refresh ? '&refresh=true' : ''}`,
    ),
  sftpListResolved: (sid: string, dirPath: string, refresh = false) =>
    apiRequest<{ dir: string; entries: SftpEntry[] }>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/list?path=${encodeURIComponent(dirPath)}&includeDir=true${refresh ? '&refresh=true' : ''}`,
    ),
  sftpListPage: (
    sid: string,
    dirPath: string,
    opts: {
      offset?: number;
      limit?: number;
      sort?: 'name' | 'size' | 'mtime';
      order?: 'asc' | 'desc';
      showHidden?: boolean;
      refresh?: boolean;
    } = {},
  ) => {
    const params = new URLSearchParams({
      path: dirPath,
      includeDir: 'true',
      paged: 'true',
      offset: String(opts.offset ?? 0),
      limit: String(opts.limit ?? 200),
      showHidden: String(opts.showHidden ?? true),
    });
    if (opts.sort) params.set('sort', opts.sort);
    if (opts.order) params.set('order', opts.order);
    if (opts.refresh) params.set('refresh', 'true');
    return apiRequest<SftpListPage>(`/api/sessions/${encodeURIComponent(sid)}/sftp/list?${params.toString()}`);
  },
  sftpReadText: (sid: string, filePath: string) =>
    apiRequest<{ content: string; truncated: boolean }>(`/api/sessions/${encodeURIComponent(sid)}/sftp/text?path=${encodeURIComponent(filePath)}`),
  sftpWriteText: (sid: string, filePath: string, content: string) =>
    apiRequest<boolean>(`/api/sessions/${encodeURIComponent(sid)}/sftp/text`, {
      method: 'PUT',
      body: JSON.stringify({ path: filePath, content }),
    }),
  sftpMkdir: (sid: string, dirPath: string) =>
    apiRequest<boolean>(`/api/sessions/${encodeURIComponent(sid)}/sftp/mkdir`, { method: 'POST', body: JSON.stringify({ path: dirPath }) }),
  sftpRename: (sid: string, oldPath: string, newPath: string) =>
    apiRequest<boolean>(`/api/sessions/${encodeURIComponent(sid)}/sftp/rename`, {
      method: 'POST',
      body: JSON.stringify({ oldPath, newPath }),
    }),
  sftpDelete: (sid: string, targetPath: string) =>
    apiRequest<boolean>(`/api/sessions/${encodeURIComponent(sid)}/sftp/delete`, { method: 'POST', body: JSON.stringify({ path: targetPath }) }),
  sftpStat: (sid: string, targetPath: string) =>
    apiRequest<{ mode: number }>(`/api/sessions/${encodeURIComponent(sid)}/sftp/stat?path=${encodeURIComponent(targetPath)}`),
  sftpChmod: (sid: string, targetPath: string, mode: number) =>
    apiRequest<boolean>(`/api/sessions/${encodeURIComponent(sid)}/sftp/chmod`, {
      method: 'POST',
      body: JSON.stringify({ path: targetPath, mode }),
    }),
  sftpDownloadGrant: (
    sid: string,
    targetPath: string,
    kind: 'file' | 'archive',
    opts?: { compress?: boolean; items?: string[] },
  ) =>
    apiRequest<{ href: string }>(`/api/sessions/${encodeURIComponent(sid)}/sftp/download-grant`, {
      method: 'POST',
      body: JSON.stringify({
        path: targetPath,
        kind,
        ...(opts?.compress !== undefined ? { compress: opts.compress } : {}),
        ...(opts?.items?.length ? { items: opts.items } : {}),
      }),
    }),
  sftpDownloadToDisk: (
    sid: string,
    targetPath: string,
    kind: 'file' | 'archive',
    opts?: { compress?: boolean; items?: string[] },
  ) =>
    apiRequest<{ tid: string; filename: string; downloadDir: string }>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/download-to-disk`,
      {
        method: 'POST',
        body: JSON.stringify({
          path: targetPath,
          kind,
          ...(opts?.compress !== undefined ? { compress: opts.compress } : {}),
          ...(opts?.items?.length ? { items: opts.items } : {}),
        }),
      },
    ),
  pickLocalDir: (initialDir?: string) =>
    apiRequest<{ path: string | null; cancelled: boolean }>('/api/local/pick-dir', {
      method: 'POST',
      body: JSON.stringify(initialDir ? { initialDir } : {}),
    }),
  openLocalFile: (filePath: string, reveal = false) =>
    apiRequest<boolean>('/api/local/open', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, reveal }),
    }),
  openDownloadDir: () =>
    apiRequest<boolean>('/api/local/open-download-dir', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  writeCursorMcp: () =>
    apiRequest<{ action: 'created' | 'updated' | 'unchanged'; path: string; synced?: McpClientSyncItem[] }>('/api/mcp/cursor', {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    }),
  syncAllMcp: () =>
    apiRequest<{ synced: McpClientSyncItem[] }>('/api/mcp/sync-all', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  sftpUploadFile: async (
    sid: string,
    targetPath: string,
    file: File,
    opts?: { signal?: AbortSignal; ensureParent?: boolean },
  ) => {
    const params = new URLSearchParams({
      path: targetPath,
      total: String(file.size),
    });
    if (opts?.ensureParent) params.set('ensureParent', 'true');
    return apiRequest<{ tid: string; bytes?: number }>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload?${params.toString()}`,
      { method: 'POST', body: file, signal: opts?.signal },
    );
  },
  sftpUploadInit: (
    sid: string,
    payload: { path: string; total: number; ensureParent?: boolean; resumeId?: string },
  ) =>
    apiRequest<{ uploadId: string; chunkSize: number; completedOffsets: number[]; resumed: boolean }>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/init`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  sftpUploadChunk: (
    sid: string,
    uploadId: string,
    offset: number,
    chunk: Blob,
    signal?: AbortSignal,
  ) =>
    apiRequest<{ offset: number; bytes: number }>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/${encodeURIComponent(uploadId)}/chunk?offset=${offset}`,
      { method: 'PUT', body: chunk, signal },
    ),
  sftpUploadComplete: (sid: string, uploadId: string) =>
    apiRequest<{ tid: string; bytes: number }>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/${encodeURIComponent(uploadId)}/complete`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  sftpUploadAbort: (sid: string, uploadId: string) =>
    apiRequest<boolean>(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/${encodeURIComponent(uploadId)}`,
      { method: 'DELETE' },
    ),
  cancelTransfer: (tid: string) =>
    apiRequest<boolean>(`/api/transfers/${encodeURIComponent(tid)}/cancel`, { method: 'POST' }),

  mcpInfo: () =>
    apiRequest<{ url: string; sseUrl: string; transport: string; tools: string[] }>('/api/mcp'),

  listFonts: () => apiRequest<{ fonts: string[]; monoFonts?: string[] }>('/api/fonts'),

  getUpdateStatus: () => apiRequest<UpdateState>('/api/update/status'),
  checkUpdate: () => apiRequest<UpdateState>('/api/update/check', { method: 'POST', body: JSON.stringify({}) }),
  ignoreUpdate: (version: string) =>
    apiRequest<UpdateState>('/api/update/ignore', {
      method: 'POST',
      body: JSON.stringify({ version }),
    }),
  installUpdate: () => apiRequest<UpdateState>('/api/update/install', { method: 'POST', body: JSON.stringify({}) }),
  cancelUpdate: () =>
    apiRequest<{ cancelled: boolean }>('/api/update/cancel', { method: 'POST', body: JSON.stringify({}) }),
};

export interface LiveSocket {
  send(data: string): void;
  readonly readyState: number;
}

/** 解析服务端合并后的二进制终端帧：[1][idLen][id][payloadLen u32be][payload]。 */
export function parseTerminalFrames(buffer: ArrayBuffer, onChunk: (sessionId: string, data: Uint8Array) => void): void {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos + 2 <= bytes.length) {
    if (bytes[pos] !== 1) return;
    const idLen = bytes[pos + 1];
    const idStart = pos + 2;
    const lenPos = idStart + idLen;
    if (lenPos + 4 > bytes.length) return;
    const dataLen =
      ((bytes[lenPos] << 24) | (bytes[lenPos + 1] << 16) | (bytes[lenPos + 2] << 8) | bytes[lenPos + 3]) >>> 0;
    const dataStart = lenPos + 4;
    const end = dataStart + dataLen;
    if (end > bytes.length) return;
    const sessionId = decoder.decode(bytes.subarray(idStart, lenPos));
    onChunk(sessionId, bytes.subarray(dataStart, end));
    pos = end;
  }
}

export function connectWs(
  onEvent: (msg: Record<string, unknown>) => void,
  onOpen?: () => void,
  onTerminal?: (sessionId: string, data: Uint8Array) => void,
): LiveSocket {
  let socket: WebSocket | null = null;
  let attempt = 0;
  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?token=${encodeURIComponent(resolveClientToken())}`);
    ws.binaryType = 'arraybuffer';
    socket = ws;
    ws.addEventListener('open', () => {
      attempt = 0;
      onOpen?.();
    });
    ws.addEventListener('message', (ev) => {
      if (typeof ev.data === 'string') {
        try {
          onEvent(JSON.parse(ev.data) as Record<string, unknown>);
        } catch {
          // Ignore malformed server events.
        }
        return;
      }
      if (onTerminal && ev.data instanceof ArrayBuffer) {
        parseTerminalFrames(ev.data, onTerminal);
      }
    });
    ws.addEventListener('close', () => {
      attempt += 1;
      window.setTimeout(open, Math.min(4000, 400 * attempt));
    });
  };
  open();
  return {
    send(data: string) {
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(data);
    },
    get readyState() {
      return socket?.readyState ?? WebSocket.CLOSED;
    },
  };
}
