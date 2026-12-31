export type AuthType = 'password' | 'privateKey';

export interface HostGroup {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
}

export interface PublicHost {
  id: string;
  alias: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  hasPassphrase: boolean;
  sudoUsername: string | null;
  hasSudoPassword: boolean;
  autoSudo: boolean;
  allowCredentialRead: boolean;
  fingerprint: string | null;
  groupId: string | null;
  jumpHostId: string | null;
  tags: string[];
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HostDraft {
  id?: string;
  alias: string;
  host: string;
  port?: number;
  username: string;
  authType: AuthType;
  secret?: string;
  passphrase?: string;
  clearPassphrase?: boolean;
  sudoUsername?: string;
  sudoPassword?: string;
  clearSudoPassword?: boolean;
  autoSudo?: boolean;
  allowCredentialRead?: boolean;
  clearFingerprint?: boolean;
  groupId?: string | null;
  jumpHostId?: string | null;
  tags?: string[];
  notes?: string;
}

export interface ResolvedHost extends PublicHost {
  secret: string;
  passphrase?: string;
}

export interface ConnectInfo {
  sessionId: string;
  alias: string;
  username: string;
  host: string;
  port: number;
  kind: 'ssh' | 'local';
  shell: 'posix' | 'powershell' | 'fish';
  hostId?: string;
}

export interface PrivateKeyPick {
  name: string;
  text: string;
}

export interface SftpEntry {
  name: string;
  path: string;
  kind: 'dir' | 'file' | 'symlink';
  size: number;
  mtimeMs: number;
  mode: number;
  permissions: string;
}

export interface SftpListPage {
  dir: string;
  path: string;
  total: number;
  returned: number;
  offset: number;
  hasMore: boolean;
  entries: SftpEntry[];
}

export interface TransferTask {
  id: string;
  sessionId: string;
  direction: 'upload' | 'download';
  filename: string;
  remotePath: string;
  localPath?: string;
  transferred: number;
  total: number;
  status: 'running' | 'done' | 'error' | 'cancelled';
  error?: string;
  speedBps?: number;
  parallel?: number;
}

export interface DiskStat {
  filesystem: string;
  mount: string;
  totalKb: number;
  usedKb: number;
  availKb: number;
  usePercent: number;
}

export interface NetStat {
  rxBytesPerSec: number;
  txBytesPerSec: number;
  totalRxBytes: number;
  totalTxBytes: number;
}

export interface DiskIoStat {
  readBytesPerSec: number;
  writeBytesPerSec: number;
  readIops: number;
  writeIops: number;
}

export interface ProcessStat {
  pid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  command: string;
}

export interface ServerMetrics {
  sampledAt: string;
  hostname: string;
  uptimeSeconds: number;
  loadAvg: [number, number, number];
  cpuPercent: number;
  memTotalKb: number;
  memUsedKb: number;
  swapTotalKb: number;
  swapUsedKb: number;
  disks: DiskStat[];
  net: NetStat;
  diskIo?: DiskIoStat;
  processes: ProcessStat[];
}

export type TunnelMode = 'local' | 'remote' | 'socks5';

export interface TunnelRule {
  id: string;
  name: string;
  hostId: string;
  mode: TunnelMode;
  localHost: string;
  localPort: number;
  remoteHost?: string;
  remotePort?: number;
}

export interface TunnelRuntime extends TunnelRule {
  active: boolean;
  connections: number;
  error?: string;
  ephemeral?: boolean;
}

export interface CommandSnippet {
  id: string;
  name: string;
  category: string;
  command: string;
  description?: string;
  createdAt?: string;
}

export type McpPolicy = 'full' | 'readonly' | 'paused';

export interface McpClientSyncItem {
  client: string;
  path: string;
  action: 'created' | 'updated' | 'unchanged' | 'error' | string;
  error?: string;
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'error';

export interface UpdateState {
  currentVersion: string;
  latestVersion?: string | null;
  hasUpdate: boolean;
  ignored: boolean;
  canAutoInstall: boolean;
  phase: UpdatePhase;
  releaseName?: string | null;
  notes: string;
  publishedAt?: string | null;
  htmlUrl?: string | null;
  assetName?: string | null;
  assetSize: number;
  downloaded: number;
  speedBps: number;
  error?: string | null;
  checkedAt?: number | null;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  fontSize: number;
  fontFamily: string;
  showHiddenFiles: boolean;
  monitorIntervalMs: number;
  mcpPolicy: McpPolicy;
  mcpBlockDangerous: boolean;
  downloadDir: string;
  effectiveDownloadDir?: string;
  ignoredUpdateVersion: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string };
