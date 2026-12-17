import type {Project} from '../contracts';
import {isDesktop} from '../bridge';
import {builtInPlugins,pluginIcon} from './registry';
import type {useProjectPlugins} from './useProjectPlugins';
const labels:Record<string,string>={
 'files.read':'读取项目文件','files.write':'写入项目文件','dev.start':'运行命令与服务（含自动安装）','dev.configure':'修改运行配置','dev.install':'手动安装项目依赖',
 'http.send':'发送接口请求','sqlite.read':'只读查询 SQLite','git.read':'查看版本与差异','git.stage':'暂存与撤销改动','git.commit':'提交已暂存内容',
 'git.branch':'管理分支','git.sync':'同步远程仓库','agent.snapshot':'读取本地执行快照','agent.export':'导出本地执行记录',
};
export default function PluginManager({project,host}:{project:Project|null;host:ReturnType<typeof useProjectPlugins>}){
 return <section className="plugin-manager"><div className="section-eyebrow">BUILT-IN PLUGINS</div><h2>项目插件</h2>
 <p>{project?`管理「${project.name}」的工作台工具`:'选择项目后，可独立设置插件与权限。浏览器预览不保存本机配置。'}</p>
 <p>停用插件会关闭其面板和新操作；已运行的服务继续由宿主管理，停止与日志入口保留。</p>
 {host.error&&<div role="alert" className="error-banner">插件配置读取或保存失败：{host.error}<button className="secondary-button" onClick={host.reload}>重新读取插件配置</button></div>}
 {host.loading&&<p role="status">正在读取项目插件…</p>}
 <div className="plugin-grid">{builtInPlugins.map(({manifest:m})=>{const Icon=pluginIcon(m),enabled=host.enabled(m.id);return <article className="plugin-card" key={m.id}>
 <div className="plugin-card-heading"><Icon size={20}/><div><h3>{m.name}</h3><span>{m.short} · {m.version} · 内置</span></div></div>
 <label className="plugin-toggle"><input aria-label={`启用${m.label}插件`} type="checkbox" checked={enabled} disabled={!project||!isDesktop||host.busy||!host.ready||host.loading||!!host.error} onChange={e=>void host.setEnabled(m.id,e.target.checked)}/><span>{m.label}插件</span><small>{host.error?'配置不可用':host.loading?'读取中':!project?'默认启用':enabled?'已启用':'已停用'}</small></label>
 <fieldset disabled={!project||!isDesktop||host.busy||!host.ready||host.loading||!!host.error||!enabled}><legend>允许的操作</legend>{m.permissions.map(permission=><label key={permission}><input type="checkbox" checked={host.settings?.overrides[m.id]?.permissions[permission]!==false} onChange={e=>void host.setPermission(m.id,permission,e.target.checked)}/>{labels[permission]??permission}</label>)}</fieldset>
 </article>;})}</div></section>;
}
