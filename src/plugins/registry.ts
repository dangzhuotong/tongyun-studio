import {Bot,Code2,Database,FolderOpen,GitBranch,Terminal} from '../components/Icons';
import catalog from './builtins.json';
import type {PluginManifest,StudioPlugin,StudioPluginId,PluginSettings} from './types';
const icons={Bot,Code2,Database,FolderOpen,GitBranch,Terminal};
export class PluginRegistry {
 private entries=new Map<StudioPluginId,StudioPlugin>();
 register(plugin:StudioPlugin){
  const m=plugin.manifest;
  if(this.entries.has(m.id))throw new Error('重复的插件标识');
  if(m.hostApiVersion!==1||m.source!=='builtin')throw new Error('插件不兼容当前宿主');
  if(typeof plugin.loadPanel!=='function')throw new Error('插件缺少面板加载器');
  if(m.operations.some(op=>!m.permissions.includes(op.permission)))throw new Error('插件操作缺少权限声明');
  this.entries.set(m.id,plugin);return this;
 }
 all(){return [...this.entries.values()];}
 get(id:StudioPluginId){const plugin=this.entries.get(id);if(!plugin)throw new Error('插件未注册');return plugin;}
}
const loaders:Record<StudioPluginId,StudioPlugin['loadPanel']>={
 files:()=>import('../features/FilesPanel'),dev:()=>import('../features/DevPanel'),
 api:()=>import('../features/ApiPanel'),database:()=>import('../features/DatabasePanel'),
 git:()=>import('../features/GitPanel'),agent:()=>import('../features/AgentPanel'),
};
export const pluginRegistry=new PluginRegistry();
for(const item of catalog){const manifest=item as PluginManifest;pluginRegistry.register({manifest,loadPanel:loaders[manifest.id]});}
export const builtInPlugins=pluginRegistry.all();
export const pluginIcon=(manifest:PluginManifest)=>icons[manifest.icon as keyof typeof icons]??Code2;
export const pluginEnabled=(id:StudioPluginId,settings:PluginSettings|null)=>settings?.overrides[id]?.enabled!==false;
