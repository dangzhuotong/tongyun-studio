export type ToolId = 'dev' | 'api' | 'database' | 'git' | 'files';

export type ActiveTab = 'overview' | 'agent' | ToolId;

export interface Project {
  id: string;
  name: string;
  path: string;
  createdAt: string;
  dev?: DevProfile | null;
}

export interface EnvPreset {
  label: string;
  command?: string | null;
  port?: number | null;
  env?: Record<string, string>;
  autoRestart?: boolean | null;
  maxRestarts?: number | null;
  restartIntervalSecs?: number | null;
}

export interface DevProfile {
  command: string;
  port?: number | null;
  healthUrl?: string | null;
  kind: string;
  label: string;
  group?: string | null;
  confidence?: string | null;
  dependsOn?: string[];
  readyTimeoutSecs?: number | null;
  java?: string | null;
  javaHome?: string | null;
  catalinaHome?: string | null;
  node?: string | null;
  nodeHome?: string | null;
  env?: Record<string, string>;
  defaultProfile?: string | null;
  selectedProfile?: string | null;
  profiles?: Record<string, EnvPreset>;
  autoInstall?: boolean | null;
  pullDepsFirst?: boolean | null;
  depsInstalled?: boolean | null;
  autoRestart?: boolean | null;
  maxRestarts?: number | null;
  restartIntervalSecs?: number | null;
}

export interface DevCandidate {
  name: string;
  path: string;
  kind: string;
  label: string;
  confidence: string;
  command: string;
  port?: number | null;
  portGuessed?: boolean;
  healthUrl?: string | null;
  why?: string[];
  alreadyRegistered?: boolean;
  existingProjectId?: string | null;
  existingHasDev?: boolean;
  group?: string | null;
  dependsOn?: string[];
  java?: string | null;
  javaHome?: string | null;
  catalinaHome?: string | null;
  node?: string | null;
  nodeHome?: string | null;
  env?: Record<string, string>;
  defaultProfile?: string | null;
  selectedProfile?: string | null;
  profiles?: Record<string, EnvPreset>;
  autoInstall?: boolean | null;
  pullDepsFirst?: boolean | null;
  autoRestart?: boolean | null;
  maxRestarts?: number | null;
  restartIntervalSecs?: number | null;
}

export interface DevScanReport {
  root: string;
  depth: number;
  dirsVisited: number;
  truncated: boolean;
  candidates: DevCandidate[];
}

export interface DevImportResult {
  workspace: Workspace;
  added: number;
  attached: number;
  unchanged: number;
}

export interface TongyunDevSkipped {
  name: string;
  reason: string;
}

export interface TongyunDevSyncReport {
  configPath: string;
  configSource: string;
  candidates: DevCandidate[];
  skipped: TongyunDevSkipped[];
  truncated: boolean;
}

export interface Workspace {
  version: number;
  projects: Project[];
  activeProjectId: string | null;
}

export interface GitCommit {
  hash: string;
  author: string;
  relativeTime: string;
  message: string;
}

export interface GitSummary {
  isRepository: boolean;
  branch: string | null;
  head: string | null;
  changedFiles: number;
  recentCommits: GitCommit[];
  error: string | null;
}

export interface PackageScript {
  name: string;
  command: string;
}

export interface DbArtifact {
  name: string;
  path: string;
  kind: string;
}

export interface ProjectInspection {
  exists: boolean;
  git: GitSummary;
  httpFiles: number;
  httpFilePaths: string[];
  techStack: string[];
  scripts: PackageScript[];
  dbArtifacts: DbArtifact[];
  depsMissing?: boolean;
  installCommand?: string | null;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes: number;
  modified: string;
}

export interface GitFileChange {
  path: string;
  status: string;
  staged: boolean;
}

export interface GitRefBadge {
  name: string;
  kind: 'head' | 'local' | 'remote' | 'tag';
}

export interface GitGraphEdge {
  fromCol: number;
  toCol: number;
}

export interface GitLogCommit {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  timestamp: number;
  summary: string;
  refs: GitRefBadge[];
  col: number;
  edges: GitGraphEdge[];
}

export interface GitHistoryResult {
  commits: GitLogCommit[];
  total: number;
  hasMore: boolean;
}

export interface GitCommitFileChange {
  path: string;
  oldPath: string | null;
  status: string;
}

export interface GitCommitDetails {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorTimestamp: number;
  committerName: string;
  committerEmail: string;
  commitTimestamp: number;
  message: string;
  files: GitCommitFileChange[];
}

export interface GitStashEntry {
  index: number;
  reference: string;
  message: string;
  date: string;
}

export interface ExecutionResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
  latencyMs: number;
}

export interface SqlQueryResult {
  columns: string[];
  rows: (string | number | boolean | null)[][];
  rowCount: number;
  durationMs: number;
  error: string | null;
}

