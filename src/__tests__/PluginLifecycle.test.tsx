import {describe,it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,within,waitFor,act} from '@testing-library/react';
import App from '../App';
import PluginPanel from '../plugins/PluginPanel';
import {PluginRegistry,builtInPlugins} from '../plugins/registry';
import type {PluginSettings,StudioPluginId} from '../plugins/types';
import {getInitialAgentSession} from '../bridge';
const fixture=vi.hoisted(()=>({settings:new Map<string,PluginSettings>(),stop:vi.fn(),reads:vi.fn(),deferAlpha:false,failAlpha:false,pending:null as null|((s:PluginSettings)=>void)}));
vi.mock('../bridge',async importOriginal=>{
 const real=await importOriginal<typeof import('../bridge')>();
 const projects=[{id:'alpha',name:'Alpha',path:'/fixture/alpha',createdAt:'2026'},{id:'beta',name:'Beta',path:'/fixture/beta',createdAt:'2026'}];
 return {...real,isDesktop:true,
  loadWorkspace:vi.fn(async()=>({version:1,projects,activeProjectId:'alpha'})),selectProject:vi.fn(async(id:string)=>({version:1,projects,activeProjectId:id})),
  inspectProject:vi.fn(async()=>({exists:true,git:{isRepository:false,branch:null,head:null,changedFiles:0,recentCommits:[],error:null},httpFiles:0,httpFilePaths:[],techStack:[],scripts:[],dbArtifacts:[]})),
  getProjectPluginSettings:vi.fn(async(id:string)=>{if(id==='alpha'&&fixture.failAlpha)throw new Error('settings unavailable');if(id==='alpha'&&fixture.deferAlpha)return new Promise<PluginSettings>(r=>{fixture.pending=r;});return fixture.settings.get(id)??{projectId:id,overrides:{}};}),
  setProjectPluginEnabled:vi.fn(async(id:string,pluginId:StudioPluginId,enabled:boolean)=>{const next=structuredClone(fixture.settings.get(id)??{projectId:id,overrides:{}});next.overrides[pluginId]={...next.overrides[pluginId],enabled,permissions:next.overrides[pluginId]?.permissions??{}};fixture.settings.set(id,next);return next;}),
  setProjectPluginPermission:vi.fn(async(id:string,pluginId:StudioPluginId,permission:string,granted:boolean)=>{const next=structuredClone(fixture.settings.get(id)??{projectId:id,overrides:{}});next.overrides[pluginId]??={permissions:{}};next.overrides[pluginId]!.permissions[permission]=granted;fixture.settings.set(id,next);return next;}),
  readProjectFileContent:fixture.reads,stopProjectService:fixture.stop,
 };
});
beforeEach(()=>{fixture.settings.clear();fixture.pending=null;fixture.deferAlpha=false;fixture.failAlpha=false;fixture.reads.mockReset().mockRejectedValue(new Error('missing'));fixture.stop.mockReset();});
describe('built-in plugin lifecycle',()=>{
 it('restores disabled state, filters navigation and allows re-enabling without stopping services',async()=>{
  fixture.settings.set('alpha',{projectId:'alpha',overrides:{dev:{enabled:false,permissions:{}}}});
  const view=render(<App/>);fireEvent.click(await screen.findByRole('button',{name:'管理项目插件'}));
  const toggle=await screen.findByLabelText('启用运行插件');await waitFor(()=>expect(toggle).not.toBeChecked());
  const nav=screen.getByRole('navigation',{name:'工作区模块'});expect(within(nav).queryByRole('button',{name:/运行服务/})).not.toBeInTheDocument();
  fireEvent.click(toggle);await waitFor(()=>expect(toggle).toBeChecked());
  expect(within(nav).getByRole('button',{name:/运行服务/})).toBeInTheDocument();
  fireEvent.click(toggle);await waitFor(()=>expect(toggle).not.toBeChecked());
  expect(fixture.stop).not.toHaveBeenCalled();view.unmount();render(<App/>);
  fireEvent.click(await screen.findByRole('button',{name:'管理项目插件'}));await waitFor(()=>expect(screen.getByLabelText('启用运行插件')).not.toBeChecked());
 });
 it('keeps plugin permissions isolated to the selected project',async()=>{
  render(<App/>);fireEvent.click(await screen.findByRole('button',{name:'管理项目插件'}));
  const permission=await screen.findByLabelText('发送接口请求');await waitFor(()=>expect(permission).toBeEnabled());fireEvent.click(permission);await waitFor(()=>expect(permission).not.toBeChecked());
  fireEvent.click(screen.getByRole('button',{name:/Beta/}));await waitFor(()=>expect(screen.getByLabelText('发送接口请求')).toBeChecked());
  fireEvent.click(screen.getByRole('button',{name:/Alpha/}));await waitFor(()=>expect(screen.getByLabelText('发送接口请求')).not.toBeChecked());
 });
 it('does not read Agent snapshots while its plugin is disabled',async()=>{
  fixture.settings.set('alpha',{projectId:'alpha',overrides:{agent:{enabled:false,permissions:{}}}});
  render(<App/>);fireEvent.click(await screen.findByRole('button',{name:'管理项目插件'}));
  await waitFor(()=>expect(screen.getByLabelText('启用智能体插件')).not.toBeChecked());
  expect(fixture.reads).not.toHaveBeenCalled();
 });
 it('ignores a stale plugin-settings response after project switching',async()=>{
  fixture.deferAlpha=true;render(<App/>);
  await waitFor(()=>expect(fixture.pending).not.toBeNull());
  fireEvent.click(screen.getByRole('button',{name:/Beta/}));
  fireEvent.click(screen.getByRole('button',{name:'管理项目插件'}));
  await waitFor(()=>expect(screen.getByLabelText('启用接口插件')).toBeEnabled());
  await act(async()=>fixture.pending!({projectId:'alpha',overrides:{api:{enabled:false,permissions:{}}}}));
  expect(screen.getByLabelText('启用接口插件')).toBeChecked();
  expect(screen.getByText('管理「Beta」的工作台工具')).toBeInTheDocument();
 });
 it('fails closed on a settings error and can recover through an explicit reload',async()=>{
  fixture.failAlpha=true;render(<App/>);fireEvent.click(await screen.findByRole('button',{name:'管理项目插件'}));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('settings unavailable'));
  expect(screen.getByLabelText('启用运行插件')).toBeDisabled();expect(fixture.reads).not.toHaveBeenCalled();
  fixture.failAlpha=false;fireEvent.click(screen.getByRole('button',{name:'重新读取插件配置'}));
  await waitFor(()=>expect(screen.getByLabelText('启用运行插件')).toBeEnabled());
 });
 it('isolates a failing panel from the host',async()=>{
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  const plugin={manifest:builtInPlugins[0].manifest,loadPanel:async()=>({default:()=>{throw new Error('plugin boom');}})};
  render(<PluginPanel plugin={plugin} project={null} projects={[]} session={getInitialAgentSession()} onNavigate={()=>{}} onRefresh={()=>{}} onNotify={()=>{}} onWorkspace={()=>{}} onExportAudit={()=>{}}/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('插件暂时无法打开');error.mockRestore();
 });
 it('rejects duplicate and incompatible plugin registrations',()=>{
  const registry=new PluginRegistry();registry.register(builtInPlugins[0]);expect(()=>registry.register(builtInPlugins[0])).toThrow('重复');
  expect(()=>new PluginRegistry().register({...builtInPlugins[0],manifest:{...builtInPlugins[0].manifest,hostApiVersion:99}})).toThrow('不兼容');
 });
});
