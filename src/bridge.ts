import type {StudioPluginId, PluginSettings} from './plugins/types';
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Workspace, ProjectInspection, FileEntry, GitFileChange, ExecutionResult, HttpResponse, SqlQueryResult, DbTableInfo, DbColumnInfo, PaginatedData, ListeningPort, AiProjectContext, ManagedService, AgentSessionState, DevScanReport, DevCandidate, DevImportResult, AgentHttpInfo } from './contracts';

export const isDesktop = isTauri();
function native<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isDesktop) return Promise.reject(new Error('本机操作需要在橦云工作台桌面版中使用。'));
  return invoke<T>(command, args);
}
function pluginNative<T>(pluginId:StudioPluginId,operation:string,projectId:string|null|undefined,args:Record<string,unknown>):Promise<T>{
 if(!isDesktop) return native<T>('invoke_plugin');
 if(!projectId) return Promise.reject(new Error('请先选择项目后再使用插件操作。'));
 return native<T>('invoke_plugin',{pluginId,projectId,operation,arguments:args});
}
export const getProjectPluginSettings=(id:string)=>native<PluginSettings>('get_project_plugin_settings',{id});
export const setProjectPluginEnabled=(id:string,pluginId:StudioPluginId,enabled:boolean)=>native<PluginSettings>('set_project_plugin_enabled',{id,pluginId,enabled});
export const setProjectPluginPermission=(id:string,pluginId:StudioPluginId,permission:string,granted:boolean)=>native<PluginSettings>('set_project_plugin_permission',{id,pluginId,permission,granted});
export function loadWorkspace(): Promise<Workspace> {
  return isDesktop ? native('load_workspace') : Promise.resolve({ version: 1, projects: [], activeProjectId: null });
}
export const addProject = (path: string) => native<Workspace>('add_project', { path });
export const selectProject = (id: string) => native<Workspace>('select_project', { id });
export const removeProject = (id: string) => native<Workspace>('remove_project', { id });
export const inspectProject = (id: string) => native<ProjectInspection>('inspect_project', { id });
export const readProjectTree = (id: string, relativeDir?: string) => pluginNative<FileEntry[]>('files','read_project_tree',id, { id, relativeDir: relativeDir ?? null });
export const readProjectFileContent = (id: string, relativePath: string, pluginId:StudioPluginId='files') => pluginNative<string>(pluginId,'read_project_file_content',id, { id, relativePath });
export const getGitChangedFiles = (id: string) => pluginNative<GitFileChange[]>('git','get_git_changed_files',id, { id });
export const getGitDiff = (id: string, filePath?: string) => pluginNative<string>('git','get_git_diff',id, { id, filePath: filePath ?? null });
export const createGitCommit = (id: string, message: string) => pluginNative<string>('git','create_git_commit',id, { id, message });
export const gitCommitAmend = (id: string, message?: string) => pluginNative<string>('git','git_commit_amend',id, { id, message: message ?? null });
export const gitStageFile = (id: string, path: string) => pluginNative<string>('git','git_stage_file',id, { id, path });
export const gitUnstageFile = (id: string, path: string) => pluginNative<string>('git','git_unstage_file',id, { id, path });
export const gitStageAll = (id: string) => pluginNative<string>('git','git_stage_all',id, { id });
export const gitUnstageAll = (id: string) => pluginNative<string>('git','git_unstage_all',id, { id });
export const gitDiscardFile = (id: string, path: string) => pluginNative<string>('git','git_discard_file',id, { id, path });
export const gitCreateBranch = (id: string, branchName: string) => pluginNative<string>('git','git_create_branch',id, { id, branchName });
export const gitRemoteSync = (id: string, action: 'fetch' | 'pull' | 'push') => pluginNative<string>('git','git_remote_sync',id, { id, action });
export const getGitBranches = (id: string) => pluginNative<string[]>('git','get_git_branches',id, { id });
export const switchGitBranch = (id: string, branch: string) => pluginNative<string>('git','switch_git_branch',id, { id, branch });
export const executeProjectScript = (id: string, command: string) => pluginNative<ExecutionResult>('dev','execute_project_script',id, { id, command });
export const sendHttpRequest = (method: string, url: string, headers: [string, string][], body?: string, projectId?:string|null) => pluginNative<HttpResponse>('api','send_http_request',projectId, { method, url, headers, body: body ?? null });
export const executeSqlQuery = (id: string, dbPath: string, sql: string) => pluginNative<SqlQueryResult>('database','execute_sql_query',id, { id, dbPath, sql });
export const getDbTables = (id: string, dbPath: string) => pluginNative<DbTableInfo[]>('database','get_db_tables',id, { id, dbPath });
export const getTableColumns = (id: string, dbPath: string, tableName: string) => pluginNative<DbColumnInfo[]>('database','get_table_columns',id, { id, dbPath, tableName });
export const getTableData = (id: string, dbPath: string, tableName: string, page: number, pageSize: number) => pluginNative<PaginatedData>('database','get_table_data',id, { id, dbPath, tableName, page, pageSize });
export const detectListeningPorts = () => native<ListeningPort[]>('detect_listening_ports');
export const generateAiProjectContext = (id: string) => native<AiProjectContext>('generate_ai_project_context', { id });
export const openProjectDirectory = (id: string) => native<void>('open_project_directory', { id });
export const openInTerminal = (id: string) => native<void>('open_in_terminal', { id });
export const openProjectFile = (id: string, relativePath: string) => pluginNative<void>('files','open_project_file',id, { id, relativePath });
export const chooseProjectDirectory = () => native<string | null>('choose_project_directory');
export const openUrl = (url: string) => native<void>('open_url', { url });
export const writeProjectFile = (id: string, relativePath: string, content: string, pluginId:StudioPluginId='files') => pluginNative<void>(pluginId,'write_project_file',id, { id, relativePath, content });
export const appendProjectFile = (id: string, relativePath: string, content: string, pluginId:StudioPluginId='files') => pluginNative<void>(pluginId,'append_project_file',id, { id, relativePath, content });
export const startProjectService = (id: string, command: string, profile?: string | null) => pluginNative<ManagedService>('dev','start_project_service',id, profile ? { id, command, profile } : { id, command });
export const listProjectServices = (id: string) => native<ManagedService[]>('list_project_services', { id });
export const stopProjectService = (id: string, serviceId: string) => native<ManagedService>('stop_project_service', { id, serviceId });
export const restartProjectService = (id: string, serviceId: string) => pluginNative<ManagedService>('dev','restart_project_service',id, { id, serviceId });
export const scanDevDirectory = (path: string, depth?: number) => native<DevScanReport>('scan_dev_directory', { path, depth: depth ?? null });
export const getAgentHttpInfo = () => native<AgentHttpInfo>('agent_http_info');
export const importDevCandidates = (candidates: DevCandidate[]) => native<DevImportResult>('import_dev_candidates', { candidates });
export const startDevGroup = (group: string) => native<ManagedService[]>('start_dev_group', { group });
export const stopDevGroup = (group: string) => native<ManagedService[]>('stop_dev_group', { group });
export const devServiceLogTail = (id: string, serviceId: string, lines?: number) => native<string>('dev_service_log_tail', { id, serviceId, lines: lines ?? null });
export const devProjectLogTail = (id: string, lines?: number) => native<string | null>('dev_project_log_tail', { id, lines: lines ?? null });
export const updateProjectDev = (id: string, dev: import('./contracts').DevProfile | null) => pluginNative<Workspace>('dev','update_project_dev',id, { id, dev });
export const updateProjectAutoInstall = (id: string, autoInstall: boolean) => pluginNative<Workspace>('dev','update_project_auto_install',id, { id, autoInstall });
export const installProjectDependencies = (id: string) => pluginNative<ManagedService>('dev','install_project_dependencies',id, { id });
export function getInitialAgentSession(projectId: string | null = null): AgentSessionState {
  return { projectId, connectionStatus: 'not_connected', agentName: null, model: null, mode: null, activeGoal: null, plan: null, actions: [], tokensConsumed: null, filesTouched: null, lastHeartbeat: null };
}