export interface DbTableInfo {
  name: string;
  kind: string;
}

export interface DbColumnInfo {
  cid: number;
  name: string;
  dataType: string;
  notNull: boolean;
  dfltValue: string | null;
  pk: boolean;
  pkPosition: number;
}

export interface PaginatedData {
  columns: string[];
  rows: string[][];
  totalRows: number;
  page: number;
  pageSize: number;
  sortBy: string | null;
  sortDir: 'asc' | 'desc';
  keyColumn: string | null;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ColumnChange {
  column: string;
  oldValue: string;
  newValue: string;
}

export interface RowChangePlan {
  table: string;
  forwardSql: string;
  forwardParameters: (string | null)[];
  rollbackSql: string;
  rollbackParameters: (string | null)[];
  keyPredicate: string;
  changedColumns: string[];
}

export type DbEngineKind = 'sqlite' | 'mysql' | 'postgres' | 'redis';

/** 已保存连接的展示视图：后端只回是否存有密码，绝不回传口令本身。 */
export interface SavedDbConnection {
  id: string;
  name: string;
  engine: DbEngineKind;
  host: string;
  port: number;
  user: string;
  database: string;
  tls: boolean;
  readOnly: boolean;
  revision: number;
  updatedAt: string;
  hasPassword: boolean;
}

/** 新建/编辑连接的表单入参；password 为 null 表示保留原密码，空串表示清除。 */
export interface DbConnectionInput {
  id: string;
  name: string;
  engine: DbEngineKind | null;
  host: string;
  port: number | null;
  user: string;
  password: string | null;
  database: string;
  tls: boolean;
  readOnly: boolean;
  revision: number | null;
}

export interface DbProbeResult {
  ok: boolean;
  engine: DbEngineKind;
  latencyMs: number;
  detail: string;
  errorCode: string | null;
}

export interface ListeningPort {
  port: number;
  process: string;
}

export interface AiProjectContext {
  projectName: string;
  projectPath: string;
  markdown: string;
}

export interface ToolStatus {
  id: ToolId;
  name: string;
  available: boolean;
  applicationPath: string | null;
  detail: string;
}

export interface LaunchResult {
  message: string;
}

export interface ManagedService {
  id: string;
  projectId: string;
  command: string;
  pid: number | null;
  status: 'running' | 'stopped' | 'exited' | 'failed';
  startedAt: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  outputTruncated: boolean;
  lifecycle: 'stopped' | 'starting' | 'installing' | 'port_open' | 'ready' | 'failed' | 'exited';
  failure: string | null;
  port: number | null;
  portOpen: boolean;
  elapsedSecs: number | null;
  logTail: string;
  readyTimeoutSecs: number;
  reachable: boolean;
  activeProfile?: string | null;
  restartCount?: number;
  autoRestart?: boolean | null;
  maxRestarts?: number | null;
}

export type AgentActionKind = 'terminal' | 'edit' | 'git' | 'sql' | 'http' | 'inspect' | 'plan';

export type AgentActionStatus = 'running' | 'done' | 'error' | 'pending';

export interface AgentActionStep {
  id: string;
  kind: AgentActionKind;
  title: string;
  detail: string;
  status: AgentActionStatus;
  target?: string;
  exitCode?: number;
  durationMs?: number;
  timestamp: string;
  toolPayload?: Record<string, unknown>;
  outputPreview?: string;
}

export interface AgentPlanStepItem {
  id: string;
  text: string;
  status: 'done' | 'active' | 'todo';
}

export interface AgentTaskPlan {
  id: string;
  goal: string;
  status: 'planning' | 'executing' | 'completed' | 'paused';
  progressPercent: number | null;
  steps: AgentPlanStepItem[];
}

export interface AgentHttpInfo {
  running: boolean;
  port?: number | null;
  url?: string | null;
}

export interface AgentSessionState {
  projectId: string | null;
  connectionStatus: 'not_connected' | 'connected';
  agentName: string | null;
  model: string | null;
  mode: 'autonomous' | 'collaborative' | 'observer' | null;
  activeGoal: string | null;
  plan: AgentTaskPlan | null;
  actions: AgentActionStep[];
  tokensConsumed: number | null;
  filesTouched: number | null;
  lastHeartbeat: string | null;
}

export interface DiagnosticReport {
  filePath: string;
  fileSize: number;
  projectCount: number;
  logCount: number;
  exportedAt: string;
}


export interface ApiTransportRequest {
  method: string; url: string; headers: [string,string][]; body?: string;
  protocol: 'http' | 'sse' | 'websocket'; timeoutMs: number;
}
export interface ApiStreamEvent { sequence: number; kind: string; data: string; event: string; id: string }
export interface ApiStreamSnapshot { events: ApiStreamEvent[]; done: boolean; dropped: boolean }
