import {useCallback,useEffect,useRef,useState} from 'react';
import {getProjectPluginSettings,isDesktop,setProjectPluginEnabled,setProjectPluginPermission} from '../bridge';
import {pluginEnabled} from './registry';
import type {PluginSettings,StudioPluginId} from './types';
export function useProjectPlugins(projectId:string|null){
 const [state,setState]=useState<{id:string|null;settings:PluginSettings|null;loading:boolean;error:string|null}>({id:null,settings:null,loading:false,error:null});
 const [busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const scope=useRef(projectId);scope.current=projectId;
 useEffect(()=>{
  let cancelled=false;setBusy(false);
  if(!projectId||!isDesktop){setState({id:projectId,settings:null,loading:false,error:null});return;}
  setState({id:projectId,settings:null,loading:true,error:null});
  getProjectPluginSettings(projectId).then(settings=>{
   if(settings.projectId!==projectId)throw new Error('插件配置与当前项目不一致');
   if(!cancelled)setState({id:projectId,settings,loading:false,error:null});
  }).catch(e=>{if(!cancelled)setState({id:projectId,settings:null,loading:false,error:String(e)});});
  return ()=>{cancelled=true;};
 },[projectId,revision]);
 const ready=!projectId||!isDesktop||(state.id===projectId&&!state.loading&&!state.error&&!!state.settings);
 const enabled=useCallback((id:StudioPluginId)=>!(state.id===projectId&&state.error)&&pluginEnabled(id,state.id===projectId?state.settings:null),[state,projectId]);
 const update=async(pluginId:StudioPluginId,value:boolean,permission?:string)=>{
  const id=projectId;if(!id||!isDesktop||!ready||busy)return;
  setBusy(true);
  try{
   const settings=permission?await setProjectPluginPermission(id,pluginId,permission,value):await setProjectPluginEnabled(id,pluginId,value);
   if(settings.projectId!==id)throw new Error('插件配置回执与项目不一致');
   if(scope.current===id)setState({id,settings,loading:false,error:null});
  }catch(e){if(scope.current===id)setState(previous=>({...previous,error:String(e)}));}
  finally{if(scope.current===id)setBusy(false);}
 };
 return {ready,enabled,settings:state.id===projectId?state.settings:null,loading:!!projectId&&isDesktop&&(state.id!==projectId||state.loading),error:state.id===projectId?state.error:null,busy,
  setEnabled:(id:StudioPluginId,value:boolean)=>update(id,value),setPermission:(id:StudioPluginId,name:string,value:boolean)=>update(id,value,name),reload:()=>setRevision(v=>v+1)};
}
