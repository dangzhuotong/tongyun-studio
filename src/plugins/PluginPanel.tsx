import {Component,Suspense,lazy,useMemo,useState,type ReactNode} from 'react';
import type {StudioPlugin,PluginPanelProps} from './types';
class PluginBoundary extends Component<{children:ReactNode;onRetry:()=>void},{error:boolean}> {
 state={error:false};
 static getDerivedStateFromError(){return {error:true};}
 render(){return this.state.error?<div role="alert" className="error-state"><h2>插件暂时无法打开</h2><p>其他工作台工具仍可使用，后台服务继续由宿主管理。</p><button className="secondary-button" onClick={this.props.onRetry}>重新打开插件</button></div>:this.props.children;}
}
export default function PluginPanel({plugin,...props}:PluginPanelProps&{plugin:StudioPlugin}){
 const [attempt,setAttempt]=useState(0);
 const Panel=useMemo(()=>lazy(plugin.loadPanel),[plugin,attempt]);
 return <PluginBoundary key={`${plugin.manifest.id}:${attempt}`} onRetry={()=>setAttempt(n=>n+1)}><Suspense fallback={<div role="status" className="loading-state">正在加载插件…</div>}><Panel {...props}/></Suspense></PluginBoundary>;
}
