import type {ComponentType} from 'react';
import type {ActiveTab,Project,Workspace,ProjectInspection,AgentSessionState} from '../contracts';
export type StudioPluginId='files'|'dev'|'api'|'database'|'git'|'agent';
export interface PluginOperation {command:string;permission:string}
export interface PluginManifest {
 id:StudioPluginId;navigationLabel:string;label:string;name:string;short:string;icon:string;version:string;
 hostApiVersion:number;source:'builtin';permissions:string[];operations:PluginOperation[];
}
export interface PluginSettings {
 projectId:string;
 overrides:Partial<Record<StudioPluginId,{enabled?:boolean|null;permissions:Record<string,boolean>}>>;
}
export interface PluginPanelProps {
 project:Project|null;projects:Project[];inspection?:ProjectInspection;session:AgentSessionState;
 onNavigate:(tab:ActiveTab)=>void;onRefresh:()=>void;onNotify:(text:string)=>void;
 onWorkspace:(workspace:Workspace)=>void;onExportAudit:()=>Promise<void>|void;
}
export interface StudioPlugin {manifest:PluginManifest;loadPanel:()=>Promise<{default:ComponentType<PluginPanelProps>}>}
